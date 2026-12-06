import re
import unittest

from fastapi import HTTPException

from backend.app.security import make_coupon_id, normalize_indian_phone, normalize_registration


class VehicleRegistrationTests(unittest.TestCase):
    def test_normalizes_spaces_and_hyphens(self) -> None:
        self.assertEqual(normalize_registration("ts 09-ab 1234"), "TS09AB1234")

    def test_rejects_short_or_invalid_registration(self) -> None:
        for value in ("A- B", "TS09/AB1234", "X" * 21):
            with self.subTest(value=value), self.assertRaises(HTTPException):
                normalize_registration(value)

    def test_coupon_id_includes_registration_and_random_suffix(self) -> None:
        coupon_id = make_coupon_id("TS09AB1234")
        self.assertRegex(coupon_id, re.compile(r"^GD-TS09AB1234-[A-Z0-9]{6}$"))


class IndianPhoneTests(unittest.TestCase):
    def test_normalizes_ten_digit_number_to_india_e164(self) -> None:
        self.assertEqual(normalize_indian_phone("9876543210"), "+919876543210")
        self.assertEqual(normalize_indian_phone("+919876543210"), "+919876543210")

    def test_rejects_non_mobile_or_incomplete_number(self) -> None:
        for value in ("1234567890", "987654321", "+12025550123"):
            with self.subTest(value=value), self.assertRaises(HTTPException):
                normalize_indian_phone(value)
