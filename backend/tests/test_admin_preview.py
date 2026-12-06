import unittest
from unittest.mock import patch

from fastapi import HTTPException
from fastapi.security import HTTPAuthorizationCredentials
from starlette.requests import Request

from backend.app.config import get_settings
from backend.app.main import (
    DemoAdminLoginInput,
    DemoOtpInput,
    User,
    _demo_sessions,
    _new_demo_session,
    login_demo_admin,
    require_current_user,
    verify_demo_otp,
)


def make_request(host: str, remote: str, path: str) -> Request:
    return Request(
        {
            "type": "http",
            "http_version": "1.1",
            "method": "GET",
            "scheme": "http",
            "path": path,
            "raw_path": path.encode(),
            "query_string": b"",
            "headers": [(b"host", host.encode())],
            "client": (remote, 12345),
            "server": (host, 8000),
        }
    )


class LocalAdminPreviewTests(unittest.TestCase):
    def setUp(self) -> None:
        self.settings = get_settings()
        self.original_env = self.settings.app_env
        self.original_enabled = self.settings.garage_deals_admin_preview
        self.original_demo_mode = self.settings.app_demo_mode
        self.original_demo_username = self.settings.demo_admin_username
        self.original_demo_password = self.settings.demo_admin_password
        self.original_demo_otp = self.settings.demo_otp_code
        self.settings.app_env = "development"
        self.settings.garage_deals_admin_preview = True
        self.settings.app_demo_mode = True
        self.settings.demo_admin_username = "test-admin"
        self.settings.demo_admin_password = "test-password-123"
        self.settings.demo_otp_code = "246810"

    def tearDown(self) -> None:
        self.settings.app_env = self.original_env
        self.settings.garage_deals_admin_preview = self.original_enabled
        self.settings.app_demo_mode = self.original_demo_mode
        self.settings.demo_admin_username = self.original_demo_username
        self.settings.demo_admin_password = self.original_demo_password
        self.settings.demo_otp_code = self.original_demo_otp
        _demo_sessions.clear()

    def test_valid_local_admin_demo_session_can_access_api(self) -> None:
        token = _new_demo_session(User(
            id="00000000-0000-4000-8000-000000000001",
            full_name="Demo Admin",
            role="admin",
        ))["access_token"]
        credentials = HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)
        user = require_current_user(make_request("localhost:8000", "127.0.0.1", "/api/admin/garages"), credentials)
        self.assertEqual(user.role, "admin")

    def test_preview_does_not_skip_admin_login(self) -> None:
        with self.assertRaises(HTTPException) as raised:
            require_current_user(make_request("localhost:8000", "127.0.0.1", "/api/admin/garages"), None)
        self.assertEqual(raised.exception.status_code, 401)

    def test_does_not_bypass_auth_for_non_admin_routes(self) -> None:
        with self.assertRaises(HTTPException) as raised:
            require_current_user(make_request("localhost:8000", "127.0.0.1", "/api/me"), None)
        self.assertEqual(raised.exception.status_code, 401)

    def test_does_not_allow_remote_clients(self) -> None:
        with self.assertRaises(HTTPException) as raised:
            require_current_user(make_request("localhost:8000", "192.168.1.25", "/api/admin/garages"), None)
        self.assertEqual(raised.exception.status_code, 401)

    def test_does_not_allow_preview_in_production(self) -> None:
        self.settings.app_env = "production"
        with self.assertRaises(HTTPException) as raised:
            require_current_user(make_request("localhost:8000", "127.0.0.1", "/api/admin/garages"), None)
        self.assertEqual(raised.exception.status_code, 401)

    def test_demo_admin_login_returns_local_admin_session(self) -> None:
        result = login_demo_admin(
            DemoAdminLoginInput(username="test-admin", password="test-password-123"),
            make_request("localhost:8000", "127.0.0.1", "/api/demo/admin/login"),
        )
        self.assertEqual(result["profile"]["role"], "admin")
        self.assertTrue(result["access_token"])

    def test_wrong_demo_otp_is_rejected_without_sending_sms(self) -> None:
        with self.assertRaises(HTTPException) as raised:
            verify_demo_otp(
                DemoOtpInput(phone="9876543210", otp="000000"),
                make_request("localhost:8000", "127.0.0.1", "/api/demo/auth/otp"),
            )
        self.assertEqual(raised.exception.status_code, 401)

    @patch("backend.app.main._get_or_create_demo_profile")
    def test_correct_demo_otp_creates_a_local_customer_session(self, get_profile) -> None:
        get_profile.return_value = User(
            id="00000000-0000-4000-8000-000000000002",
            phone="+919876543210",
            full_name="Demo Customer",
            role="customer",
        )
        result = verify_demo_otp(
            DemoOtpInput(phone="9876543210", otp="246810"),
            make_request("localhost:8000", "127.0.0.1", "/api/demo/auth/otp"),
        )
        self.assertEqual(result["profile"]["role"], "customer")
        self.assertTrue(result["access_token"])
        get_profile.assert_called_once_with("+919876543210")
