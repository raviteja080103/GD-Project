import base64
import json
from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    supabase_url: str = ""
    supabase_anon_key: str = ""
    supabase_service_role_key: str = ""
    razorpay_key_id: str = ""
    razorpay_key_secret: str = ""
    razorpay_webhook_secret: str = ""
    resend_api_key: str = ""
    garage_notification_from: str = ""
    twilio_account_sid: str = ""
    twilio_auth_token: str = ""
    twilio_whatsapp_from: str = ""
    twilio_whatsapp_content_sid: str = ""
    app_env: str = "production"
    garage_deals_admin_preview: bool = False
    app_demo_mode: bool = False
    demo_otp_code: str = "123456"
    demo_admin_username: str = ""
    demo_admin_password: str = ""
    demo_admin_phone: str = ""
    google_maps_api_key: str = ""
    app_frontend_url: str = "http://localhost:5173"
    cors_origins: str = "http://localhost:5173"

    model_config = SettingsConfigDict(
        env_file=PROJECT_ROOT / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def supabase_ready(self) -> bool:
        return bool(
            self.supabase_url
            and self.supabase_anon_key
            and self.service_role_key_ready
        )

    @property
    def service_role_key_ready(self) -> bool:
        key = self.supabase_service_role_key.strip()
        if key.startswith("sb_secret_"):
            return True
        if not key.startswith("eyJ"):
            return False
        try:
            payload = key.split(".")[1].replace("-", "+").replace("_", "/")
            payload += "=" * (-len(payload) % 4)
            claims = json.loads(base64.b64decode(payload))
        except (IndexError, ValueError, json.JSONDecodeError):
            return False
        return claims.get("role") == "service_role"

    @property
    def razorpay_ready(self) -> bool:
        return bool(self.razorpay_key_id and self.razorpay_key_secret and self.razorpay_webhook_secret)

    @property
    def email_notifications_ready(self) -> bool:
        return bool(self.resend_api_key and self.garage_notification_from)

    @property
    def whatsapp_notifications_ready(self) -> bool:
        return bool(
            self.twilio_account_sid
            and self.twilio_auth_token
            and self.twilio_whatsapp_from
            and self.twilio_whatsapp_content_sid
        )

    @property
    def local_admin_preview_enabled(self) -> bool:
        return self.app_env.strip().lower() == "development" and self.garage_deals_admin_preview

    @property
    def local_demo_enabled(self) -> bool:
        return self.app_env.strip().lower() == "development" and self.app_demo_mode


@lru_cache
def get_settings() -> Settings:
    return Settings()
