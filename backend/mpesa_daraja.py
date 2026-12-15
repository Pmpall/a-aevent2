from __future__ import annotations

import base64
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import re
import sqlite3
import threading
import time
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

EAT_TZ = timezone(timedelta(hours=3))
DEFAULT_SANDBOX_SHORTCODE = "174379"


class DarajaError(Exception):
    def __init__(self, message: str, status: int = 400, extra: dict[str, Any] | None = None):
        super().__init__(message)
        self.message = message
        self.status = status
        self.extra = extra or {}


def normalize_kenyan_msisdn(phone_raw: str) -> str:
    cleaned = "".join(ch for ch in (phone_raw or "").strip() if ch.isdigit() or ch == "+")
    if cleaned.startswith("+"):
        cleaned = cleaned[1:]
    if len(cleaned) == 10 and cleaned.startswith(("07", "01")):
        cleaned = f"254{cleaned[1:]}"
    elif len(cleaned) == 9 and cleaned.startswith(("7", "1")):
        cleaned = f"254{cleaned}"

    if len(cleaned) != 12 or not cleaned.startswith(("2547", "2541")) or not cleaned.isdigit():
        raise DarajaError(
            "Enter a valid Kenyan M-Pesa phone number (07XX XXX XXX, 01XX XXX XXX, or +254 7XX XXX XXX).",
            400,
        )
    return cleaned


def get_daraja_config() -> dict[str, str]:
    env = (os.environ.get("MPESA_ENV") or "sandbox").strip().lower()
    if env not in {"sandbox", "production"}:
        env = "sandbox"

    consumer_key = (os.environ.get("MPESA_CONSUMER_KEY") or "").strip()
    consumer_secret = (os.environ.get("MPESA_CONSUMER_SECRET") or "").strip()
    shortcode = (os.environ.get("MPESA_SHORTCODE") or DEFAULT_SANDBOX_SHORTCODE).strip()
    passkey = (os.environ.get("MPESA_PASSKEY") or "").strip()
    tx_type = (os.environ.get("MPESA_TRANSACTION_TYPE") or "CustomerPayBillOnline").strip()
    if tx_type not in {"CustomerPayBillOnline", "CustomerBuyGoodsOnline"}:
        tx_type = "CustomerPayBillOnline"
    callback_url = (os.environ.get("MPESA_CALLBACK_URL") or "").strip()

    base_url = (
        "https://api.safaricom.co.ke"
        if env == "production"
        else "https://sandbox.safaricom.co.ke"
    )
    return {
        "env": env,
        "base_url": base_url,
        "consumer_key": consumer_key,
        "consumer_secret": consumer_secret,
        "shortcode": shortcode,
        "passkey": passkey,
        "transaction_type": tx_type,
        "callback_url": callback_url,
    }


def _is_placeholder(val: str) -> bool:
    upper = val.upper()
    return not val or upper.startswith("YOUR_") or upper.startswith("MY_")


def is_daraja_configured() -> bool:
    cfg = get_daraja_config()
    return (
        not _is_placeholder(cfg["consumer_key"])
        and not _is_placeholder(cfg["consumer_secret"])
        and not _is_placeholder(cfg["shortcode"])
        and not _is_placeholder(cfg["passkey"])
    )


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _daraja_timestamp() -> str:
    return datetime.now(EAT_TZ).strftime("%Y%m%d%H%M%S")


def _build_daraja_password(shortcode: str, passkey: str, timestamp: str) -> str:
    raw = f"{shortcode}{passkey}{timestamp}".encode("utf-8")
    return base64.b64encode(raw).decode("ascii")


def _http_json(
    url: str,
    method: str = "GET",
    headers: dict[str, str] | None = None,
    body: dict[str, Any] | None = None,
    timeout: int = 15,
) -> dict[str, Any]:
    req_headers = {"Accept": "application/json"}
    if headers:
        req_headers.update(headers)
    data_bytes = None
    if body is not None:
        data_bytes = json.dumps(body).encode("utf-8")
        req_headers.setdefault("Content-Type", "application/json")

    req = Request(url, data=data_bytes, headers=req_headers, method=method)
    try:
        with urlopen(req, timeout=timeout) as resp:
            raw_text = resp.read().decode("utf-8")
            return json.loads(raw_text) if raw_text else {}
    except HTTPError as err:
        err_text = err.read().decode("utf-8", errors="replace")
        try:
            parsed = json.loads(err_text)
        except Exception:
            parsed = {}
        msg = (
            parsed.get("errorMessage")
            or parsed.get("ResponseDescription")
            or parsed.get("message")
            or (
                "Safaricom Daraja API is momentarily busy (HTTP 429). Wait a few seconds and retry."
                if err.code == 429
                else f"Safaricom Daraja API returned HTTP {err.code}."
            )
        )
        raise DarajaError(
            str(msg),
            502 if err.code >= 500 else (429 if err.code == 429 else 400),
            {"daraja": parsed, "httpCode": err.code},
        ) from err
    except URLError as err:
        raise DarajaError(f"Could not reach Safaricom Daraja API: {err.reason}", 502) from err
    except TimeoutError as err:
        raise DarajaError("Safaricom Daraja API request timed out.", 504) from err


class DarajaService:
    def __init__(self, db_path: str | Path, http_fn: Any = _http_json):
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._http = http_fn
        self._cached_token: str | None = None
        self._token_expires_at: float = 0.0
        self._conn = sqlite3.connect(str(self.db_path), timeout=10.0, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._conn.execute("PRAGMA journal_mode=WAL")
        self._conn.execute("PRAGMA busy_timeout=5000")
        self._init_schema()

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    def _init_schema(self) -> None:
        with self._lock:
            self._conn.execute(
                """
                CREATE TABLE IF NOT EXISTS mpesa_transactions (
                    checkout_request_id TEXT PRIMARY KEY,
                    merchant_request_id TEXT NOT NULL DEFAULT '',
                    invoice_id TEXT NOT NULL DEFAULT '',
                    invoice_number TEXT NOT NULL DEFAULT '',
                    client_id TEXT NOT NULL DEFAULT '',
                    phone_msisdn TEXT NOT NULL DEFAULT '',
                    amount REAL NOT NULL DEFAULT 0,
                    status TEXT NOT NULL DEFAULT 'pending',
                    result_code INTEGER,
                    result_desc TEXT NOT NULL DEFAULT '',
                    mpesa_receipt TEXT NOT NULL DEFAULT '',
                    transaction_date TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
                """
            )
            self._conn.commit()

    def get_public_status(self) -> dict[str, Any]:
        cfg = get_daraja_config()
        app_url = (os.environ.get("APP_URL") or "").strip().rstrip("/")
        resolved_callback = cfg["callback_url"] or (f"{app_url}/api/mpesa/callback" if app_url else "")
        return {
            "ok": True,
            "configured": is_daraja_configured(),
            "environment": cfg["env"],
            "shortcode": cfg["shortcode"],
            "transactionType": cfg["transaction_type"],
            "callbackUrl": resolved_callback,
        }

    def _get_access_token(self, cfg: dict[str, str]) -> str:
        now = time.time()
        if self._cached_token and now < self._token_expires_at - 60:
            return self._cached_token

        creds = f"{cfg['consumer_key']}:{cfg['consumer_secret']}".encode("utf-8")
        basic = base64.b64encode(creds).decode("ascii")
        url = f"{cfg['base_url']}/oauth/v1/generate?grant_type=client_credentials"
        res = self._http(
            url,
            method="GET",
            headers={"Authorization": f"Basic {basic}"},
        )
        token = str(res.get("access_token") or "").strip()
        if not token:
            raise DarajaError("Failed to obtain access token from Safaricom Daraja API.", 502)

        try:
            expires_in = int(res.get("expires_in") or 3599)
        except (TypeError, ValueError):
            expires_in = 3599

        self._cached_token = token
        self._token_expires_at = now + max(120, expires_in)
        return token

    @staticmethod
    def _row_to_tx(row: sqlite3.Row) -> dict[str, Any]:
        return {
            "checkoutRequestId": row["checkout_request_id"],
            "merchantRequestId": row["merchant_request_id"],
            "invoiceId": row["invoice_id"],
            "invoiceNumber": row["invoice_number"],
            "clientId": row["client_id"],
            "phoneMsisdn": row["phone_msisdn"],
            "amount": row["amount"],
            "status": row["status"],
            "resultCode": row["result_code"],
            "resultDesc": row["result_desc"],
            "mpesaReceipt": row["mpesa_receipt"],
            "transactionDate": row["transaction_date"],
            "createdAt": row["created_at"],
            "updatedAt": row["updated_at"],
        }

    def _resolve_callback_url(self, cfg: dict[str, str], origin_hint: str = "") -> str:
        if cfg["callback_url"]:
            return cfg["callback_url"]
        app_url = (os.environ.get("APP_URL") or "").strip().rstrip("/")
        if app_url.startswith("https://"):
            return f"{app_url}/api/mpesa/callback"
        hint = origin_hint.strip().rstrip("/")
        if hint.startswith("https://"):
            return f"{hint}/api/mpesa/callback"
        raise DarajaError(
            "MPESA_CALLBACK_URL (public HTTPS endpoint) is required when APP_URL is not HTTPS.",
            400,
        )

    def initiate_stk_push(self, payload: dict[str, Any], origin_hint: str = "") -> dict[str, Any]:
        if not is_daraja_configured():
            raise DarajaError(
                "Safaricom Daraja API keys are not configured. Set MPESA_CONSUMER_KEY, MPESA_CONSUMER_SECRET, MPESA_SHORTCODE, and MPESA_PASSKEY in Secrets.",
                503,
                {"configured": False},
            )

        msisdn = normalize_kenyan_msisdn(str(payload.get("phone") or ""))
        try:
            amount_num = float(payload.get("amount") or 0)
        except (TypeError, ValueError) as exc:
            raise DarajaError("Valid payment amount is required.", 400) from exc
        if amount_num <= 0:
            raise DarajaError("Payment amount must be greater than Ksh 0.", 400)

        daraja_amount = max(1, int(round(amount_num)))
        invoice_id = str(payload.get("invoiceId") or "").strip()[:128]
        raw_inv_num = str(payload.get("invoiceNumber") or "AAEvents").strip()
        invoice_number = re.sub(r"[^A-Za-z0-9-]", "", raw_inv_num)[:12] or "AAEvents"
        client_id = str(payload.get("clientId") or "").strip()[:128]
        raw_desc = str(payload.get("description") or f"Pay {invoice_number}").strip()
        desc = re.sub(r"\s+", " ", re.sub(r"[^A-Za-z0-9 -]", " ", raw_desc)).strip()[:13] or "AAEventsPay"

        cfg = get_daraja_config()
        callback_url = self._resolve_callback_url(cfg, origin_hint)
        timestamp = _daraja_timestamp()
        password = _build_daraja_password(cfg["shortcode"], cfg["passkey"], timestamp)
        token = self._get_access_token(cfg)

        stk_body = {
            "BusinessShortCode": cfg["shortcode"],
            "Password": password,
            "Timestamp": timestamp,
            "TransactionType": cfg["transaction_type"],
            "Amount": daraja_amount,
            "PartyA": msisdn,
            "PartyB": cfg["shortcode"],
            "PhoneNumber": msisdn,
            "CallBackURL": callback_url,
            "AccountReference": invoice_number,
            "TransactionDesc": desc,
        }

        res = self._http(
            f"{cfg['base_url']}/mpesa/stkpush/v1/processrequest",
            method="POST",
            headers={"Authorization": f"Bearer {token}"},
            body=stk_body,
        )

        resp_code = str(res.get("ResponseCode") or "")
        checkout_id = str(res.get("CheckoutRequestID") or "").strip()
        merchant_id = str(res.get("MerchantRequestID") or "").strip()
        customer_msg = str(
            res.get("CustomerMessage")
            or res.get("ResponseDescription")
            or "STK Push sent. Check your phone to enter your M-Pesa PIN."
        )

        if resp_code != "0" or not checkout_id:
            raise DarajaError(
                str(res.get("ResponseDescription") or "Safaricom rejected STK Push request."),
                400,
                {"daraja": res},
            )

        now = _now_iso()
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO mpesa_transactions (
                    checkout_request_id, merchant_request_id, invoice_id, invoice_number,
                    client_id, phone_msisdn, amount, status, result_desc, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)
                ON CONFLICT(checkout_request_id) DO UPDATE SET
                    updated_at = excluded.updated_at
                """,
                (
                    checkout_id,
                    merchant_id,
                    invoice_id,
                    invoice_number,
                    client_id,
                    msisdn,
                    amount_num,
                    customer_msg,
                    now,
                    now,
                ),
            )
            self._conn.commit()

        return {
            "ok": True,
            "mode": "daraja_live",
            "environment": cfg["env"],
            "shortcode": cfg["shortcode"],
            "checkoutRequestId": checkout_id,
            "merchantRequestId": merchant_id,
            "customerMessage": customer_msg,
            "phoneMsisdn": msisdn,
            "amount": daraja_amount,
        }

    def handle_callback(self, payload: dict[str, Any]) -> dict[str, Any]:
        body = payload.get("Body") if isinstance(payload, dict) else None
        stk_cb = body.get("stkCallback") if isinstance(body, dict) else None
        if not isinstance(stk_cb, dict):
            return {"ResultCode": 0, "ResultDesc": "Accepted"}

        checkout_id = str(stk_cb.get("CheckoutRequestID") or "").strip()
        merchant_id = str(stk_cb.get("MerchantRequestID") or "").strip()
        result_desc = str(stk_cb.get("ResultDesc") or "").strip()
        try:
            result_code = int(stk_cb.get("ResultCode"))
        except (TypeError, ValueError):
            result_code = -1

        meta_items: dict[str, Any] = {}
        cb_meta = stk_cb.get("CallbackMetadata")
        if isinstance(cb_meta, dict) and isinstance(cb_meta.get("Item"), list):
            for item in cb_meta["Item"]:
                if isinstance(item, dict) and item.get("Name"):
                    meta_items[str(item["Name"])] = item.get("Value")

        receipt = str(meta_items.get("MpesaReceiptNumber") or "").strip()
        tx_date = str(meta_items.get("TransactionDate") or "").strip()
        phone_val = str(meta_items.get("PhoneNumber") or "").strip()
        amount_val = meta_items.get("Amount")

        if result_code == 0:
            next_status = "completed"
        elif result_code == 1032:
            next_status = "cancelled"
        else:
            next_status = "failed"

        if checkout_id:
            now = _now_iso()
            with self._lock:
                existing = self._conn.execute(
                    "SELECT checkout_request_id FROM mpesa_transactions WHERE checkout_request_id = ?",
                    (checkout_id,),
                ).fetchone()
                if existing:
                    self._conn.execute(
                        """
                        UPDATE mpesa_transactions
                        SET status = ?,
                            result_code = ?,
                            result_desc = ?,
                            mpesa_receipt = COALESCE(NULLIF(?, ''), mpesa_receipt),
                            transaction_date = COALESCE(NULLIF(?, ''), transaction_date),
                            phone_msisdn = COALESCE(NULLIF(?, ''), phone_msisdn),
                            updated_at = ?
                        WHERE checkout_request_id = ?
                        """,
                        (
                            next_status,
                            result_code,
                            result_desc,
                            receipt,
                            tx_date,
                            phone_val,
                            now,
                            checkout_id,
                        ),
                    )
                else:
                    try:
                        parsed_amt = float(amount_val or 0)
                    except (TypeError, ValueError):
                        parsed_amt = 0.0
                    self._conn.execute(
                        """
                        INSERT INTO mpesa_transactions (
                            checkout_request_id, merchant_request_id, phone_msisdn, amount,
                            status, result_code, result_desc, mpesa_receipt, transaction_date,
                            created_at, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            checkout_id,
                            merchant_id,
                            phone_val,
                            parsed_amt,
                            next_status,
                            result_code,
                            result_desc,
                            receipt,
                            tx_date,
                            now,
                            now,
                        ),
                    )
                self._conn.commit()

        return {"ResultCode": 0, "ResultDesc": "Accepted"}

    def query_stk_status(self, checkout_request_id: str) -> dict[str, Any]:
        clean_id = (checkout_request_id or "").strip()
        if not clean_id:
            raise DarajaError("checkoutRequestId is required.", 400)

        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM mpesa_transactions WHERE checkout_request_id = ?",
                (clean_id,),
            ).fetchone()

        if row and row["status"] != "pending":
            return {"ok": True, "transaction": self._row_to_tx(row)}

        if not is_daraja_configured():
            if row:
                return {"ok": True, "transaction": self._row_to_tx(row)}
            raise DarajaError("Transaction not found.", 404)

        cfg = get_daraja_config()
        timestamp = _daraja_timestamp()
        password = _build_daraja_password(cfg["shortcode"], cfg["passkey"], timestamp)
        token = self._get_access_token(cfg)

        try:
            res = self._http(
                f"{cfg['base_url']}/mpesa/stkpushquery/v1/query",
                method="POST",
                headers={"Authorization": f"Bearer {token}"},
                body={
                    "BusinessShortCode": cfg["shortcode"],
                    "Password": password,
                    "Timestamp": timestamp,
                    "CheckoutRequestID": clean_id,
                },
            )
        except DarajaError as err:
            # Daraja returns HTTP 500/400 with errorCode 500.001.1001 while prompt is still open,
            # or HTTP 429 when Sandbox rate-limits rapid status queries.
            daraja_msg = str(err.message or "").lower()
            daraja_body = err.extra.get("daraja") if isinstance(err.extra, dict) else None
            daraja_code = str(daraja_body.get("errorCode") or "").lower() if isinstance(daraja_body, dict) else ""
            http_code = err.extra.get("httpCode") if isinstance(err.extra, dict) else None
            if (
                http_code == 429
                or "http 429" in daraja_msg
                or "being processed" in daraja_msg
                or "500.001" in daraja_msg
                or "500.001" in daraja_code
            ):
                if row:
                    return {"ok": True, "transaction": self._row_to_tx(row)}
            raise

        raw_code = res.get("ResultCode")
        result_desc = str(res.get("ResultDesc") or res.get("ResponseDescription") or "").strip()
        if raw_code is not None and str(raw_code).strip() != "":
            try:
                code_int = int(str(raw_code))
            except ValueError:
                code_int = -1

            if code_int == 0:
                next_status = "completed"
            elif code_int == 1032:
                next_status = "cancelled"
            else:
                next_status = "failed"

            now = _now_iso()
            with self._lock:
                self._conn.execute(
                    """
                    UPDATE mpesa_transactions
                    SET status = ?,
                        result_code = ?,
                        result_desc = COALESCE(NULLIF(?, ''), result_desc),
                        updated_at = ?
                    WHERE checkout_request_id = ?
                    """,
                    (next_status, code_int, result_desc, now, clean_id),
                )
                self._conn.commit()
                row = self._conn.execute(
                    "SELECT * FROM mpesa_transactions WHERE checkout_request_id = ?",
                    (clean_id,),
                ).fetchone()

        if row:
            return {"ok": True, "transaction": self._row_to_tx(row)}

        return {
            "ok": True,
            "transaction": {
                "checkoutRequestId": clean_id,
                "status": "pending",
                "resultCode": None,
                "resultDesc": result_desc,
                "mpesaReceipt": "",
            },
        }

    def list_transactions(self, limit: int = 25) -> list[dict[str, Any]]:
        safe_limit = max(1, min(100, int(limit)))
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM mpesa_transactions ORDER BY created_at DESC LIMIT ?",
                (safe_limit,),
            ).fetchall()
            return [self._row_to_tx(r) for r in rows]
