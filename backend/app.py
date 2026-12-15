from __future__ import annotations

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import hmac
import json
import os
from pathlib import Path
import platform
from typing import Any
from urllib.parse import parse_qs, urlparse

from backend.auth_store import AuthError, AuthStore
from backend.email_service import is_smtp_configured
from backend.mpesa_daraja import DarajaError, DarajaService, is_daraja_configured

MAX_BODY_BYTES = 65536
DB_PATH = Path(__file__).resolve().parent / "data" / "aa_events.db"

_STORE = AuthStore(DB_PATH)
_DARAJA = DarajaService(DB_PATH)


def _extract_bearer(headers: Any) -> str:
    auth_header = headers.get("Authorization", "")
    if auth_header.startswith("Bearer "):
        return auth_header[7:].strip()
    return ""


def _extract_verified_clerk_user_id(headers: Any) -> str:
    expected_secret = os.environ.get("INTERNAL_GATEWAY_SECRET", "")
    provided_secret = headers.get("X-Internal-Gateway-Secret", "")
    if expected_secret and not hmac.compare_digest(provided_secret, expected_secret):
        return ""
    return str(headers.get("X-Clerk-User-Id", "")).strip()


class AABackendHandler(BaseHTTPRequestHandler):
    server_version = "AAEventsPython/1.0"

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        # Suppress noisy access logs; keep stderr clean for actual errors
        return

    def _send_json(self, status: int, payload: dict[str, Any]) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _read_json_body(self) -> dict[str, Any]:
        length_str = self.headers.get("Content-Length", "0")
        try:
            length = int(length_str)
        except ValueError as exc:
            raise AuthError("Invalid Content-Length header.", 400) from exc

        if length < 0 or length > MAX_BODY_BYTES:
            raise AuthError("Request payload exceeds allowed size.", 413)
        if length == 0:
            return {}

        raw = self.rfile.read(length)
        try:
            parsed = json.loads(raw.decode("utf-8"))
        except Exception as exc:
            raise AuthError("Malformed JSON request body.", 400) from exc

        if not isinstance(parsed, dict):
            raise AuthError("JSON body must be an object.", 400)
        return parsed

    def do_GET(self) -> None:  # noqa: N802
        parsed_url = urlparse(self.path)
        path = parsed_url.path

        try:
            if path == "/api/health":
                self._send_json(
                    200,
                    {
                        "ok": True,
                        "backend": "python",
                        "pythonVersion": platform.python_version(),
                        "smtpConfigured": is_smtp_configured(),
                        "clerkGatewayConfigured": bool(os.environ.get("CLERK_SECRET_KEY")),
                        "mpesaDarajaConfigured": is_daraja_configured(),
                    },
                )
                return

            if path == "/api/auth/me":
                clerk_user_id = _extract_verified_clerk_user_id(self.headers)
                account = _STORE.get_clerk_account(clerk_user_id) if clerk_user_id else None
                if not account:
                    token = _extract_bearer(self.headers)
                    account = _STORE.get_session_account(token)
                if not account:
                    self._send_json(200, {"ok": True, "authenticated": False, "account": None})
                    return
                self._send_json(200, {"ok": True, "authenticated": True, "account": account})
                return

            if path == "/api/clients/verified":
                self._send_json(200, {"ok": True, "clients": _STORE.list_verified_clients()})
                return

            if path == "/api/mpesa/config":
                self._send_json(200, _DARAJA.get_public_status())
                return

            if path == "/api/mpesa/status":
                qs = parse_qs(parsed_url.query)
                checkout_id = (qs.get("checkoutRequestId") or [""])[0]
                self._send_json(200, _DARAJA.query_stk_status(checkout_id))
                return

            if path == "/api/mpesa/transactions":
                self._send_json(200, {"ok": True, "transactions": _DARAJA.list_transactions()})
                return

            self._send_json(404, {"ok": False, "error": "Endpoint not found."})
        except DarajaError as err:
            payload: dict[str, Any] = {"ok": False, "error": err.message}
            payload.update(err.extra)
            self._send_json(err.status, payload)
        except Exception:
            self._send_json(500, {"ok": False, "error": "Internal server error."})

    def do_POST(self) -> None:  # noqa: N802
        path = urlparse(self.path).path

        try:
            body = self._read_json_body()

            if path == "/api/auth/register":
                result = _STORE.register_client(body)
                self._send_json(201, result)
                return

            if path == "/api/auth/verify-code":
                result = _STORE.verify_email_code(
                    str(body.get("email") or ""),
                    str(body.get("code") or ""),
                )
                self._send_json(200, result)
                return

            if path == "/api/auth/resend-code":
                result = _STORE.resend_verification_code(str(body.get("email") or ""))
                self._send_json(200, result)
                return

            if path == "/api/auth/login":
                result = _STORE.login_client(
                    str(body.get("email") or ""),
                    str(body.get("password") or ""),
                )
                self._send_json(200, result)
                return

            if path == "/api/auth/clerk-sync":
                clerk_user_id = _extract_verified_clerk_user_id(self.headers)
                if not clerk_user_id:
                    raise AuthError("Authenticated Clerk session required.", 401)
                result = _STORE.sync_clerk_user(clerk_user_id, body)
                self._send_json(200, result)
                return

            if path == "/api/mpesa/stkpush":
                origin_hint = str(self.headers.get("X-Public-Origin") or "").strip()
                result = _DARAJA.initiate_stk_push(body, origin_hint=origin_hint)
                self._send_json(200, result)
                return

            if path == "/api/mpesa/callback":
                result = _DARAJA.handle_callback(body)
                self._send_json(200, result)
                return

            if path == "/api/auth/logout":
                token = _extract_bearer(self.headers)
                _STORE.logout_session(token)
                self._send_json(200, {"ok": True})
                return

            self._send_json(404, {"ok": False, "error": "Endpoint not found."})
        except (AuthError, DarajaError) as err:
            payload: dict[str, Any] = {"ok": False, "error": err.message}
            payload.update(err.extra)
            self._send_json(err.status, payload)
        except Exception:
            self._send_json(500, {"ok": False, "error": "Internal server error."})


def main() -> None:
    port = int(os.environ.get("PYTHON_BACKEND_PORT", "8001"))
    server = ThreadingHTTPServer(("127.0.0.1", port), AABackendHandler)
    print(f"A&A events Python backend listening on http://127.0.0.1:{port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
