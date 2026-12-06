export type UserRole = "customer" | "admin" | "garage_staff";

export interface Profile {
  id: string;
  email: string | null;
  phone: string | null;
  full_name: string | null;
  role: UserRole;
}

export interface Benefit {
  id: string;
  title: string;
  description: string | null;
  max_uses_per_pass: number;
  display_order: number;
  is_redeemable: boolean;
}

export interface Offer {
  id: string;
  garage_id: string;
  title: string;
  description: string;
  price_inr: number;
  currency: "INR";
  validity_days: number;
  updated_at: string;
  is_featured: boolean;
  is_demo: boolean;
  garage_count: number;
  terms_and_conditions: string[];
  benefits: Benefit[];
}

export interface Garage {
  id: string;
  name: string;
  description: string | null;
  address: string | null;
  locality: string | null;
  city: string;
  postal_code: string | null;
  latitude: number | null;
  longitude: number | null;
  phone: string | null;
  is_demo: boolean;
  distance_km: number | null;
  offers: Offer[];
}

export interface CatalogResponse {
  coupons: Offer[];
  nearby: Garage[];
  other_garages: Garage[];
  radius_km: number;
}

export interface Entitlement {
  id: string;
  title_snapshot: string;
  quantity_total: number;
  quantity_used: number;
  is_redeemable: boolean;
}

export interface Redemption {
  id: string;
  token: string;
  entitlement_id: string;
  visit_id: string;
  status: "active" | "redeemed" | "cancelled";
  activated_at: string;
}

export interface RedemptionRequest {
  id: string;
  requested_at: string;
  email_status: "pending" | "sent" | "failed" | "not_configured" | "missing_recipient";
  whatsapp_status: "pending" | "sent" | "failed" | "not_configured" | "missing_recipient";
}

export interface Purchase {
  id: string;
  coupon_id: string;
  qr_token: string | null;
  vehicle_registration: string;
  status: "pending_payment" | "paid" | "refunded" | "payment_failed" | "expired" | "refund_required";
  price_inr: number;
  purchased_at: string | null;
  valid_until: string | null;
  garage_name: string;
  garage_address: string | null;
  garage_phone: string | null;
  offer_title: string;
  terms_and_conditions: string[];
  entitlements: Entitlement[];
  open_visit_id: string | null;
  redemptions: Redemption[];
  latest_redemption_request: RedemptionRequest | null;
}
