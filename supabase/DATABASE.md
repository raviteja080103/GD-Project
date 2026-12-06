# Garage Deals database

Garage Deals now uses **six application tables** in the Supabase `public` schema. Supabase's managed `auth.users` table remains separate and is not included in this count.

## Tables

| Table | Purpose |
| --- | --- |
| `customers` | One app record per Supabase Auth account. `customer_id` is the same UUID as `auth.users.id`. The role is `customer`, `admin`, or `garage_staff`; staff have one assigned `garage_id`. |
| `garages` | Garage contact, address, location, activation, and demo details. |
| `coupons` | Reusable coupon definitions: price, terms, validity, publication and featured state. Benefits are stored as a JSON array here to avoid a separate benefits table. |
| `coupon_garages` | The many-to-many link between reusable coupons and garages that accept them. |
| `purchases` | Checkout, payment, vehicle, QR, and issued-coupon record. It snapshots coupon terms and benefits so later edits do not change a customer's purchase. It also stores the selected garage, monthly quota month, and current visit ID. |
| `purchase_activity` | Redemption requests and their email/WhatsApp results, visit events, and benefit activations/redemptions. `event_type` identifies the activity; `event_data` holds event-specific notification details. |

## Data lineage

```text
auth.users.id
  └─ customers.customer_id
       ├─ customers.garage_id ──> garages.id (garage staff assignment)
       └─ purchases.customer_id
            ├─ purchases.coupon_template_id ──> coupons.id
            ├─ purchases.garage_id ──> garages.id
            └─ purchase_activity.purchase_id
                 ├─ purchase_activity.customer_id
                 └─ purchase_activity.garage_id

coupons.id ──> coupon_garages.coupon_id <── garages.id
```

In short: a customer selects a coupon, chooses one of its participating garages, and purchases a vehicle-linked snapshot. Later redemption, visit, and notification activity belongs to that purchase.

## Simplifications and safeguards

- Customer-owned rows use `customer_id`; the database no longer has application columns named `user_id`.
- Coupon benefits and purchased benefit entitlements are JSON snapshots, not separate tables. Activity rows retain each redemption token and status.
- Monthly garage limits are checked inside the purchase-reservation function under a per-garage lock. There is no separate monthly-sales table.
- Row-level security restricts customer records and purchases; service-role database operations remain server-side.
- Garage staff are assigned to one garage through `customers.garage_id`. Supporting multi-garage staff later would require a dedicated membership table.

## Reset impact

The replacement migration drops and recreates the Garage Deals application tables and deletes their existing data, including garages, coupons, purchases, and redemption history. Supabase Auth accounts are not deleted; the migration creates basic `customer` rows from those accounts. Reassign any real admin roles after the reset. The local demo admin remains controlled by the local environment settings.

`supabase/schema.sql` is the canonical reset/install script. It is destructive if rerun; use the versioned migration for this project: `supabase/migrations/20261206081550_minimal_customer_schema.sql`.
