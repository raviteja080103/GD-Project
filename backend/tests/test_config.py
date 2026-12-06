import unittest

from backend.app.config import Settings


class SupabaseKeyReadinessTests(unittest.TestCase):
    def test_requires_a_server_secret_key_not_a_publishable_key(self) -> None:
        publishable = "sb_publishable_public"
        settings = Settings(
            supabase_url="https://project.supabase.co",
            supabase_anon_key=publishable,
            supabase_service_role_key=publishable,
        )
        self.assertFalse(settings.supabase_ready)

    def test_accepts_a_secret_api_key_for_server_access(self) -> None:
        settings = Settings(
            supabase_url="https://project.supabase.co",
            supabase_anon_key="sb_publishable_public",
            supabase_service_role_key="sb_secret_server",
        )
        self.assertTrue(settings.supabase_ready)

    def test_accepts_legacy_service_role_jwt(self) -> None:
        settings = Settings(
            supabase_url="https://project.supabase.co",
            supabase_anon_key="sb_publishable_public",
            supabase_service_role_key="eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.signature",
        )
        self.assertTrue(settings.supabase_ready)
