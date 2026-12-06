import re
import secrets
import string

from fastapi import HTTPException, status

REGISTRATION_PATTERN = re.compile(r"^[A-Z0-9 -]{4,20}$")
INDIA_PHONE_PATTERN = re.compile(r"^(?:\+?91)?[6-9]\d{9}$")
CONTACT_PHONE_PATTERN = re.compile(r"^\+?[0-9]{7,15}$")


def normalize_registration(value: str) -> str:
    normalized = re.sub(r"[\s-]+", "", value).upper()
    if not REGISTRATION_PATTERN.fullmatch(value.strip().upper()) or not 4 <= len(normalized) <= 20:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Enter a valid vehicle registration number using 4–20 letters or numbers.",
        )
    return normalized


def normalize_indian_phone(value: str) -> str:
    compact = re.sub(r"[\s()-]", "", value)
    if not INDIA_PHONE_PATTERN.fullmatch(compact):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Enter a valid 10-digit Indian mobile number.",
        )
    digits = compact.removeprefix("+")
    if digits.startswith("91") and len(digits) == 12:
        return f"+{digits}"
    return f"+91{digits}"


def normalize_contact_phone(value: str) -> str:
    compact = re.sub(r"[\s()-]", "", value)
    if not CONTACT_PHONE_PATTERN.fullmatch(compact):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Enter a valid garage contact number.",
        )
    return compact


def make_coupon_id(registration: str) -> str:
    suffix = "".join(secrets.choice(string.ascii_uppercase + string.digits) for _ in range(6))
    return f"GD-{registration}-{suffix}"


def make_token() -> str:
    return secrets.token_urlsafe(32)
