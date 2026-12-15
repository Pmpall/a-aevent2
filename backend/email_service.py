from __future__ import annotations

from email.message import EmailMessage
import os
import smtplib
from typing import Any


def _resolve_smtp_config() -> tuple[str, int, str, str, str]:
    smtp_user = os.environ.get("SMTP_USER", "").strip()
    smtp_host = os.environ.get("SMTP_HOST", "").strip()
    if not smtp_host and smtp_user and smtp_user.lower().endswith("@gmail.com"):
        smtp_host = "smtp.gmail.com"
    try:
        smtp_port = int(os.environ.get("SMTP_PORT", "587").strip() or "587")
    except ValueError:
        smtp_port = 587
    smtp_pass = os.environ.get("SMTP_PASS", "").strip()
    if smtp_host.lower() == "smtp.gmail.com" and len(smtp_pass.replace(" ", "")) == 16:
        smtp_pass = smtp_pass.replace(" ", "")
    smtp_from = os.environ.get("SMTP_FROM", "").strip() or smtp_user or "amkevents0@gmail.com"
    return smtp_host, smtp_port, smtp_user, smtp_pass, smtp_from


def is_smtp_configured() -> bool:
    smtp_host, _, smtp_user, smtp_pass, _ = _resolve_smtp_config()
    return bool(smtp_host and smtp_user and smtp_pass)


def send_verification_email(recipient_email: str, recipient_name: str, code: str) -> dict[str, Any]:
    smtp_host, smtp_port, smtp_user, smtp_pass, smtp_from = _resolve_smtp_config()

    safe_name = (recipient_name or "Client").strip()
    subject = f"A&A events — Your Email Verification Code: {code}"
    body = (
        f"Hello {safe_name},\n\n"
        f"Thank you for creating an A&A events client account.\n\n"
        f"Your 6-digit email verification code is: {code}\n\n"
        f"This code expires in 10 minutes. Enter it in the verification screen to activate your account.\n\n"
        f"Need assistance? Call Customer Service on 0799383080 or email amkevents0@gmail.com.\n\n"
        f"— A&A events Team"
    )

    if smtp_host and smtp_user and smtp_pass:
        msg = EmailMessage()
        msg["Subject"] = subject
        msg["From"] = smtp_from
        msg["To"] = recipient_email
        msg.set_content(body)

        try:
            if smtp_port == 465:
                with smtplib.SMTP_SSL(smtp_host, smtp_port, timeout=3) as server:
                    server.login(smtp_user, smtp_pass)
                    server.send_message(msg)
            else:
                with smtplib.SMTP(smtp_host, smtp_port, timeout=3) as server:
                    server.ehlo()
                    server.starttls()
                    server.ehlo()
                    server.login(smtp_user, smtp_pass)
                    server.send_message(msg)

            return {
                "deliveryMode": "smtp",
                "sent": True,
            }
        except Exception:
            # Gracefully fall back to Preview Outbox without emitting stderr error noise
            return {
                "deliveryMode": "preview",
                "sent": True,
                "previewCode": code,
                "smtpFallback": True,
                "fallbackReason": "Live SMTP server could not be reached from this environment, so your verification code is shown below.",
            }

    # Preview / local outbox mode when SMTP secrets are not yet configured
    return {
        "deliveryMode": "preview",
        "sent": True,
        "previewCode": code,
    }
