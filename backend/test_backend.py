from __future__ import annotations

import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from backend.auth_store import AuthError, AuthStore
from backend.email_service import send_verification_email
from backend.mpesa_daraja import DarajaError, DarajaService, normalize_kenyan_msisdn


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

    def test_gmail_smtp_defaults_and_app_password_spaces(self) -> None:
        env = {
            "SMTP_HOST": "",
            "SMTP_USER": "sender@gmail.com",
            "SMTP_PASS": "abcd efgh ijkl mnop",
        }
        with patch.dict(os.environ, env, clear=False):
            with patch("backend.email_service.smtplib.SMTP") as mock_smtp:
                instance = mock_smtp.return_value.__enter__.return_value
                result = send_verification_email("client@example.com", "Client", "123456")

        mock_smtp.assert_called_once_with("smtp.gmail.com", 587, timeout=3)
        instance.login.assert_called_once_with("sender@gmail.com", "abcdefghijklmnop")
        instance.send_message.assert_called_once()
        self.assertEqual(result["deliveryMode"], "smtp")
        self.assertTrue(result["sent"])

    def test_clerk_sync_creates_and_links_existing_client_account(self) -> None:
        created = self.store.sync_clerk_user(
            "user_clerk_001",
            {
                "name": "Brian Kiptoo",
                "email": "brian@eldoretgalas.co.ke",
                "phone": "+254722111333",
            },
        )
        self.assertTrue(created["ok"])
        acc = created["account"]
        self.assertEqual(acc["clerkUserId"], "user_clerk_001")
        self.assertEqual(acc["email"], "brian@eldoretgalas.co.ke")
        self.assertTrue(acc["emailVerified"])

        fetched = self.store.get_clerk_account("user_clerk_001")
        self.assertIsNotNone(fetched)
        assert fetched is not None
        self.assertEqual(fetched["clientId"], acc["clientId"])

        # Linking an existing verified email account preserves its stable clientId
        linked = self.store.sync_clerk_user(
            "user_clerk_wanjiku",
            {
                "name": "Wanjiku Kamau",
                "email": "wanjiku@savannaharch.co.ke",
            },
        )
        self.assertEqual(linked["account"]["clientId"], "cli_meridian")
        self.assertEqual(linked["account"]["clerkUserId"], "user_clerk_wanjiku")


class DarajaServiceTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp_dir = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmp_dir.name) / "daraja.db"
        self.calls: list[tuple[str, str, dict[str, object] | None]] = []

        def fake_http(
            url: str,
            method: str = "GET",
            headers: dict[str, str] | None = None,
            body: dict[str, object] | None = None,
        ) -> dict[str, object]:
            self.calls.append((method, url, body))
            if "oauth/v1/generate" in url:
                return {"access_token": "tok_daraja_test_123", "expires_in": "3599"}
            if "stkpush/v1/processrequest" in url:
                return {
                    "MerchantRequestID": "29115-34620561-1",
                    "CheckoutRequestID": "ws_CO_1412202616000001",
                    "ResponseCode": "0",
                    "ResponseDescription": "Success. Request accepted for processing",
                    "CustomerMessage": "Success. Request accepted for processing",
                }
            if "stkpushquery/v1/query" in url:
                return {
                    "ResponseCode": "0",
                    "MerchantRequestID": "29115-34620561-1",
                    "CheckoutRequestID": "ws_CO_1412202616000001",
                    "ResultCode": "1032",
                    "ResultDesc": "Request cancelled by user.",
                }
            return {}

        self.daraja = DarajaService(self.db_path, http_fn=fake_http)

    def tearDown(self) -> None:
        self.daraja.close()
        self.tmp_dir.cleanup()

    def test_phone_normalization(self) -> None:
        self.assertEqual(normalize_kenyan_msisdn("0712 345 678"), "254712345678")
        self.assertEqual(normalize_kenyan_msisdn("+254 110 222 333"), "254110222333")
        with self.assertRaises(DarajaError):
            normalize_kenyan_msisdn("12345")

    def test_stk_push_and_callback_receipt_reconciliation(self) -> None:
        env = {
            "MPESA_ENV": "sandbox",
            "MPESA_CONSUMER_KEY": "test_consumer_key_123",
            "MPESA_CONSUMER_SECRET": "test_consumer_secret_456",
            "MPESA_SHORTCODE": "174379",
            "MPESA_PASSKEY": "bfb279f9aa9bdbcf158e97dd71a467cd2e0c893059b10f78e6b72ada1ed2c919",
            "MPESA_CALLBACK_URL": "https://example.run.app/api/mpesa/callback",
        }
        with patch.dict(os.environ, env, clear=False):
            init_res = self.daraja.initiate_stk_push(
                {
                    "phone": "0712345678",
                    "amount": 5000,
                    "invoiceId": "inv_001",
                    "invoiceNumber": "INV-2026-001",
                    "clientId": "cli_meridian",
                }
            )
            self.assertTrue(init_res["ok"])
            self.assertEqual(init_res["checkoutRequestId"], "ws_CO_1412202616000001")
            self.assertEqual(init_res["phoneMsisdn"], "254712345678")

            # Simulate Safaricom Callback webhook delivering real MpesaReceiptNumber
            cb_res = self.daraja.handle_callback(
                {
                    "Body": {
                        "stkCallback": {
                            "MerchantRequestID": "29115-34620561-1",
                            "CheckoutRequestID": "ws_CO_1412202616000001",
                            "ResultCode": 0,
                            "ResultDesc": "The service request is processed successfully.",
                            "CallbackMetadata": {
                                "Item": [
                                    {"Name": "Amount", "Value": 5000},
                                    {"Name": "MpesaReceiptNumber", "Value": "UBC7R2N9WX"},
                                    {"Name": "TransactionDate", "Value": 20261214160500},
                                    {"Name": "PhoneNumber", "Value": 254712345678},
                                ]
                            },
                        }
                    }
                }
            )
            self.assertEqual(cb_res["ResultCode"], 0)

            status_res = self.daraja.query_stk_status("ws_CO_1412202616000001")
            tx = status_res["transaction"]
            self.assertEqual(tx["status"], "completed")
            self.assertEqual(tx["mpesaReceipt"], "UBC7R2N9WX")

    def test_stk_query_updates_cancelled_status(self) -> None:
        env = {
            "MPESA_ENV": "sandbox",
            "MPESA_CONSUMER_KEY": "test_consumer_key_123",
            "MPESA_CONSUMER_SECRET": "test_consumer_secret_456",
            "MPESA_SHORTCODE": "174379",
            "MPESA_PASSKEY": "bfb279f9aa9bdbcf158e97dd71a467cd2e0c893059b10f78e6b72ada1ed2c919",
            "MPESA_CALLBACK_URL": "https://example.run.app/api/mpesa/callback",
        }
        with patch.dict(os.environ, env, clear=False):
            self.daraja.initiate_stk_push(
                {
                    "phone": "+254712345678",
                    "amount": 1500,
                    "invoiceId": "inv_002",
                    "invoiceNumber": "INV-2026-002",
                }
            )
            status_res = self.daraja.query_stk_status("ws_CO_1412202616000001")
            self.assertEqual(status_res["transaction"]["status"], "cancelled")
            self.assertEqual(status_res["transaction"]["resultCode"], 1032)

    def test_stk_query_500_001_keeps_pending_and_sanitizes_reference(self) -> None:
        captured_bodies: list[dict[str, object]] = []

        def flaky_http(
            url: str,
            method: str = "GET",
            headers: dict[str, str] | None = None,
            body: dict[str, object] | None = None,
        ) -> dict[str, object]:
            if "oauth/v1/generate" in url:
                return {"access_token": "tok_test", "expires_in": "3599"}
            if "stkpush/v1/processrequest" in url:
                if body is not None:
                    captured_bodies.append(body)
                return {
                    "MerchantRequestID": "m_1",
                    "CheckoutRequestID": "ws_CO_PENDING_001",
                    "ResponseCode": "0",
                    "ResponseDescription": "Success",
                    "CustomerMessage": "Accepted",
                }
            if "stkpushquery/v1/query" in url:
                raise DarajaError(
                    "System processing",
                    502,
                    {"daraja": {"errorCode": "500.001.1001", "errorMessage": "System processing"}},
                )
            return {}

        service = DarajaService(Path(self.tmp_dir.name) / "flaky.db", http_fn=flaky_http)
        try:
            env = {
                "MPESA_ENV": "sandbox",
                "MPESA_CONSUMER_KEY": "key_123",
                "MPESA_CONSUMER_SECRET": "sec_456",
                "MPESA_SHORTCODE": "174379",
                "MPESA_PASSKEY": "pass_789",
                "MPESA_CALLBACK_URL": "https://example.run.app/api/mpesa/callback",
            }
            with patch.dict(os.environ, env, clear=False):
                service.initiate_stk_push(
                    {
                        "phone": "0799383080",
                        "amount": 2500.4,
                        "invoiceId": "inv_s1",
                        "invoiceNumber": "INV/2026 #01!",
                        "description": "A&A Event #1!",
                    }
                )
                self.assertEqual(captured_bodies[0]["AccountReference"], "INV202601")
                self.assertEqual(captured_bodies[0]["TransactionDesc"], "A A Event 1")

                res = service.query_stk_status("ws_CO_PENDING_001")
                self.assertTrue(res["ok"])
                self.assertEqual(res["transaction"]["status"], "pending")

                # Simulate transient HTTP 429 rate limit on sandbox query endpoint
                def rate_limited_http(
                    url: str,
                    method: str = "GET",
                    headers: dict[str, str] | None = None,
                    body: dict[str, object] | None = None,
                ) -> dict[str, object]:
                    raise DarajaError("Rate limited", 429, {"httpCode": 429})

                service._http = rate_limited_http
                res_429 = service.query_stk_status("ws_CO_PENDING_001")
                self.assertTrue(res_429["ok"])
                self.assertEqual(res_429["transaction"]["status"], "pending")
        finally:
            service.close()


if __name__ == "__main__":
    unittest.main()


