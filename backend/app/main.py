import asyncio
import hashlib
import hmac
import ipaddress
import json
import logging
import math
import re
import secrets
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Any, Literal
from uuid import UUID, uuid4

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, ConfigDict, Field, field_validator
from postgrest.exceptions import APIError
from supabase import Client, create_client
from supabase_auth.errors import AuthApiError

from .config import get_settings
from .security import make_coupon_id, make_token, normalize_contact_phone, normalize_indian_phone, normalize_registration

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("garage_deals")
settings = get_settings()
DEMO_ADMIN_CUSTOMER_ID = UUID("00000000-0000-4000-8000-000000000001")

app = FastAPI(
    title="Garage Deals API",
    version="1.0.0",
    description="Authenticated API for the Garage Deals marketplace, purchases, and redemptions.",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "x-razorpay-signature"],
)

bearer = HTTPBearer(auto_error=False)
_supabase: Client | None = None


@app.exception_handler(APIError)
async def handle_postgrest_error(request: Request, exc: APIError) -> JSONResponse:
    error_code = getattr(exc, "code", None)
    if error_code in {"42703", "42P01", "PGRST200", "PGRST201"}:
        logger.warning("Supabase database schema is missing an application migration (%s)", error_code)
        return JSONResponse(
            status_code=503,
            content={"detail": "Supabase tables are behind this app. Apply the latest schema migration, then retry."},
        )
    logger.error("Supabase database request failed (%s)", error_code or "unknown")
    return JSONResponse(
        status_code=502,
        content={"detail": "Supabase could not complete this request. Check the latest database schema and try again."},
    )


class User(BaseModel):
    id: UUID
    email: str | None = None
    phone: str | None = None
    full_name: str | None = None
    role: Literal["customer", "admin", "garage_staff"]
    garage_id: UUID | None = None


def _customer_user(customer: dict[str, Any]) -> User:
    return User(
        id=customer["customer_id"],
        email=customer.get("email"),
        phone=customer.get("phone"),
        full_name=customer.get("full_name"),
        role=customer["role"],
        garage_id=customer.get("garage_id"),
    )


class GarageInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=2, max_length=120)
    description: str | None = Field(default=None, max_length=2000)
    address: str | None = Field(default=None, max_length=400)
    locality: str | None = Field(default=None, max_length=120)
    city: str = Field(default="Hyderabad", min_length=2, max_length=100)
    postal_code: str | None = Field(default=None, max_length=20)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    phone: str | None = Field(default=None, max_length=30)
    contact_email: str | None = Field(default=None, max_length=320)
    whatsapp_phone: str | None = Field(default=None, max_length=30)
    logo_url: str | None = Field(default=None, max_length=1000)
    is_active: bool = False

    @field_validator("phone")
    @classmethod
    def normalize_phone(cls, value: str | None) -> str | None:
        return normalize_contact_phone(value) if value else None

    @field_validator("whatsapp_phone")
    @classmethod
    def normalize_whatsapp(cls, value: str | None) -> str | None:
        return normalize_indian_phone(value) if value else None


class GaragePatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=2, max_length=120)
    description: str | None = Field(default=None, max_length=2000)
    address: str | None = Field(default=None, max_length=400)
    locality: str | None = Field(default=None, max_length=120)
    city: str | None = Field(default=None, min_length=2, max_length=100)
    postal_code: str | None = Field(default=None, max_length=20)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    phone: str | None = Field(default=None, max_length=30)
    contact_email: str | None = Field(default=None, max_length=320)
    whatsapp_phone: str | None = Field(default=None, max_length=30)
    logo_url: str | None = Field(default=None, max_length=1000)
    is_active: bool | None = None

    @field_validator("phone")
    @classmethod
    def normalize_phone(cls, value: str | None) -> str | None:
        return normalize_contact_phone(value) if value else None

    @field_validator("whatsapp_phone")
    @classmethod
    def normalize_whatsapp(cls, value: str | None) -> str | None:
        return normalize_indian_phone(value) if value else None


class OfferInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    garage_ids: list[UUID] = Field(min_length=1, max_length=100)
    title: str = Field(min_length=2, max_length=160)
    description: str = Field(default="", max_length=5000)
    price_inr: Decimal | None = Field(default=None, ge=1, max_digits=10, decimal_places=2)
    validity_days: int = Field(default=365, ge=1, le=3650)
    terms_and_conditions: list[str] = Field(default_factory=list, max_length=30)
    status: Literal["draft", "published", "archived"] = "draft"
    is_featured: bool = False


class OfferPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    garage_ids: list[UUID] | None = Field(default=None, min_length=1, max_length=100)
    title: str | None = Field(default=None, min_length=2, max_length=160)
    description: str | None = Field(default=None, max_length=5000)
    price_inr: Decimal | None = Field(default=None, ge=1, max_digits=10, decimal_places=2)
    validity_days: int | None = Field(default=None, ge=1, le=3650)
    terms_and_conditions: list[str] | None = Field(default=None, max_length=30)
    status: Literal["draft", "published", "archived"] | None = None
    is_featured: bool | None = None


class BenefitInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=2, max_length=180)
    description: str | None = Field(default=None, max_length=1000)
    max_uses_per_pass: int = Field(default=1, ge=1, le=1000)
    is_redeemable: bool = True
    quantity_confirmed: bool = False
    display_order: int = Field(default=0, ge=0, le=10000)


class BenefitPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=2, max_length=180)
    description: str | None = Field(default=None, max_length=1000)
    max_uses_per_pass: int | None = Field(default=None, ge=1, le=1000)
    is_redeemable: bool | None = None
    quantity_confirmed: bool | None = None
    display_order: int | None = Field(default=None, ge=0, le=10000)


class CheckoutInput(BaseModel):
    offer_id: UUID
    garage_id: UUID
    vehicle_registration: str = Field(min_length=4, max_length=20)
    expected_offer_updated_at: datetime
    payment_method: Literal["hosted", "upi_qr"] = "hosted"

    @field_validator("vehicle_registration")
    @classmethod
    def validate_registration(cls, value: str) -> str:
        return normalize_registration(value)

    @field_validator("expected_offer_updated_at")
    @classmethod
    def require_timezone(cls, value: datetime) -> datetime:
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("Offer revision timestamp must include a timezone.")
        return value


class VerifyPaymentInput(BaseModel):
    purchase_id: UUID
    razorpay_order_id: str = Field(min_length=8, max_length=100)
    razorpay_payment_id: str = Field(min_length=8, max_length=100)
    razorpay_signature: str = Field(min_length=32, max_length=256)


class DemoPaymentInput(BaseModel):
    outcome: Literal["paid", "failed"]


class VisitInput(BaseModel):
    entitlement_id: UUID


class ScanInput(BaseModel):
    token: str = Field(min_length=32, max_length=256)


class StaffAssignmentInput(BaseModel):
    phone: str = Field(min_length=10, max_length=16)
    garage_id: UUID

    @field_validator("phone")
    @classmethod
    def normalize_phone(cls, value: str) -> str:
        return normalize_indian_phone(value)


class DemoOtpInput(BaseModel):
    phone: str = Field(min_length=10, max_length=16)
    otp: str = Field(min_length=6, max_length=6)

    @field_validator("phone")
    @classmethod
    def normalize_phone(cls, value: str) -> str:
        return normalize_indian_phone(value)


class DemoAdminLoginInput(BaseModel):
    username: str = Field(min_length=3, max_length=100)
    password: str = Field(min_length=8, max_length=200)


def database() -> Client:
    global _supabase
    if not settings.supabase_url or not settings.supabase_anon_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Supabase URL or publishable key is missing from the server environment.",
        )
    if not settings.service_role_key_ready:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Set SUPABASE_SERVICE_ROLE_KEY to the Supabase secret key (sb_secret_...) or legacy service_role key. A publishable/anon key cannot manage admin data.",
        )
    if _supabase is None:
        _supabase = create_client(settings.supabase_url, settings.supabase_service_role_key)
    return _supabase


def rows(response: Any) -> list[dict[str, Any]]:
    data = response.data
    if data is None:
        return []
    return data if isinstance(data, list) else [data]


def first_row(response: Any) -> dict[str, Any] | None:
    found = rows(response)
    return found[0] if found else None


_demo_sessions: dict[str, tuple[User, datetime]] = {}
DEMO_SESSION_TTL = timedelta(hours=8)


def _is_local_demo_request(request: Request) -> bool:
    if not settings.local_demo_enabled or request.client is None:
        return False
    try:
        remote_is_loopback = ipaddress.ip_address(request.client.host).is_loopback
    except ValueError:
        return False
    return remote_is_loopback and request.url.hostname in {"localhost", "127.0.0.1", "::1"}


def _new_demo_session(user: User) -> dict[str, Any]:
    token = secrets.token_urlsafe(48)
    _demo_sessions[token] = (user, datetime.now(timezone.utc) + DEMO_SESSION_TTL)
    return {
        "access_token": token,
        "expires_in": int(DEMO_SESSION_TTL.total_seconds()),
        "profile": user.model_dump(mode="json"),
    }


def _get_demo_session(token: str) -> User | None:
    current = _demo_sessions.get(token)
    if current is None:
        return None
    user, expires_at = current
    if expires_at <= datetime.now(timezone.utc):
        _demo_sessions.pop(token, None)
        return None
    return user


def _get_or_create_demo_profile(phone: str) -> User:
    db = database()
    existing = first_row(
        db.table("customers").select("customer_id,email,phone,full_name,role,garage_id").eq("phone", phone).execute()
    )
    if existing is not None:
        return _customer_user(existing)

    auth_client = create_client(settings.supabase_url, settings.supabase_service_role_key)
    auth_user = next(
        (candidate for candidate in auth_client.auth.admin.list_users(page=1, per_page=1000) if candidate.phone == phone),
        None,
    )
    if auth_user is None:
        try:
            response = auth_client.auth.admin.create_user(
                {
                    "phone": phone,
                    "phone_confirm": True,
                    "user_metadata": {"full_name": "Garage Deals Demo Customer"},
                }
            )
            auth_user = response.user
        except AuthApiError:
            auth_user = next(
                (candidate for candidate in auth_client.auth.admin.list_users(page=1, per_page=1000) if candidate.phone == phone),
                None,
            )
            if auth_user is None:
                logger.exception("Could not provision local demo customer")
                raise HTTPException(status_code=502, detail="A demo account could not be created in Supabase.")

    customer = first_row(
        db.table("customers").select("customer_id,email,phone,full_name,role,garage_id")
        .eq("customer_id", auth_user.id).execute()
    )
    if customer is None:
        customer = first_row(
            db.table("customers")
            .insert(
                {
                    "customer_id": auth_user.id,
                    "email": auth_user.email,
                    "phone": phone,
                    "full_name": "Garage Deals Demo Customer",
                    "role": "customer",
                }
            )
            .select("customer_id,email,phone,full_name,role,garage_id")
            .execute()
        )
    if customer is None:
        raise HTTPException(status_code=500, detail="The demo customer account could not be loaded.")
    return _customer_user(customer)


def require_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
) -> User:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Sign in to continue.")
    if _is_local_demo_request(request):
        demo_user = _get_demo_session(credentials.credentials)
        if demo_user is not None:
            return demo_user
    if not settings.supabase_url or not settings.supabase_anon_key:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Supabase Auth is not configured.")

    try:
        response = httpx.get(
            f"{settings.supabase_url.rstrip('/')}/auth/v1/user",
            headers={
                "apikey": settings.supabase_anon_key,
                "Authorization": f"Bearer {credentials.credentials}",
            },
            timeout=10,
        )
    except httpx.RequestError as exc:
        logger.warning("Supabase Auth request failed: %s", exc)
        raise HTTPException(status_code=503, detail="Authentication service is temporarily unavailable.") from exc

    if response.status_code == 401:
        raise HTTPException(status_code=401, detail="Your session has expired. Sign in again.")
    if not response.is_success:
        logger.error("Supabase Auth returned HTTP %s", response.status_code)
        raise HTTPException(status_code=503, detail="Authentication service is temporarily unavailable.")

    auth_user = response.json()
    customer_id = auth_user.get("id")
    email = auth_user.get("email")
    phone = auth_user.get("phone")
    if not customer_id or not (email or phone):
        raise HTTPException(status_code=401, detail="The authenticated account is missing required identity data.")

    customer = first_row(
        database()
        .table("customers")
        .select("customer_id,email,phone,full_name,role,garage_id")
        .eq("customer_id", customer_id)
        .execute()
    )
    if customer is None:
        raise HTTPException(status_code=403, detail="Your customer account is not ready. Contact support.")
    return _customer_user(customer)


def require_admin(user: User = Depends(require_current_user)) -> User:
    if user.role != "admin":
        raise HTTPException(status_code=403, detail="Admin access is required.")
    return user


def require_staff(user: User = Depends(require_current_user)) -> User:
    if user.role not in ("admin", "garage_staff"):
        raise HTTPException(status_code=403, detail="Garage staff access is required.")
    return user


def require_razorpay() -> None:
    if not settings.razorpay_ready:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Razorpay is not configured. Complete the payment environment settings.",
        )


def slugify(value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")
    return slug[:100] or "garage-deal"


def distance_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    earth_radius_km = 6371.0088
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lon2 - lon1)
    a = math.sin(d_phi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2) ** 2
    return earth_radius_km * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def live_offer_ready(offer: dict[str, Any], garage: dict[str, Any]) -> bool:
    return bool(
        offer.get("price_inr") is not None
        and garage.get("address")
        and garage.get("is_active") is True
    )


@app.get("/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "supabase_configured": settings.supabase_ready,
        "supabase_service_key_ready": settings.service_role_key_ready,
        "razorpay_configured": settings.razorpay_ready,
        "email_notifications_configured": settings.email_notifications_ready,
        "whatsapp_notifications_configured": settings.whatsapp_notifications_ready,
        "local_admin_preview": settings.local_admin_preview_enabled,
        "demo_mode": settings.local_demo_enabled,
    }


@app.post("/api/demo/auth/otp")
def verify_demo_otp(payload: DemoOtpInput, request: Request) -> dict[str, Any]:
    if not _is_local_demo_request(request):
        raise HTTPException(status_code=404, detail="Demo sign-in is only available on the local development site.")
    if not hmac.compare_digest(payload.otp, settings.demo_otp_code):
        raise HTTPException(status_code=401, detail="That demo code is incorrect.")
    user = _get_or_create_demo_profile(payload.phone)
    if user.role != "customer":
        raise HTTPException(status_code=403, detail="Use a customer phone number for the demo customer flow.")
    return _new_demo_session(user)


@app.post("/api/demo/admin/login")
def login_demo_admin(payload: DemoAdminLoginInput, request: Request) -> dict[str, Any]:
    if not _is_local_demo_request(request) or not settings.local_admin_preview_enabled:
        raise HTTPException(status_code=404, detail="Local admin preview is not enabled.")
    username_matches = hmac.compare_digest(payload.username, settings.demo_admin_username)
    password_matches = hmac.compare_digest(payload.password, settings.demo_admin_password)
    if not settings.demo_admin_username or not settings.demo_admin_password or not username_matches or not password_matches:
        raise HTTPException(status_code=401, detail="Admin username or password is incorrect.")
    return _new_demo_session(
        User(
            id=DEMO_ADMIN_CUSTOMER_ID,
            phone=settings.demo_admin_phone or None,
            full_name="Garage Deals Demo Admin",
            role="admin",
        )
    )


@app.get("/api/catalog")
def catalog(
    lat: float | None = Query(default=None, ge=-90, le=90),
    lon: float | None = Query(default=None, ge=-180, le=180),
    q: str | None = Query(default=None, max_length=120),
    radius_km: float = Query(default=25, ge=1, le=100),
) -> dict[str, Any]:
    if (lat is None) != (lon is None):
        raise HTTPException(status_code=422, detail="Provide both latitude and longitude for nearby search.")
    db = database()
    offers = rows(
        db.table("coupons")
        .select("id,title,description,price_inr,currency,validity_days,terms_and_conditions,benefits,updated_at,is_featured,is_demo")
        .eq("status", "published")
        .order("created_at", desc=True)
        .limit(500)
        .execute()
    )
    if not settings.local_demo_enabled:
        offers = [offer for offer in offers if not offer.get("is_demo", False)]
    coupon_ids = [offer["id"] for offer in offers]
    if not coupon_ids:
        return {"coupons": [], "nearby": [], "other_garages": [], "radius_km": radius_km}

    coupon_garage_rows = rows(
        db.table("coupon_garages")
        .select("coupon_id,garage_id")
        .in_("coupon_id", coupon_ids)
        .limit(1000)
        .execute()
    )
    mapped_garages_by_offer: dict[str, list[str]] = {}
    for mapping in coupon_garage_rows:
        mapped_garages_by_offer.setdefault(mapping["coupon_id"], []).append(mapping["garage_id"])
    garage_ids = list({garage_id for ids in mapped_garages_by_offer.values() for garage_id in ids})
    if not garage_ids:
        return {"coupons": [], "nearby": [], "other_garages": [], "radius_km": radius_km}
    garages = rows(
        db.table("garages")
        .select("id,name,description,address,locality,city,postal_code,latitude,longitude,phone,contact_email,whatsapp_phone,is_active,is_demo")
        .in_("id", garage_ids)
        .eq("is_active", True)
        .limit(500)
        .execute()
    )
    if not settings.local_demo_enabled:
        garages = [garage for garage in garages if not garage.get("is_demo", False)]
    garage_map = {garage["id"]: garage for garage in garages}
    coupon_rows: list[dict[str, Any]] = []
    offers_by_garage: dict[str, list[dict[str, Any]]] = {}
    for offer in offers:
        available_garage_ids = [
            garage_id
            for garage_id in mapped_garages_by_offer.get(offer["id"], [])
            if garage_id in garage_map and live_offer_ready(offer, garage_map[garage_id])
        ]
        if not available_garage_ids or offer.get("price_inr") is None:
            continue
        coupon = {
            "id": offer["id"],
            "garage_id": available_garage_ids[0],
            "title": offer["title"],
            "description": offer["description"],
            "price_inr": float(offer["price_inr"]),
            "currency": offer["currency"],
            "validity_days": offer["validity_days"],
            "terms_and_conditions": offer["terms_and_conditions"],
            "updated_at": offer["updated_at"],
            "is_featured": offer.get("is_featured", False),
            "is_demo": offer.get("is_demo", False),
            "garage_count": len(available_garage_ids),
            "benefits": sorted(offer.get("benefits") or [], key=lambda benefit: benefit["display_order"]),
        }
        coupon_rows.append(coupon)
        for garage_id in available_garage_ids:
            offers_by_garage.setdefault(garage_id, []).append(coupon)

    search = (q or "").strip().casefold()
    nearby: list[dict[str, Any]] = []
    other: list[dict[str, Any]] = []
    for garage in garages:
        if garage["id"] not in offers_by_garage:
            continue
        searchable = " ".join(
            str(garage.get(key) or "")
            for key in ("name", "address", "locality", "city", "postal_code")
        ).casefold()
        if search and search not in searchable:
            continue

        distance = None
        if lat is not None and garage["latitude"] is not None and garage["longitude"] is not None:
            distance = round(distance_km(lat, lon, garage["latitude"], garage["longitude"]), 1)

        item = {
            "id": garage["id"],
            "name": garage["name"],
            "description": garage["description"],
            "address": garage["address"],
            "locality": garage["locality"],
            "city": garage["city"],
            "postal_code": garage["postal_code"],
            "latitude": garage["latitude"],
            "longitude": garage["longitude"],
            "phone": garage["phone"],
            "distance_km": distance,
            "is_demo": garage.get("is_demo", False),
            "offers": offers_by_garage[garage["id"]],
        }
        if (search and lat is None) or (distance is not None and distance <= radius_km):
            nearby.append(item)
        else:
            other.append(item)

    nearby.sort(key=lambda garage: (garage["distance_km"] is None, garage["distance_km"] or 0, garage["name"]))
    other.sort(key=lambda garage: (garage["distance_km"] is None, garage["distance_km"] or 0, garage["name"]))
    coupon_rows.sort(key=lambda coupon: (not coupon["is_featured"], coupon["title"]))
    return {"coupons": coupon_rows, "nearby": nearby, "other_garages": other, "radius_km": radius_km}


@app.get("/api/me")
def get_me(user: User = Depends(require_current_user)) -> User:
    return user


def _purchase_response(purchase: dict[str, Any]) -> dict[str, Any]:
    coupon = purchase.get("coupons") or {}
    garage = purchase.get("garages") or {}
    terms_snapshot = purchase.get("terms_snapshot")
    entitlements = purchase.get("benefits_snapshot") or []
    activity = purchase.get("purchase_activity") or []
    used_by_entitlement: dict[str, int] = {}
    for item in activity:
        if item.get("event_type") == "benefit_redemption" and item.get("status") in ("active", "redeemed"):
            key = item["benefit_id"]
            used_by_entitlement[key] = used_by_entitlement.get(key, 0) + 1
    redemptions = [
        {
            "id": item["id"],
            "token": item.get("token"),
            "entitlement_id": item.get("benefit_id"),
            "visit_id": item.get("visit_id"),
            "status": item["status"],
            "activated_at": item["created_at"],
        }
        for item in activity
        if item.get("event_type") == "benefit_redemption"
    ]
    redemption_requests = [
        {
            "id": item["id"],
            "requested_at": item["created_at"],
            **(item.get("event_data") or {}),
        }
        for item in activity
        if item.get("event_type") == "redemption_request"
    ]

    return {
        "id": purchase["id"],
        "coupon_id": purchase["coupon_id"],
        "qr_token": purchase["qr_token"] if purchase["status"] == "paid" else None,
        "vehicle_registration": purchase["vehicle_registration"],
        "status": purchase["status"],
        "price_inr": float(purchase["price_inr"]),
        "purchased_at": purchase.get("paid_at"),
        "valid_until": purchase.get("valid_until"),
        "garage_name": purchase.get("garage_name_snapshot") or garage.get("name", "Garage"),
        "garage_address": garage.get("address"),
        "garage_phone": garage.get("phone"),
        "offer_title": purchase.get("coupon_title_snapshot") or coupon.get("title", "Service pass"),
        "terms_and_conditions": terms_snapshot if terms_snapshot is not None else coupon.get("terms_and_conditions") or [],
        "entitlements": [
            {
                "id": entitlement["id"],
                "title_snapshot": entitlement["title_snapshot"],
                "quantity_total": entitlement["quantity_total"],
                "quantity_used": used_by_entitlement.get(entitlement["id"], 0),
                "is_redeemable": entitlement["is_redeemable"],
            }
            for entitlement in entitlements
        ],
        "open_visit_id": purchase.get("current_visit_id"),
        "redemptions": redemptions,
        "latest_redemption_request": max(
            redemption_requests,
            key=lambda request: request["requested_at"],
            default=None,
        ),
    }


@app.get("/api/me/purchases")
def my_purchases(user: User = Depends(require_current_user)) -> list[dict[str, Any]]:
    db = database()
    db.rpc("expire_stale_purchase_reservations", {}).execute()
    purchases = rows(
        db.table("purchases")
        .select(
            "*,coupons(title,terms_and_conditions),garages(name,address,phone),purchase_activity(*)"
        )
        .eq("customer_id", str(user.id))
        .order("created_at", desc=True)
        .limit(100)
        .execute()
    )
    return [_purchase_response(purchase) for purchase in purchases]


def _razorpay_request(method: str, path: str, body: dict[str, Any] | None = None) -> dict[str, Any]:
    require_razorpay()
    try:
        response = httpx.request(
            method,
            f"https://api.razorpay.com/v1/{path.lstrip('/')}",
            auth=(settings.razorpay_key_id, settings.razorpay_key_secret),
            json=body,
            timeout=20,
        )
    except httpx.RequestError as exc:
        logger.warning("Razorpay request failed: %s", exc)
        raise HTTPException(status_code=502, detail="Payment provider is temporarily unavailable.") from exc
    if not response.is_success:
        logger.error("Razorpay returned HTTP %s for %s", response.status_code, method)
        raise HTTPException(status_code=502, detail="Payment provider could not complete the request.")
    return response.json()


@app.post("/api/checkout/orders")
def create_checkout_order(
    payload: CheckoutInput,
    request: Request,
    user: User = Depends(require_current_user),
) -> dict[str, Any]:
    demo_checkout = bool(request and settings.local_demo_enabled and _is_local_demo_request(request))
    if not demo_checkout:
        require_razorpay()
    db = database()
    offer = first_row(
        db.table("coupons")
        .select("id,title,price_inr,status,updated_at,is_demo")
        .eq("id", str(payload.offer_id))
        .eq("status", "published")
        .execute()
    )
    if offer is None or offer.get("price_inr") is None:
        raise HTTPException(status_code=404, detail="This pass is not available for purchase.")
    if offer.get("is_demo", False) and not demo_checkout:
        raise HTTPException(status_code=404, detail="This demo coupon is not available for a live checkout.")
    current_offer_updated_at = datetime.fromisoformat(str(offer["updated_at"]).replace("Z", "+00:00"))
    if current_offer_updated_at != payload.expected_offer_updated_at:
        raise HTTPException(status_code=409, detail="This pass was updated. Review its latest details before purchasing.")
    garage = first_row(
        db.table("garages")
        .select("id,name,is_active,address,locality,latitude,longitude,phone,contact_email,whatsapp_phone,is_demo")
        .eq("id", str(payload.garage_id))
        .execute()
    )
    if garage is None or not live_offer_ready(offer, garage):
        raise HTTPException(status_code=409, detail="This pass is not ready for purchase yet.")
    if garage.get("is_demo", False) and not demo_checkout:
        raise HTTPException(status_code=404, detail="This demo garage is not available for a live checkout.")

    db.rpc("expire_stale_purchase_reservations", {}).execute()
    coupon_id = make_coupon_id(payload.vehicle_registration)
    qr_token = make_token()
    try:
        reservation = db.rpc(
            "reserve_purchase",
            {
                "p_customer_id": str(user.id),
                "p_coupon_template_id": str(payload.offer_id),
                "p_garage_id": str(payload.garage_id),
                "p_vehicle_registration": payload.vehicle_registration,
                "p_coupon_id": coupon_id,
                "p_qr_token": qr_token,
                "p_payment_method": payload.payment_method,
                "p_expected_coupon_updated_at": payload.expected_offer_updated_at.isoformat(),
            },
        ).execute()
    except APIError as exc:
        error = str(exc).casefold()
        if "monthly_limit_reached" in error:
            raise HTTPException(status_code=409, detail="This garage has reached its 300-pass monthly checkout limit. Try again later.") from exc
        if "pending_checkout_exists" in error:
            raise HTTPException(status_code=409, detail="You already have a pending checkout for this garage. Finish or wait for it to expire first.") from exc
        if "coupon_not_available" in error or "garage_not_available" in error:
            raise HTTPException(status_code=409, detail="This pass is not currently available.") from exc
        if "coupon_updated_since_review" in error:
            raise HTTPException(status_code=409, detail="This pass was updated. Review its latest details before purchasing.") from exc
        if "coupon_not_available_at_garage" in error:
            raise HTTPException(status_code=409, detail="That coupon is not available at the selected garage.") from exc
        if "invalid_payment_method" in error:
            raise HTTPException(status_code=422, detail="Choose a supported payment method.") from exc
        logger.exception("Could not reserve checkout inventory")
        raise HTTPException(status_code=500, detail="Could not reserve this pass. Please try again.") from exc
    purchase_id = str(reservation.data)
    purchase_snapshot = first_row(
        db.table("purchases").select("price_inr").eq("id", purchase_id).execute()
    )
    if purchase_snapshot is None:
        db.rpc("release_purchase_reservation", {"p_purchase_id": purchase_id}).execute()
        raise HTTPException(status_code=500, detail="The reserved pass could not be loaded.")
    amount = int(Decimal(str(purchase_snapshot["price_inr"])) * 100)

    if demo_checkout:
        return {
            "purchase_id": purchase_id,
            "payment_method": "demo",
            "amount": amount,
            "currency": "INR",
            "description": offer["title"],
            "demo_qr_payload": f"GARAGE-DEALS-DEMO-NOT-PAYABLE|{purchase_id}|{amount}",
        }

    try:
        if payload.payment_method == "upi_qr":
            qr_expiry = datetime.now(timezone.utc) + timedelta(minutes=15)
            try:
                qr_code = _razorpay_request(
                    "POST",
                    "/payments/qr_codes",
                    {
                        "type": "upi_qr",
                        "name": "Garage Deals",
                        "usage": "single_use",
                        "fixed_amount": True,
                        "payment_amount": amount,
                        "description": offer["title"][:255],
                        "close_by": int(qr_expiry.timestamp()),
                        "notes": {"purchase_id": purchase_id},
                    },
                )
            except HTTPException as exc:
                logger.warning("Razorpay UPI QR creation failed: %s", exc.detail)
                raise HTTPException(
                    status_code=503,
                    detail="UPI QR is unavailable on this Razorpay account. Enable the QR Codes API or choose another payment method.",
                ) from exc
            if not qr_code.get("id") or not qr_code.get("image_url"):
                raise HTTPException(status_code=502, detail="Razorpay did not return a usable UPI QR code.")
            db.table("purchases").update(
                {
                    "razorpay_qr_code_id": qr_code["id"],
                    "razorpay_qr_image_url": qr_code["image_url"],
                }
            ).eq("id", purchase_id).execute()
            return {
                "purchase_id": purchase_id,
                "payment_method": "upi_qr",
                "amount": amount,
                "currency": "INR",
                "qr_code_id": qr_code["id"],
                "qr_image_url": qr_code["image_url"],
                "qr_expires_at": qr_expiry.isoformat(),
                "description": offer["title"],
            }

        razorpay_order = _razorpay_request(
            "POST",
            "/orders",
            {
                "amount": amount,
                "currency": "INR",
                "receipt": purchase_id,
                "notes": {"purchase_id": purchase_id, "customer_id": str(user.id)},
            },
        )
        db.table("purchases").update({"razorpay_order_id": razorpay_order["id"]}).eq("id", purchase_id).execute()
        return {
            "purchase_id": purchase_id,
            "payment_method": "hosted",
            "razorpay_order_id": razorpay_order["id"],
            "amount": amount,
            "currency": "INR",
            "key_id": settings.razorpay_key_id,
            "description": offer["title"],
        }
    except HTTPException:
        db.rpc("release_purchase_reservation", {"p_purchase_id": purchase_id}).execute()
        raise


@app.post("/api/demo/checkout/{purchase_id}/simulate")
def simulate_demo_payment(
    purchase_id: UUID,
    payload: DemoPaymentInput,
    request: Request,
    user: User = Depends(require_current_user),
) -> dict[str, Any]:
    if not _is_local_demo_request(request):
        raise HTTPException(status_code=404, detail="Simulated payments are local-demo only.")
    db = database()
    purchase = first_row(
        db.table("purchases")
        .select("id,customer_id,status,payment_method,garage_id,coupon_template_id,coupon_id,qr_token")
        .eq("id", str(purchase_id))
        .eq("customer_id", str(user.id))
        .execute()
    )
    if purchase is None:
        raise HTTPException(status_code=404, detail="Demo checkout not found.")
    offer = first_row(db.table("coupons").select("is_demo").eq("id", purchase["coupon_template_id"]).execute())
    garage = first_row(db.table("garages").select("is_demo").eq("id", purchase["garage_id"]).execute())
    if not offer or not garage or not offer.get("is_demo") or not garage.get("is_demo"):
        raise HTTPException(status_code=404, detail="Only demo coupon checkouts can use simulated payment.")
    if purchase["status"] != "pending_payment":
        return {"status": purchase["status"]}

    if payload.outcome == "failed":
        db.rpc("release_purchase_reservation", {"p_purchase_id": str(purchase_id)}).execute()
        return {"status": "payment_failed"}

    payment_id = f"demo_{uuid4().hex}"
    result = db.rpc(
        "finalize_purchase_payment",
        {"p_purchase_id": str(purchase_id), "p_payment_id": payment_id},
    ).execute()
    if result.data != "paid":
        raise HTTPException(status_code=409, detail="The simulated payment could not issue this coupon.")
    return {
        "status": "paid",
        "coupon_id": purchase["coupon_id"],
        "qr_token": purchase["qr_token"],
        "garage_name": (
            first_row(db.table("garages").select("name").eq("id", purchase["garage_id"]).execute()) or {}
        ).get("name"),
    }


def _refund_payment(purchase_id: str, payment_id: str) -> None:
    db = database()
    claim = db.rpc("claim_purchase_refund", {"p_purchase_id": purchase_id}).execute()
    if not claim.data:
        return
    try:
        _razorpay_request(
            "POST",
            f"/payments/{payment_id}/refund",
            {"receipt": f"garage-deals-{purchase_id}"},
        )
    except HTTPException:
        db.table("purchases").update({"status": "refund_required"}).eq("id", purchase_id).eq(
            "status", "refunding"
        ).execute()
        raise
    db.table("purchases").update({"status": "refunded"}).eq("id", purchase_id).eq(
        "status", "refunding"
    ).execute()


def _confirm_gateway_payment(purchase: dict[str, Any], payment_id: str) -> None:
    payment = _razorpay_request("GET", f"/payments/{payment_id}")
    expected_amount = int(Decimal(str(purchase["price_inr"])) * 100)
    if (
        payment.get("order_id") != purchase.get("razorpay_order_id")
        or payment.get("amount") != expected_amount
        or payment.get("currency") != "INR"
        or payment.get("status") != "captured"
    ):
        raise HTTPException(status_code=400, detail="Payment details could not be verified.")


def _finalize_payment(db: Client, purchase: dict[str, Any], payment_id: str) -> str:
    result = db.rpc(
        "finalize_purchase_payment",
        {"p_purchase_id": purchase["id"], "p_payment_id": payment_id},
    ).execute()
    payment_status = result.data
    if payment_status == "refund_required":
        _refund_payment(purchase["id"], payment_id)
        latest = first_row(db.table("purchases").select("status").eq("id", purchase["id"]).execute())
        return latest["status"] if latest else "refund_required"
    return payment_status


@app.post("/api/checkout/verify")
def verify_checkout(
    payload: VerifyPaymentInput,
    user: User = Depends(require_current_user),
) -> dict[str, str]:
    require_razorpay()
    db = database()
    purchase = first_row(
        db.table("purchases")
        .select("id,customer_id,status,price_inr,razorpay_order_id")
        .eq("id", str(payload.purchase_id))
        .eq("customer_id", str(user.id))
        .execute()
    )
    if purchase is None or purchase["razorpay_order_id"] != payload.razorpay_order_id:
        raise HTTPException(status_code=404, detail="Purchase order not found.")

    signed_data = f"{payload.razorpay_order_id}|{payload.razorpay_payment_id}".encode()
    expected = hmac.new(
        settings.razorpay_key_secret.encode(),
        signed_data,
        hashlib.sha256,
    ).hexdigest()
    if not hmac.compare_digest(expected, payload.razorpay_signature):
        raise HTTPException(status_code=400, detail="Payment signature is invalid.")

    _confirm_gateway_payment(purchase, payload.razorpay_payment_id)
    final_status = _finalize_payment(db, purchase, payload.razorpay_payment_id)
    if final_status != "paid":
        raise HTTPException(status_code=409, detail="Payment could not be completed. Any captured payment is being refunded.")
    return {"status": "paid", "message": "Your pass is ready in your account."}


def _confirm_qr_payment(purchase: dict[str, Any], payment_id: str, qr_code_id: str) -> None:
    payment = _razorpay_request("GET", f"/payments/{payment_id}")
    expected_amount = int(Decimal(str(purchase["price_inr"])) * 100)
    if (
        purchase.get("razorpay_qr_code_id") != qr_code_id
        or payment.get("amount") != expected_amount
        or payment.get("currency") != "INR"
        or payment.get("status") != "captured"
        or payment.get("method") != "upi"
    ):
        raise HTTPException(status_code=400, detail="UPI QR payment could not be verified.")


@app.get("/api/checkout/{purchase_id}/status")
def checkout_status(
    purchase_id: UUID,
    user: User = Depends(require_current_user),
) -> dict[str, str]:
    db = database()
    db.rpc("expire_stale_purchase_reservations", {}).execute()
    purchase = first_row(
        db.table("purchases")
        .select("id,status")
        .eq("id", str(purchase_id))
        .eq("customer_id", str(user.id))
        .execute()
    )
    if purchase is None:
        raise HTTPException(status_code=404, detail="Checkout session not found.")
    return {"status": purchase["status"]}


@app.post("/api/checkout/{purchase_id}/cancel")
def cancel_checkout(
    purchase_id: UUID,
    user: User = Depends(require_current_user),
) -> dict[str, str]:
    db = database()
    purchase = first_row(
        db.table("purchases")
        .select("id,status,razorpay_qr_code_id")
        .eq("id", str(purchase_id))
        .eq("customer_id", str(user.id))
        .execute()
    )
    if purchase is None:
        raise HTTPException(status_code=404, detail="Checkout session not found.")
    if purchase["status"] != "pending_payment":
        return {"status": purchase["status"]}
    if purchase.get("razorpay_qr_code_id"):
        _razorpay_request("POST", f"/payments/qr_codes/{purchase['razorpay_qr_code_id']}/close", {})
    db.rpc("release_purchase_reservation", {"p_purchase_id": str(purchase_id)}).execute()
    return {"status": "payment_failed"}


@app.post("/api/payments/razorpay/webhook")
async def razorpay_webhook(
    request: Request,
    x_razorpay_signature: str | None = Header(default=None),
) -> dict[str, str]:
    if not settings.razorpay_webhook_secret:
        raise HTTPException(status_code=503, detail="Payment webhook is not configured.")
    body = await request.body()
    if not x_razorpay_signature:
        raise HTTPException(status_code=400, detail="Missing webhook signature.")
    expected = hmac.new(
        settings.razorpay_webhook_secret.encode(),
        body,
        hashlib.sha256,
    ).hexdigest()
    if not hmac.compare_digest(expected, x_razorpay_signature):
        raise HTTPException(status_code=400, detail="Invalid webhook signature.")

    event = await request.json()
    return await asyncio.to_thread(process_razorpay_event, event)


def process_razorpay_event(event: dict[str, Any]) -> dict[str, str]:
    event_type = event.get("event")
    if event_type == "qr_code.credited":
        payment = event.get("payload", {}).get("payment", {}).get("entity", {})
        qr_code = event.get("payload", {}).get("qr_code", {}).get("entity", {})
        payment_id = payment.get("id")
        qr_code_id = qr_code.get("id")
        if not payment_id or not qr_code_id:
            raise HTTPException(status_code=400, detail="UPI QR event is missing its payment or QR identifier.")
        db = database()
        purchase = first_row(
            db.table("purchases")
            .select("id,status,price_inr,razorpay_qr_code_id")
            .eq("razorpay_qr_code_id", qr_code_id)
            .execute()
        )
        if purchase is None:
            logger.warning("Received a captured QR payment for an unknown code")
            return {"status": "unmatched"}
        _confirm_qr_payment(purchase, payment_id, qr_code_id)
        return {"status": _finalize_payment(db, purchase, payment_id)}

    if event_type == "payment.failed":
        payment = event.get("payload", {}).get("payment", {}).get("entity", {})
        order_id = payment.get("order_id")
        if order_id:
            db = database()
            purchase = first_row(
                db.table("purchases")
                .select("id,razorpay_order_id")
                .eq("razorpay_order_id", order_id)
                .execute()
            )
            if purchase:
                db.rpc("release_purchase_reservation", {"p_purchase_id": purchase["id"]}).execute()
                return {"status": "payment_failed"}
        return {"status": "unmatched"}

    if event_type not in ("payment.captured", "order.paid"):
        return {"status": "ignored"}
    payment = event.get("payload", {}).get("payment", {}).get("entity", {})
    order_id = payment.get("order_id")
    payment_id = payment.get("id")
    if not order_id or not payment_id:
        raise HTTPException(status_code=400, detail="Payment event is missing its order or payment identifier.")

    db = database()
    purchase = first_row(
        db.table("purchases")
        .select("id,status,price_inr,razorpay_order_id")
        .eq("razorpay_order_id", order_id)
        .execute()
    )
    if purchase is None:
        logger.warning("Received a captured payment for an unknown order")
        return {"status": "unmatched"}
    _confirm_gateway_payment(purchase, payment_id)
    result = _finalize_payment(db, purchase, payment_id)
    return {"status": result}


@app.post("/api/purchases/{purchase_id}/visits")
def start_visit(
    purchase_id: UUID,
    user: User = Depends(require_current_user),
) -> dict[str, str]:
    try:
        result = database().rpc(
            "create_visit_session",
            {"p_customer_id": str(user.id), "p_purchase_id": str(purchase_id)},
        ).execute()
    except APIError as exc:
        raise HTTPException(status_code=404, detail="A valid paid pass is required to start a visit.") from exc
    return {"visit_id": str(result.data)}


@app.post("/api/visits/{visit_id}/close")
def close_visit(
    visit_id: UUID,
    user: User = Depends(require_current_user),
) -> dict[str, str]:
    try:
        database().rpc(
            "close_visit_session",
            {"p_customer_id": str(user.id), "p_visit_id": str(visit_id)},
        ).execute()
    except APIError as exc:
        raise HTTPException(status_code=404, detail="Open visit not found.") from exc
    return {"status": "closed"}


@app.post("/api/visits/{visit_id}/activate")
def activate_benefit(
    visit_id: UUID,
    payload: VisitInput,
    user: User = Depends(require_current_user),
) -> dict[str, str]:
    token = make_token()
    try:
        result = database().rpc(
            "activate_benefit",
            {
                "p_customer_id": str(user.id),
                "p_visit_id": str(visit_id),
                "p_benefit_id": str(payload.entitlement_id),
                "p_token": token,
            },
        ).execute()
    except APIError as exc:
        reason = str(exc).casefold()
        if "visit_benefit_limit_reached" in reason:
            raise HTTPException(status_code=409, detail="A visit can include at most two benefits.") from exc
        if "benefit_uses_exhausted" in reason:
            raise HTTPException(status_code=409, detail="You have used all available coupons for this benefit.") from exc
        raise HTTPException(status_code=409, detail="This benefit cannot be activated for the current visit.") from exc
    return {"redemption_id": str(result.data), "token": token}


def _send_redemption_email(
    garage: dict[str, Any],
    customer_name: str,
    customer_phone: str,
    vehicle_registration: str,
    coupon_id: str,
    offer_title: str,
) -> tuple[str, str | None, str | None]:
    if settings.local_demo_enabled:
        return "not_configured", None, "Local demo: email notification was simulated, not sent."
    recipient = garage.get("contact_email")
    if not recipient:
        return "missing_recipient", None, "Garage notification email is not set."
    if not settings.email_notifications_ready:
        return "not_configured", None, "Email notifications are not configured."
    text = (
        f"{customer_name} has requested to redeem {offer_title}.\n"
        f"Customer phone: {customer_phone}\n"
        f"Pass ID: {coupon_id}\n"
        f"Vehicle registration: {vehicle_registration}\n"
        "The customer may arrive within the next 24 hours."
    )
    try:
        response = httpx.post(
            "https://api.resend.com/emails",
            headers={"Authorization": f"Bearer {settings.resend_api_key}"},
            json={
                "from": settings.garage_notification_from,
                "to": [recipient],
                "subject": "Garage Deals redemption request",
                "text": text,
            },
            timeout=12,
        )
    except httpx.RequestError as exc:
        logger.warning("Redemption email delivery failed: %s", exc)
        return "failed", None, "Email provider is temporarily unavailable."
    if not response.is_success:
        logger.error("Redemption email provider returned HTTP %s", response.status_code)
        return "failed", None, "Email provider rejected the notification."
    return "sent", response.json().get("id"), None


def _send_redemption_whatsapp(
    garage: dict[str, Any],
    customer_name: str,
    customer_phone: str,
    vehicle_registration: str,
    coupon_id: str,
    offer_title: str,
) -> tuple[str, str | None, str | None]:
    if settings.local_demo_enabled:
        return "not_configured", None, "Local demo: WhatsApp notification was simulated, not sent."
    recipient = garage.get("whatsapp_phone")
    if not recipient:
        return "missing_recipient", None, "Garage WhatsApp number is not set."
    if not settings.whatsapp_notifications_ready:
        return "not_configured", None, "WhatsApp notifications are not configured."
    to_address = recipient if recipient.startswith("whatsapp:") else f"whatsapp:{normalize_indian_phone(recipient)}"
    from_address = (
        settings.twilio_whatsapp_from
        if settings.twilio_whatsapp_from.startswith("whatsapp:")
        else f"whatsapp:{settings.twilio_whatsapp_from}"
    )
    variables = json.dumps(
        {
            "1": customer_name,
            "2": customer_phone,
            "3": vehicle_registration,
            "4": coupon_id,
            "5": offer_title,
            "6": "within the next 24 hours",
        }
    )
    try:
        response = httpx.post(
            f"https://api.twilio.com/2010-04-01/Accounts/{settings.twilio_account_sid}/Messages.json",
            auth=(settings.twilio_account_sid, settings.twilio_auth_token),
            data={
                "From": from_address,
                "To": to_address,
                "ContentSid": settings.twilio_whatsapp_content_sid,
                "ContentVariables": variables,
            },
            timeout=12,
        )
    except httpx.RequestError as exc:
        logger.warning("Redemption WhatsApp delivery failed: %s", exc)
        return "failed", None, "WhatsApp provider is temporarily unavailable."
    if not response.is_success:
        logger.error("Redemption WhatsApp provider returned HTTP %s", response.status_code)
        return "failed", None, "WhatsApp provider rejected the notification."
    return "sent", response.json().get("sid"), None


def _deliver_redemption_request(db: Client, request_row: dict[str, Any]) -> dict[str, Any]:
    purchase = first_row(
        db.table("purchases")
        .select(
            "id,vehicle_registration,coupon_id,coupon_title_snapshot,"
            "customers!purchases_customer_id_fkey(phone,full_name),"
            "garages(name,contact_email,whatsapp_phone)"
        )
        .eq("id", request_row["purchase_id"])
        .execute()
    )
    if purchase is None:
        raise HTTPException(status_code=404, detail="Pass details for this redemption request could not be found.")
    garage = purchase.get("garages") or {}
    customer = purchase.get("customers") or {}
    customer_name = customer.get("full_name") or "Garage Deals customer"
    event_data = request_row.get("event_data") or {}

    if event_data.get("email_status") == "sent":
        email_status = "sent"
        email_message_id = event_data.get("email_message_id")
        email_error = None
    else:
        email_status, email_message_id, email_error = _send_redemption_email(
            garage,
            customer_name,
            customer.get("phone") or "",
            purchase["vehicle_registration"],
            purchase["coupon_id"],
            purchase["coupon_title_snapshot"],
        )
    if event_data.get("whatsapp_status") == "sent":
        whatsapp_status = "sent"
        whatsapp_message_id = event_data.get("whatsapp_message_id")
        whatsapp_error = None
    else:
        whatsapp_status, whatsapp_message_id, whatsapp_error = _send_redemption_whatsapp(
            garage,
            customer_name,
            customer.get("phone") or "",
            purchase["vehicle_registration"],
            purchase["coupon_id"],
            purchase["coupon_title_snapshot"],
        )
    updated_event_data = {
        **event_data,
        "email_status": email_status,
        "email_message_id": email_message_id,
        "email_error": email_error,
        "whatsapp_status": whatsapp_status,
        "whatsapp_message_id": whatsapp_message_id,
        "whatsapp_error": whatsapp_error,
    }
    updated = first_row(
        db.table("purchase_activity")
        .update(
            {
                "event_data": updated_event_data,
            }
        )
        .eq("id", request_row["id"])
        .select("id,created_at,event_data")
        .execute()
    )
    if updated is None:
        raise HTTPException(status_code=500, detail="Redemption request was created, but notification status could not be saved.")
    return {
        "id": updated["id"],
        "requested_at": updated["created_at"],
        **(updated.get("event_data") or {}),
    }


@app.post("/api/purchases/{purchase_id}/redeem")
def request_pass_redemption(
    purchase_id: UUID,
    user: User = Depends(require_current_user),
) -> dict[str, Any]:
    db = database()
    try:
        result = db.rpc(
            "request_redemption",
            {"p_customer_id": str(user.id), "p_purchase_id": str(purchase_id)},
        ).execute()
    except APIError as exc:
        reason = str(exc).casefold()
        if "redemption_request_already_active" in reason:
            raise HTTPException(status_code=409, detail="A redemption request for this pass is already active. Try again after 24 hours.") from exc
        if "no_redeemable_benefits_remaining" in reason:
            raise HTTPException(status_code=409, detail="This pass has no redeemable benefits remaining.") from exc
        raise HTTPException(status_code=409, detail="Only an active pass can be redeemed.") from exc

    request_id = str(result.data)
    request_row = first_row(
        db.table("purchase_activity")
        .select("id,purchase_id,created_at,event_data")
        .eq("id", request_id)
        .eq("customer_id", str(user.id))
        .eq("event_type", "redemption_request")
        .execute()
    )
    if request_row is None:
        raise HTTPException(status_code=500, detail="Redemption request was created but could not be loaded.")
    return _deliver_redemption_request(db, request_row)


@app.post("/api/redemption-requests/{request_id}/retry")
def retry_redemption_notifications(
    request_id: UUID,
    user: User = Depends(require_current_user),
) -> dict[str, Any]:
    db = database()
    request_row = first_row(
        db.table("purchase_activity")
        .select("id,purchase_id,created_at,event_data")
        .eq("id", str(request_id))
        .eq("customer_id", str(user.id))
        .eq("event_type", "redemption_request")
        .execute()
    )
    if request_row is None:
        raise HTTPException(status_code=404, detail="Redemption request not found.")
    event_data = request_row.get("event_data") or {}
    if event_data.get("email_status") == "sent" and event_data.get("whatsapp_status") == "sent":
        raise HTTPException(status_code=409, detail="Both garage notifications were already delivered.")
    return _deliver_redemption_request(db, request_row)


def _staff_can_access_garage(db: Client, user: User, garage_id: str) -> bool:
    if user.role == "admin":
        return True
    return user.role == "garage_staff" and str(user.garage_id) == garage_id


@app.post("/api/garage/scan")
def scan_coupon(
    payload: ScanInput,
    user: User = Depends(require_staff),
) -> dict[str, Any]:
    db = database()
    redemption = first_row(
        db.table("purchase_activity")
        .select("id,purchase_id,benefit_id,status,token,visit_id")
        .eq("token", payload.token)
        .eq("event_type", "benefit_redemption")
        .execute()
    )
    if redemption:
        purchase = first_row(
            db.table("purchases")
            .select("id,customer_id,garage_id,vehicle_registration,coupon_id,status,valid_until,benefits_snapshot,customers!purchases_customer_id_fkey(phone,full_name)")
            .eq("id", redemption["purchase_id"])
            .execute()
        )
        if purchase is None or not _staff_can_access_garage(db, user, purchase["garage_id"]):
            raise HTTPException(status_code=404, detail="Coupon not found for an assigned garage.")
        if purchase["status"] != "paid" or not purchase["valid_until"] or datetime.fromisoformat(
            purchase["valid_until"].replace("Z", "+00:00")
        ) <= datetime.now(timezone.utc):
            raise HTTPException(status_code=409, detail="This pass has expired or is no longer active.")
        if redemption["status"] != "active":
            raise HTTPException(status_code=409, detail="This benefit has already been used or cancelled.")
        benefit = next(
            (
                item for item in purchase.get("benefits_snapshot") or []
                if item.get("id") == redemption["benefit_id"]
            ),
            None,
        )
        event_data = {**(redemption.get("event_data") or {}), "redeemed_at": datetime.now(timezone.utc).isoformat()}
        updated = rows(
            db.table("purchase_activity")
            .update({
                "status": "redeemed",
                "redeemed_by_customer_id": (
                    None if user.id == DEMO_ADMIN_CUSTOMER_ID else str(user.id)
                ),
                "event_data": event_data,
            })
            .eq("id", redemption["id"])
            .eq("status", "active")
            .select("id")
            .execute()
        )
        if not updated:
            raise HTTPException(status_code=409, detail="This benefit has already been used.")
        return {
            "kind": "benefit",
            "status": "redeemed",
            "coupon_id": purchase["coupon_id"],
            "vehicle_registration": purchase["vehicle_registration"],
            "benefit": (benefit or {}).get("title_snapshot", "Benefit"),
            "customer_phone": (purchase.get("customers") or {}).get("phone"),
            "customer_name": (purchase.get("customers") or {}).get("full_name"),
        }

    purchase = first_row(
        db.table("purchases")
        .select("id,customer_id,garage_id,vehicle_registration,coupon_id,status,valid_until,coupon_title_snapshot,customers!purchases_customer_id_fkey(phone,full_name)")
        .eq("qr_token", payload.token)
        .execute()
    )
    if (
        purchase is None
        or purchase["status"] != "paid"
        or not purchase["valid_until"]
        or datetime.fromisoformat(purchase["valid_until"].replace("Z", "+00:00")) <= datetime.now(timezone.utc)
        or not _staff_can_access_garage(db, user, purchase["garage_id"])
    ):
        raise HTTPException(status_code=404, detail="Active pass not found for an assigned garage.")
    return {
        "kind": "pass",
        "status": "valid",
        "coupon_id": purchase["coupon_id"],
        "vehicle_registration": purchase["vehicle_registration"],
        "offer_title": purchase.get("coupon_title_snapshot"),
        "valid_until": purchase["valid_until"],
        "customer_phone": (purchase.get("customers") or {}).get("phone"),
        "customer_name": (purchase.get("customers") or {}).get("full_name"),
    }


@app.get("/api/admin/garages")
def admin_garages(
    _: User = Depends(require_admin),
) -> list[dict[str, Any]]:
    return rows(database().table("garages").select("*").order("created_at", desc=True).limit(500).execute())


@app.post("/api/admin/garages", status_code=201)
def create_garage(payload: GarageInput, _: User = Depends(require_admin)) -> dict[str, Any]:
    data = payload.model_dump()
    data["slug"] = f"{slugify(payload.name)}-{uuid4().hex[:6]}"
    data["is_active"] = False
    data["is_demo"] = settings.local_demo_enabled
    result = database().table("garages").insert(data).execute()
    created = first_row(result)
    if created is None:
        raise HTTPException(status_code=500, detail="Garage could not be created.")
    return created


@app.patch("/api/admin/garages/{garage_id}")
def update_garage(
    garage_id: UUID,
    payload: GaragePatch,
    _: User = Depends(require_admin),
) -> dict[str, Any]:
    changes = payload.model_dump(exclude_unset=True)
    if not changes:
        raise HTTPException(status_code=422, detail="Provide at least one field to update.")
    if changes.get("is_active") is True:
        current = first_row(database().table("garages").select("*").eq("id", str(garage_id)).execute())
        if current is None:
            raise HTTPException(status_code=404, detail="Garage not found.")
        candidate = {**current, **changes}
        if not candidate.get("address") or not candidate.get("locality"):
            raise HTTPException(
                status_code=409,
                detail="Add the garage address and locality before activating this garage.",
            )
    result = database().table("garages").update(changes).eq("id", str(garage_id)).select("*").execute()
    updated = first_row(result)
    if updated is None:
        raise HTTPException(status_code=404, detail="Garage not found.")
    return updated


@app.get("/api/admin/offers")
def admin_offers(_: User = Depends(require_admin)) -> list[dict[str, Any]]:
    coupons = rows(
        database()
        .table("coupons")
        .select("*,coupon_garages(garage_id)")
        .order("created_at", desc=True)
        .limit(500)
        .execute()
    )
    return [_admin_coupon_response(coupon) for coupon in coupons]


def _admin_coupon_response(coupon: dict[str, Any]) -> dict[str, Any]:
    mappings = coupon.get("coupon_garages") or []
    return {
        **coupon,
        "garage_id": mappings[0]["garage_id"] if mappings else None,
        "offer_benefits": coupon.get("benefits") or [],
        "offer_garages": mappings,
    }


@app.post("/api/admin/offers", status_code=201)
def create_offer(payload: OfferInput, request: Request, _: User = Depends(require_admin)) -> dict[str, Any]:
    db = database()
    data = payload.model_dump()
    garage_ids = list(dict.fromkeys(str(garage_id) for garage_id in payload.garage_ids))
    selected_garages = rows(
        db.table("garages").select("id").in_("id", garage_ids).execute()
    )
    if len(selected_garages) != len(garage_ids):
        raise HTTPException(status_code=422, detail="One or more selected garages do not exist.")
    data.pop("garage_ids", None)
    data["slug"] = f"{slugify(payload.title)}-{uuid4().hex[:6]}"
    data["price_inr"] = str(payload.price_inr) if payload.price_inr is not None else None
    data["status"] = "draft" if payload.status == "published" else payload.status
    data["is_demo"] = _is_local_demo_request(request)
    data["benefits"] = []
    if data["is_featured"]:
        db.table("coupons").update({"is_featured": False}).execute()
    result = db.table("coupons").insert(data).execute()
    created = first_row(result)
    if created is None:
        raise HTTPException(status_code=500, detail="Coupon could not be created.")
    mappings = [
        {"coupon_id": created["id"], "garage_id": garage_id}
        for garage_id in garage_ids
    ]
    db.table("coupon_garages").insert(mappings).execute()
    return _admin_coupon_response({
        **created,
        "coupon_garages": [{"garage_id": garage_id} for garage_id in garage_ids],
    })


@app.patch("/api/admin/offers/{offer_id}")
def update_offer(
    offer_id: UUID,
    payload: OfferPatch,
    request: Request,
    _: User = Depends(require_admin),
) -> dict[str, Any]:
    db = database()
    changes = payload.model_dump(exclude_unset=True)
    if not changes:
        raise HTTPException(status_code=422, detail="Provide at least one field to update.")
    current = first_row(db.table("coupons").select("*").eq("id", str(offer_id)).execute())
    if current is None:
        raise HTTPException(status_code=404, detail="Coupon not found.")
    garage_ids = changes.pop("garage_ids", None)
    if garage_ids is not None:
        garage_ids = list(dict.fromkeys(str(garage_id) for garage_id in garage_ids))
        if not garage_ids:
            raise HTTPException(status_code=422, detail="Select at least one garage for this coupon.")
    if _is_local_demo_request(request):
        changes["is_demo"] = True
    if changes.get("price_inr") is not None:
        changes["price_inr"] = str(changes["price_inr"])
    candidate = {**current, **changes}
    if candidate.get("status") == "published":
        publication_garages = garage_ids
        if publication_garages is None:
            mappings = rows(
                db.table("coupon_garages")
                .select("garage_id")
                .eq("coupon_id", str(offer_id))
                .execute()
            )
            publication_garages = [mapping["garage_id"] for mapping in mappings]
        garages = rows(
            db.table("garages")
            .select("id,is_active,address,locality")
            .in_("id", publication_garages)
            .execute()
        ) if publication_garages else []
        if candidate.get("price_inr") is None or not garages or any(
            not live_offer_ready(candidate, garage) or not garage.get("locality")
            for garage in garages
        ) or len(garages) != len(publication_garages):
            raise HTTPException(
                status_code=409,
                detail="Publishing requires a confirmed price and every selected garage to be active with an address and locality.",
            )
        benefits = current.get("benefits") or []
        if not benefits:
            raise HTTPException(status_code=409, detail="Add at least one benefit before publishing this coupon.")
        if any(not benefit["quantity_confirmed"] for benefit in benefits):
            raise HTTPException(status_code=409, detail="Confirm every benefit quantity with the garage before publishing this pass.")
    if changes.get("is_featured") is True:
        db.table("coupons").update({"is_featured": False}).neq("id", str(offer_id)).execute()
    result = db.table("coupons").update(changes).eq("id", str(offer_id)).select("*").execute()
    updated = first_row(result)
    if updated is None:
        raise HTTPException(status_code=404, detail="Coupon not found.")
    if garage_ids is not None:
        selected_garages = rows(
            db.table("garages").select("id").in_("id", garage_ids).execute()
        )
        if len(selected_garages) != len(garage_ids):
            raise HTTPException(status_code=422, detail="One or more selected garages do not exist.")
        db.table("coupon_garages").delete().eq("coupon_id", str(offer_id)).execute()
        db.table("coupon_garages").insert(
            [{"coupon_id": str(offer_id), "garage_id": garage_id} for garage_id in garage_ids]
        ).execute()
    mappings = rows(
        db.table("coupon_garages")
        .select("garage_id")
        .eq("coupon_id", str(offer_id))
        .execute()
    )
    return _admin_coupon_response({**updated, "coupon_garages": mappings})


@app.post("/api/admin/offers/{offer_id}/benefits", status_code=201)
def create_benefit(
    offer_id: UUID,
    payload: BenefitInput,
    _: User = Depends(require_admin),
) -> dict[str, Any]:
    db = database()
    coupon = first_row(db.table("coupons").select("benefits").eq("id", str(offer_id)).execute())
    if coupon is None:
        raise HTTPException(status_code=404, detail="Coupon not found.")
    benefits = coupon.get("benefits") or []
    created = {"id": str(uuid4()), **payload.model_dump()}
    if "display_order" not in payload.model_fields_set:
        created["display_order"] = len(benefits)
    updated = rows(
        db.table("coupons")
        .update({"benefits": [*benefits, created]})
        .eq("id", str(offer_id))
        .select("id")
        .execute()
    )
    if not updated:
        raise HTTPException(status_code=500, detail="Coupon benefit could not be saved.")
    return created


@app.patch("/api/admin/benefits/{benefit_id}")
def update_benefit(
    benefit_id: UUID,
    payload: BenefitPatch,
    _: User = Depends(require_admin),
) -> dict[str, Any]:
    changes = payload.model_dump(exclude_unset=True)
    if not changes:
        raise HTTPException(status_code=422, detail="Provide at least one field to update.")
    db = database()
    matches = rows(
        db.table("coupons")
        .select("id,benefits")
        .filter("benefits", "cs", json.dumps([{"id": str(benefit_id)}]))
        .limit(1)
        .execute()
    )
    if not matches:
        raise HTTPException(status_code=404, detail="Benefit not found.")
    coupon = matches[0]
    benefits = coupon.get("benefits") or []
    updated_benefits = [
        {**benefit, **changes} if benefit.get("id") == str(benefit_id) else benefit
        for benefit in benefits
    ]
    result = rows(
        db.table("coupons")
        .update({"benefits": updated_benefits})
        .eq("id", coupon["id"])
        .select("id")
        .execute()
    )
    if not result:
        raise HTTPException(status_code=500, detail="Coupon benefit could not be updated.")
    return next(benefit for benefit in updated_benefits if benefit.get("id") == str(benefit_id))


@app.get("/api/admin/purchases")
def admin_purchases(_: User = Depends(require_admin)) -> list[dict[str, Any]]:
    purchases = rows(
        database()
        .table("purchases")
        .select("id,coupon_id,vehicle_registration,status,price_inr,paid_at,valid_until,garage_name_snapshot,coupon_title_snapshot,customers!purchases_customer_id_fkey(phone)")
        .order("created_at", desc=True)
        .limit(500)
        .execute()
    )
    return [
        {
            **purchase,
            "customer_phone": (purchase.get("customers") or {}).get("phone"),
            "garage_name": purchase.get("garage_name_snapshot"),
            "offer_title": purchase.get("coupon_title_snapshot"),
            "price_inr": float(purchase["price_inr"]),
        }
        for purchase in purchases
    ]


@app.post("/api/admin/staff", status_code=201)
def assign_staff(
    payload: StaffAssignmentInput,
    _: User = Depends(require_admin),
) -> dict[str, str]:
    db = database()
    customer = first_row(
        db.table("customers")
        .select("customer_id,role")
        .eq("phone", payload.phone)
        .execute()
    )
    if customer is None:
        raise HTTPException(status_code=404, detail="Create the staff member's account before assigning this phone.")
    if customer["role"] == "admin":
        raise HTTPException(status_code=409, detail="An administrator cannot be downgraded to garage staff.")
    garage = first_row(db.table("garages").select("id").eq("id", str(payload.garage_id)).execute())
    if garage is None:
        raise HTTPException(status_code=404, detail="Garage not found.")
    db.table("customers").update(
        {"role": "garage_staff", "garage_id": str(payload.garage_id)}
    ).eq("customer_id", customer["customer_id"]).execute()
    return {"status": "assigned"}
