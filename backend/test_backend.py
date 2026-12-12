from __future__ import annotations

import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from backend.auth_store import AuthError, AuthStore
from backend.email_service import send_verification_email


class AuthStoreTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp_dir = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmp_dir.name) / "test.db"
        self.sent_emails: list[tuple[str, str, str]] = []

        def fake_sender(recipient: str, name: str, code: str) -> dict[str, object]:
            self.sent_emails.append((recipient, name, code))
            return {"deliveryMode": "preview", "sent": True, "previewCode": code}

        self.store = AuthStore(self.db_path, email_sender=fake_sender)

    def tearDown(self) -> None:
        self.store.close()
        self.tmp_dir.cleanup()

    def test_register_sends_verification_code_and_blocks_login_until_verified(self) -> None:
        res = self.store.register_client(
            {
                "name": "Amani Otieno",
                "company": "Coastal Events Ltd",
                "email": "amani@coastal.co.ke",
                "phone": "+254 712 888 999",
                "billingAddress": "Nyali, Mombasa",
                "password": "securepass",
            }
        )
        self.assertTrue(res["requiresVerification"])
        self.assertEqual(len(self.sent_emails), 1)
        sent_to, _, code = self.sent_emails[0]
        self.assertEqual(sent_to, "amani@coastal.co.ke")
        self.assertEqual(len(code), 6)
        self.assertTrue(code.isdigit())

        # Login before verifying should fail with 403 and resend a new code
        with self.assertRaises(AuthError) as ctx:
            self.store.login_client("amani@coastal.co.ke", "securepass")
        self.assertEqual(ctx.exception.status, 403)
        self.assertTrue(ctx.exception.extra.get("requiresVerification"))
        self.assertEqual(len(self.sent_emails), 2)

        latest_code = self.sent_emails[-1][2]
        # Wrong code fails
        with self.assertRaises(AuthError):
            self.store.verify_email_code("amani@coastal.co.ke", "000000")

        # Correct code activates account and creates Bearer session
        verified = self.store.verify_email_code("amani@coastal.co.ke", latest_code)
        self.assertTrue(verified["ok"])
        self.assertEqual(verified["account"]["email"], "amani@coastal.co.ke")
        self.assertTrue(verified["account"]["emailVerified"])
        token = verified["token"]
        self.assertTrue(len(token) > 20)

        # Session lookup returns account; logout revokes it
        session_acc = self.store.get_session_account(token)
        self.assertIsNotNone(session_acc)
        assert session_acc is not None
        self.assertEqual(session_acc["name"], "Amani Otieno")

        self.store.logout_session(token)
        self.assertIsNone(self.store.get_session_account(token))

    def test_resend_invalidates_previous_code_and_sql_injection_safe(self) -> None:
        self.store.register_client(
            {
                "name": "Grace Muthoni",
                "company": "",
                "email": "grace@events.co.ke",
                "phone": "+254 700 111 222",
                "billingAddress": "Kilimani",
                "password": "mypassword",
            }
        )
        first_code = self.sent_emails[-1][2]
        self.store.resend_verification_code("grace@events.co.ke")
        second_code = self.sent_emails[-1][2]

        if first_code != second_code:
            with self.assertRaises(AuthError):
                self.store.verify_email_code("grace@events.co.ke", first_code)

        verified = self.store.verify_email_code("grace@events.co.ke", second_code)
        self.assertTrue(verified["ok"])

        # SQL injection attempt on login fails cleanly
        with self.assertRaises(AuthError):
            self.store.login_client("' OR 1=1 --", "anything")

    def test_persisted_account_survives_store_restart_and_allows_login(self) -> None:
        reg = self.store.register_client(
            {
                "name": "Alex Muraya",
                "company": "AM",
                "email": "alex@amkevents.co.ke",
                "phone": "+254799383080",
                "billingAddress": "Nairobi",
                "password": "amkpassword99",
            }
        )
        code = str(reg["previewCode"])
        verified = self.store.verify_email_code("alex@amkevents.co.ke", code)
        initial_token = verified["token"]
        self.store.close()

        # Re-open fresh AuthStore against the same SQLite DB file
        reopened = AuthStore(self.db_path)
        try:
            restored = reopened.get_session_account(initial_token)
            self.assertIsNotNone(restored)
            assert restored is not None
            self.assertEqual(restored["email"], "alex@amkevents.co.ke")

            # Sign out, then log back in with saved credentials
            reopened.logout_session(initial_token)
            self.assertIsNone(reopened.get_session_account(initial_token))

            logged_in = reopened.login_client("ALEX@amkevents.co.ke", "amkpassword99")
            self.assertTrue(logged_in["ok"])
            self.assertEqual(logged_in["account"]["name"], "Alex Muraya")
        finally:
            reopened.close()
            # Reopen self.store so tearDown closes cleanly
            self.store = AuthStore(self.db_path)

    def test_smtp_timeout_falls_back_to_preview_outbox_without_crashing(self) -> None:
        def failing_sender(recipient: str, name: str, code: str) -> dict[str, object]:
            raise TimeoutError("timed out")

        resilient_store = AuthStore(Path(self.tmp_dir.name) / "resilient.db", email_sender=failing_sender)
        try:
            reg = resilient_store.register_client(
                {
                    "name": "Wambui Njoroge",
                    "company": "Rift Valley Gala",
                    "email": "wambui@riftgala.co.ke",
                    "phone": "+254711000111",
                    "billingAddress": "Westlands",
                    "password": "pass1234",
                }
            )
            self.assertTrue(reg["ok"])
            self.assertEqual(reg["deliveryMode"], "preview")
            self.assertTrue(reg.get("smtpFallback"))
            self.assertEqual(len(str(reg.get("previewCode", ""))), 6)

            # Unverified login also falls back cleanly instead of throwing 500
            with self.assertRaises(AuthError) as ctx:
                resilient_store.login_client("wambui@riftgala.co.ke", "pass1234")
            self.assertEqual(ctx.exception.status, 403)
            self.assertEqual(ctx.exception.extra.get("deliveryMode"), "preview")
            code = str(ctx.exception.extra.get("previewCode", ""))
            self.assertEqual(len(code), 6)

            verified = resilient_store.verify_email_code("wambui@riftgala.co.ke", code)
            self.assertTrue(verified["ok"])
        finally:
            resilient_store.close()

    def test_email_service_handles_smtp_connection_error(self) -> None:
        env = {
            "SMTP_HOST": "smtp.example.com",
            "SMTP_PORT": "587",
            "SMTP_USER": "mailer@example.com",
            "SMTP_PASS": "secret-not-used",
        }
        with patch.dict(os.environ, env, clear=False):
            with patch("backend.email_service.smtplib.SMTP", side_effect=TimeoutError("timed out")):
                result = send_verification_email("client@example.com", "Client", "654321")
        self.assertEqual(result["deliveryMode"], "preview")
        self.assertTrue(result["smtpFallback"])
        self.assertEqual(result["previewCode"], "654321")


if __name__ == "__main__":
    unittest.main()
