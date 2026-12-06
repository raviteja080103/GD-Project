import unittest
from uuid import UUID

from backend.app.main import _admin_coupon_response, _customer_user, _purchase_response


class MinimalSchemaContractTests(unittest.TestCase):
    def test_customer_rows_map_customer_id_and_garage_assignment(self) -> None:
        garage_id = UUID("60cfac07-443f-4f90-b2e1-1b1eb93dc210")
        customer = _customer_user(
            {
                "customer_id": "60cfac07-443f-4f90-b2e1-1b1eb93dc211",
                "email": None,
                "phone": "+919876543210",
                "full_name": "Garage Staff",
                "role": "garage_staff",
                "garage_id": str(garage_id),
            }
        )

        self.assertEqual(customer.id, UUID("60cfac07-443f-4f90-b2e1-1b1eb93dc211"))
        self.assertEqual(customer.garage_id, garage_id)
        self.assertEqual(customer.role, "garage_staff")

    def test_purchase_response_reads_snapshot_and_activity_rows(self) -> None:
        purchase = {
            "id": "purchase-id",
            "coupon_id": "coupon-code",
            "qr_token": "private-token",
            "status": "paid",
            "vehicle_registration": "TS09AB1234",
            "price_inr": "899.00",
            "paid_at": "2026-12-01T10:00:00+00:00",
            "valid_until": "2027-12-01T10:00:00+00:00",
            "coupon_title_snapshot": "City Care",
            "terms_snapshot": ["One vehicle"],
            "benefits_snapshot": [
                {
                    "id": "benefit-id",
                    "title_snapshot": "Car wash",
                    "quantity_total": 2,
                    "is_redeemable": True,
                }
            ],
            "current_visit_id": "visit-id",
            "purchase_activity": [
                {
                    "id": "redemption-id",
                    "event_type": "benefit_redemption",
                    "benefit_id": "benefit-id",
                    "visit_id": "visit-id",
                    "token": "benefit-token",
                    "status": "active",
                    "created_at": "2026-12-01T10:30:00+00:00",
                },
                {
                    "id": "request-id",
                    "event_type": "redemption_request",
                    "created_at": "2026-12-01T11:00:00+00:00",
                    "event_data": {"email_status": "sent", "whatsapp_status": "pending"},
                },
            ],
            "coupons": {"title": "Current title", "terms_and_conditions": []},
            "garages": {"name": "Demo Garage", "address": "Hyderabad", "phone": "0400000000"},
        }

        response = _purchase_response(purchase)

        self.assertEqual(response["offer_title"], "City Care")
        self.assertEqual(response["entitlements"][0]["quantity_used"], 1)
        self.assertEqual(response["open_visit_id"], "visit-id")
        self.assertEqual(response["redemptions"][0]["entitlement_id"], "benefit-id")
        self.assertEqual(response["latest_redemption_request"]["whatsapp_status"], "pending")

    def test_admin_coupon_response_adapts_inline_benefits_and_garage_mappings(self) -> None:
        response = _admin_coupon_response(
            {
                "id": "coupon-id",
                "benefits": [{"id": "benefit-id", "title": "Car wash"}],
                "coupon_garages": [{"garage_id": "garage-id"}],
            }
        )

        self.assertEqual(response["garage_id"], "garage-id")
        self.assertEqual(response["offer_benefits"][0]["title"], "Car wash")
        self.assertEqual(response["offer_garages"][0]["garage_id"], "garage-id")

