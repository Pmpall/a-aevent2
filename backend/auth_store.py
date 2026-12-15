from __future__ import annotations

import base64
from datetime import datetime, timezone
import hashlib
import hmac
from pathlib import Path
import secrets
import sqlite3
import threading
import time
from typing import Any, Callable

from backend.email_service import send_verification_email

CODE_TTL_SECONDS = 600  # 10 minutes
SESSION_TTL_SECONDS = 86400  # 24 hours
MAX_VERIFY_ATTEMPTS = 5


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _sanitize(value: str | None, max_len: int = 200) -> str:
    return (value or "").strip()[:max_len]


def _create_id(prefix: str) -> str:
    return f"{prefix}_{secrets.token_hex(6)}"


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=16384,
        r=8,
        p=1,
        dklen=32,
    )
    return f"{base64.b64encode(salt).decode('ascii')}:{base64.b64encode(derived).decode('ascii')}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        salt_b64, hash_b64 = stored_hash.split(":", 1)
        salt = base64.b64decode(salt_b64.encode("ascii"))
        expected = base64.b64decode(hash_b64.encode("ascii"))
    except Exception:
        return False

    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=16384,
        r=8,
        p=1,
        dklen=len(expected),
    )
    return hmac.compare_digest(derived, expected)


def _hash_code(email: str, code: str) -> str:
    payload = f"{email.lower()}::{code}".encode("utf-8")
    return hashlib.sha256(payload).hexdigest()


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


class AuthError(Exception):
    def __init__(self, message: str, status: int = 400, extra: dict[str, Any] | None = None):
        super().__init__(message)
        self.message = message
        self.status = status
        self.extra = extra or {}


class AuthStore:
    def __init__(
        self,
        db_path: str | Path,
        email_sender: Callable[[str, str, str], dict[str, Any]] = send_verification_email,
    ):
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._email_sender = email_sender
        self._conn = sqlite3.connect(str(self.db_path), timeout=10.0, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._conn.execute("PRAGMA journal_mode=WAL")
        self._conn.execute("PRAGMA busy_timeout=5000")
        self._init_schema()
        self._seed_default_clients()

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    def _init_schema(self) -> None:
        with self._lock:
            cur = self._conn.cursor()
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS client_users (
                    id TEXT PRIMARY KEY,
                    client_id TEXT NOT NULL,
                    name TEXT NOT NULL,
                    company TEXT NOT NULL DEFAULT '',
                    email TEXT NOT NULL UNIQUE,
                    phone TEXT NOT NULL DEFAULT '',
                    billing_address TEXT NOT NULL DEFAULT '',
                    password_hash TEXT NOT NULL,
                    verified INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL
                )
                """
            )
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS email_verifications (
                    email TEXT PRIMARY KEY,
                    code_hash TEXT NOT NULL,
                    expires_at REAL NOT NULL,
                    attempts INTEGER NOT NULL DEFAULT 0,
                    sent_at REAL NOT NULL
                )
                """
            )
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS sessions (
                    token_hash TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL,
                    created_at REAL NOT NULL,
                    expires_at REAL NOT NULL
                )
                """
            )
            cols = {
                row["name"]
                for row in cur.execute("PRAGMA table_info(client_users)").fetchall()
            }
            if "clerk_user_id" not in cols:
                cur.execute("ALTER TABLE client_users ADD COLUMN clerk_user_id TEXT")
            cur.execute(
                """
                CREATE UNIQUE INDEX IF NOT EXISTS idx_client_users_clerk_user_id
                ON client_users (clerk_user_id)
                WHERE clerk_user_id IS NOT NULL
                """
            )
            self._conn.commit()

    def _seed_default_clients(self) -> None:
        defaults = [
            {
                "id": "acc_demo_wanjiku",
                "client_id": "cli_meridian",
                "name": "Wanjiku Kamau",
                "company": "Savannah Architecture Studio",
                "email": "wanjiku@savannaharch.co.ke",
                "phone": "+254 712 348 910",
                "billing_address": "14 Riverside Drive, Westlands, Nairobi",
                "password": "demo",
            },
            {
                "id": "acc_demo_zainab",
                "client_id": "cli_atelier",
                "name": "Zainab Omar",
                "company": "Pwani Design Collective",
                "email": "zainab@pwanidesign.co.ke",
                "phone": "+254 720 584 116",
                "billing_address": "Links Road Plaza, Nyali, Mombasa",
                "password": "demo",
            },
        ]
        with self._lock:
            cur = self._conn.cursor()
            for item in defaults:
                existing = cur.execute(
                    "SELECT id FROM client_users WHERE email = ?",
                    (item["email"],),
                ).fetchone()
                if not existing:
                    cur.execute(
                        """
                        INSERT INTO client_users (
                            id, client_id, name, company, email, phone, billing_address,
                            password_hash, verified, created_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
                        """,
                        (
                            item["id"],
                            item["client_id"],
                            item["name"],
                            item["company"],
                            item["email"],
                            item["phone"],
                            item["billing_address"],
                            hash_password(item["password"]),
                            _now_iso(),
                        ),
                    )
            self._conn.commit()

    @staticmethod
    def _row_to_account(row: sqlite3.Row) -> dict[str, Any]:
        return {
            "id": row["id"],
            "clientId": row["client_id"],
            "clerkUserId": row["clerk_user_id"] if "clerk_user_id" in row.keys() else None,
            "name": row["name"],
            "company": row["company"],
            "email": row["email"],
            "phone": row["phone"],
            "billingAddress": row["billing_address"],
            "role": "client",
            "emailVerified": bool(row["verified"]),
            "createdAt": row["created_at"],
        }

    def _issue_verification_locked(self, email: str, name: str) -> dict[str, Any]:
        code = f"{secrets.randbelow(900000) + 100000}"
        now_ts = time.time()
        code_hash = _hash_code(email, code)
        self._conn.execute(
            """
            INSERT INTO email_verifications (email, code_hash, expires_at, attempts, sent_at)
            VALUES (?, ?, ?, 0, ?)
            ON CONFLICT(email) DO UPDATE SET
                code_hash = excluded.code_hash,
                expires_at = excluded.expires_at,
                attempts = 0,
                sent_at = excluded.sent_at
            """,
            (email, code_hash, now_ts + CODE_TTL_SECONDS, now_ts),
        )
        self._conn.commit()
        try:
            delivery = self._email_sender(email, name, code)
        except Exception:
            delivery = {
                "deliveryMode": "preview",
                "sent": True,
                "previewCode": code,
                "smtpFallback": True,
                "fallbackReason": "Live email delivery could not connect right now, so your verification code is shown below.",
            }
        return delivery

    def _prune_expired_sessions_locked(self) -> None:
        self._conn.execute("DELETE FROM sessions WHERE expires_at <= ?", (time.time(),))

    def _create_session_locked(self, user_id: str) -> str:
        self._prune_expired_sessions_locked()
        raw_token = secrets.token_urlsafe(32)
        now_ts = time.time()
        self._conn.execute(
            """
            INSERT INTO sessions (token_hash, user_id, created_at, expires_at)
            VALUES (?, ?, ?, ?)
            """,
            (_hash_token(raw_token), user_id, now_ts, now_ts + SESSION_TTL_SECONDS),
        )
        self._conn.commit()
        return raw_token

    def register_client(self, payload: dict[str, Any]) -> dict[str, Any]:
        name = _sanitize(payload.get("name"), 120)
        company = _sanitize(payload.get("company"), 120)
        email = _sanitize(payload.get("email"), 160).lower()
        phone = _sanitize(payload.get("phone"), 40)
        billing_address = _sanitize(payload.get("billingAddress"), 250)
        password = (payload.get("password") or "").strip()

        if not name:
            raise AuthError("Full name is required.", 400)
        if not email or "@" not in email or "." not in email.split("@", 1)[-1]:
            raise AuthError("Please enter a valid email address.", 400)
        if len(password) < 4:
            raise AuthError("Password must be at least 4 characters.", 400)

        pwd_hash = hash_password(password)

        with self._lock:
            existing = self._conn.execute(
                "SELECT * FROM client_users WHERE email = ?",
                (email,),
            ).fetchone()

            if existing and existing["verified"]:
                raise AuthError(
                    "An account with this email already exists. Please sign in instead.",
                    409,
                )

            if existing and not existing["verified"]:
                self._conn.execute(
                    """
                    UPDATE client_users
                    SET name = ?, company = ?, phone = ?, billing_address = ?, password_hash = ?
                    WHERE id = ?
                    """,
                    (name, company, phone, billing_address, pwd_hash, existing["id"]),
                )
                self._conn.commit()
            else:
                acc_id = _create_id("acc")
                cli_id = _create_id("cli")
                self._conn.execute(
                    """
                    INSERT INTO client_users (
                        id, client_id, name, company, email, phone, billing_address,
                        password_hash, verified, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
                    """,
                    (
                        acc_id,
                        cli_id,
                        name,
                        company,
                        email,
                        phone,
                        billing_address,
                        pwd_hash,
                        _now_iso(),
                    ),
                )
                self._conn.commit()

            delivery = self._issue_verification_locked(email, name)

        result: dict[str, Any] = {
            "ok": True,
            "requiresVerification": True,
            "email": email,
            "name": name,
            "deliveryMode": delivery.get("deliveryMode", "preview"),
            "expiresInMinutes": CODE_TTL_SECONDS // 60,
        }
        if delivery.get("deliveryMode") == "preview" and delivery.get("previewCode"):
            result["previewCode"] = delivery["previewCode"]
        if delivery.get("smtpFallback"):
            result["smtpFallback"] = True
            if delivery.get("fallbackReason"):
                result["fallbackReason"] = delivery["fallbackReason"]
        return result

    def verify_email_code(self, email_raw: str, code_raw: str) -> dict[str, Any]:
        email = _sanitize(email_raw, 160).lower()
        code = _sanitize(code_raw, 12).replace(" ", "")
        if not email or not code:
            raise AuthError("Email and 6-digit verification code are required.", 400)

        with self._lock:
            user_row = self._conn.execute(
                "SELECT * FROM client_users WHERE email = ?",
                (email,),
            ).fetchone()
            if not user_row:
                raise AuthError("No account found for this email address.", 404)

            if user_row["verified"]:
                raise AuthError("This account is already verified. Please sign in.", 400)

            ver_row = self._conn.execute(
                "SELECT * FROM email_verifications WHERE email = ?",
                (email,),
            ).fetchone()
            if not ver_row:
                raise AuthError("No active verification code found. Please request a new code.", 400)

            if ver_row["attempts"] >= MAX_VERIFY_ATTEMPTS:
                raise AuthError("Too many failed verification attempts. Please request a new code.", 429)

            if time.time() > ver_row["expires_at"]:
                raise AuthError("Verification code has expired. Please request a new code.", 400)

            expected_hash = ver_row["code_hash"]
            actual_hash = _hash_code(email, code)
            if not hmac.compare_digest(actual_hash, expected_hash):
                self._conn.execute(
                    "UPDATE email_verifications SET attempts = attempts + 1 WHERE email = ?",
                    (email,),
                )
                self._conn.commit()
                remaining = max(0, MAX_VERIFY_ATTEMPTS - (ver_row["attempts"] + 1))
                raise AuthError(
                    f"Invalid verification code. {remaining} attempt(s) remaining.",
                    400,
                )

            self._conn.execute(
                "UPDATE client_users SET verified = 1 WHERE id = ?",
                (user_row["id"],),
            )
            self._conn.execute(
                "DELETE FROM email_verifications WHERE email = ?",
                (email,),
            )
            self._conn.commit()

            updated = self._conn.execute(
                "SELECT * FROM client_users WHERE id = ?",
                (user_row["id"],),
            ).fetchone()
            token = self._create_session_locked(user_row["id"])
            return {
                "ok": True,
                "account": self._row_to_account(updated),
                "token": token,
            }

    def resend_verification_code(self, email_raw: str) -> dict[str, Any]:
        email = _sanitize(email_raw, 160).lower()
        if not email:
            raise AuthError("Email address is required.", 400)

        with self._lock:
            user_row = self._conn.execute(
                "SELECT * FROM client_users WHERE email = ?",
                (email,),
            ).fetchone()
            if not user_row:
                raise AuthError("No pending registration found for this email.", 404)
            if user_row["verified"]:
                raise AuthError("This account is already verified. Please sign in.", 400)

            delivery = self._issue_verification_locked(email, user_row["name"])

        result: dict[str, Any] = {
            "ok": True,
            "email": email,
            "deliveryMode": delivery.get("deliveryMode", "preview"),
            "expiresInMinutes": CODE_TTL_SECONDS // 60,
        }
        if delivery.get("deliveryMode") == "preview" and delivery.get("previewCode"):
            result["previewCode"] = delivery["previewCode"]
        if delivery.get("smtpFallback"):
            result["smtpFallback"] = True
            if delivery.get("fallbackReason"):
                result["fallbackReason"] = delivery["fallbackReason"]
        return result

    def login_client(self, email_raw: str, password_raw: str) -> dict[str, Any]:
        email = _sanitize(email_raw, 160).lower()
        password = (password_raw or "").strip()
        if not email or not password:
            raise AuthError("Email and password are required.", 400)

        with self._lock:
            user_row = self._conn.execute(
                "SELECT * FROM client_users WHERE email = ?",
                (email,),
            ).fetchone()
            if not user_row or not verify_password(password, user_row["password_hash"]):
                raise AuthError(
                    "Invalid email or password. Please check your credentials or create an account.",
                    401,
                )

            if not user_row["verified"]:
                delivery = self._issue_verification_locked(email, user_row["name"])
                extra: dict[str, Any] = {
                    "requiresVerification": True,
                    "email": email,
                    "deliveryMode": delivery.get("deliveryMode", "preview"),
                    "expiresInMinutes": CODE_TTL_SECONDS // 60,
                }
                if delivery.get("deliveryMode") == "preview" and delivery.get("previewCode"):
                    extra["previewCode"] = delivery["previewCode"]
                if delivery.get("smtpFallback"):
                    extra["smtpFallback"] = True
                    if delivery.get("fallbackReason"):
                        extra["fallbackReason"] = delivery["fallbackReason"]
                raise AuthError(
                    "Email verification required before signing in. Enter the verification code to activate your account.",
                    403,
                    extra,
                )

            token = self._create_session_locked(user_row["id"])
            return {
                "ok": True,
                "account": self._row_to_account(user_row),
                "token": token,
            }

    def get_session_account(self, token: str) -> dict[str, Any] | None:
        if not token:
            return None
        token_hash = _hash_token(token)
        with self._lock:
            row = self._conn.execute(
                """
                SELECT u.* FROM sessions s
                JOIN client_users u ON u.id = s.user_id
                WHERE s.token_hash = ? AND s.expires_at > ? AND u.verified = 1
                """,
                (token_hash, time.time()),
            ).fetchone()
            if not row:
                return None
            return self._row_to_account(row)

    def logout_session(self, token: str) -> None:
        if not token:
            return
        with self._lock:
            self._conn.execute(
                "DELETE FROM sessions WHERE token_hash = ?",
                (_hash_token(token),),
            )
            self._conn.commit()

    def list_verified_clients(self) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM client_users WHERE verified = 1 ORDER BY created_at DESC"
            ).fetchall()
            return [self._row_to_account(r) for r in rows]

    def get_clerk_account(self, clerk_user_id: str) -> dict[str, Any] | None:
        clean_id = _sanitize(clerk_user_id, 128)
        if not clean_id:
            return None
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM client_users WHERE clerk_user_id = ? AND verified = 1",
                (clean_id,),
            ).fetchone()
            return self._row_to_account(row) if row else None

    def sync_clerk_user(self, clerk_user_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        clean_clerk_id = _sanitize(clerk_user_id, 128)
        if not clean_clerk_id:
            raise AuthError("Authenticated Clerk user ID is required.", 401)

        email = _sanitize(payload.get("email"), 160).lower()
        name = _sanitize(payload.get("name"), 120) or (email.split("@", 1)[0] if email else "Client")
        company = _sanitize(payload.get("company"), 120)
        phone = _sanitize(payload.get("phone"), 40)
        billing_address = _sanitize(payload.get("billingAddress"), 250)

        with self._lock:
            by_clerk = self._conn.execute(
                "SELECT * FROM client_users WHERE clerk_user_id = ?",
                (clean_clerk_id,),
            ).fetchone()

            if by_clerk:
                next_name = name or by_clerk["name"]
                next_email = email or by_clerk["email"]
                next_phone = phone or by_clerk["phone"]
                next_company = company or by_clerk["company"]
                next_address = billing_address or by_clerk["billing_address"]
                self._conn.execute(
                    """
                    UPDATE client_users
                    SET name = ?, email = ?, company = ?, phone = ?, billing_address = ?, verified = 1
                    WHERE id = ?
                    """,
                    (next_name, next_email, next_company, next_phone, next_address, by_clerk["id"]),
                )
                self._conn.commit()
                updated = self._conn.execute(
                    "SELECT * FROM client_users WHERE id = ?",
                    (by_clerk["id"],),
                ).fetchone()
                return {"ok": True, "account": self._row_to_account(updated)}

            if email:
                by_email = self._conn.execute(
                    "SELECT * FROM client_users WHERE email = ?",
                    (email,),
                ).fetchone()
                if by_email:
                    self._conn.execute(
                        """
                        UPDATE client_users
                        SET clerk_user_id = ?,
                            name = COALESCE(NULLIF(?, ''), name),
                            phone = COALESCE(NULLIF(?, ''), phone),
                            verified = 1
                        WHERE id = ?
                        """,
                        (clean_clerk_id, name, phone, by_email["id"]),
                    )
                    self._conn.commit()
                    updated = self._conn.execute(
                        "SELECT * FROM client_users WHERE id = ?",
                        (by_email["id"],),
                    ).fetchone()
                    return {"ok": True, "account": self._row_to_account(updated)}

            if not email:
                email = f"{clean_clerk_id}@clerk.local"

            acc_id = _create_id("acc")
            cli_id = _create_id("cli")
            self._conn.execute(
                """
                INSERT INTO client_users (
                    id, client_id, clerk_user_id, name, company, email, phone, billing_address,
                    password_hash, verified, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
                """,
                (
                    acc_id,
                    cli_id,
                    clean_clerk_id,
                    name,
                    company,
                    email,
                    phone,
                    billing_address,
                    hash_password(secrets.token_urlsafe(24)),
                    _now_iso(),
                ),
            )
            self._conn.commit()
            created = self._conn.execute(
                "SELECT * FROM client_users WHERE id = ?",
                (acc_id,),
            ).fetchone()
            return {"ok": True, "account": self._row_to_account(created)}

