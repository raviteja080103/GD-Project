# Garage Deals

Garage Deals is a Hyderabad-focused marketplace for shared, vehicle-linked coupons. The frontend is React, TypeScript, Vite, and Tailwind CSS. The API is FastAPI; Supabase Auth/Postgres handle accounts and data, Razorpay handles payments, Google Maps powers garage discovery, and Resend/Twilio deliver garage notifications.

## What is included

- Red/black automotive landing page with an original hero image, featured coupon configured by the admin, and horizontally scrolling reusable coupons. Garage discovery is a separate tab.
- Phone OTP login for Indian 10-digit mobile numbers, protected by Cloudflare Turnstile CAPTCHA.
- Coupons can be associated with multiple garages. Customers choose a coupon first, choose a participating garage, link the coupon to a vehicle, then pay.
- Vehicle-specific checkout at the coupon price, including an inline Razorpay UPI QR flow and Razorpay Checkout for other methods.
- Server-verified payment results, webhook processing, monthly inventory reservations, and the 300-paid-passes-per-garage cap.
- Dashboard coupons grouped by vehicle; green cards are redeemable, red cards are used or expired.
- A dashboard redeem request that notifies the garage by email and WhatsApp and records each channel's delivery status.
- Admin tools for garage contacts/locations, passes, benefit quantities, purchases, and garage staff assignments.
- QR-based benefit activation and staff verification remain available for service-counter redemption.

## Local setup

1. Copy `.env.example` to `.env` in the repository root. Add the values described below. Keep `.env` private and never commit it.
2. Apply [`20261206081550_minimal_customer_schema.sql`](./supabase/migrations/20261206081550_minimal_customer_schema.sql) to the Garage Deals Supabase project. This is a confirmed destructive reset of the old application tables: it removes existing garages, coupons, purchases, and redemption history, then creates the six-table schema. Supabase Auth accounts remain; matching `customers` rows are recreated as customers. Read [`supabase/DATABASE.md`](./supabase/DATABASE.md) before running it. `supabase/schema.sql` is the canonical reset/install script and is destructive if rerun.
3. Configure Supabase Auth:
   - Enable phone sign-in and an SMS provider (for example Twilio). Configure the sender and delivery settings in Supabase; Supabase sends the OTP.
   - Enable Cloudflare Turnstile under Auth → Bot and Abuse Protection and enter the Turnstile **secret** in Supabase. The site key goes in `VITE_TURNSTILE_SITE_KEY`.
   - Add `http://localhost:5173` and production URLs to the Auth redirect/site URL allowlist.
   - For India, confirm applicable SMS sender/DLT requirements with your provider.
4. Create the first account by verifying a phone number in the website. Promote it to admin in Supabase SQL Editor:

   ```sql
   update public.customers
   set role = 'admin'
   where phone = '+919876543210';
   ```

   Replace the sample number with the verified E.164 phone. Do not promote accounts based on unverified input.
5. In a terminal at the repository root:

   ```powershell
   npm install
   npm run dev
   ```

6. In a second terminal:

   ```powershell
   py -m venv .venv
   .venv\Scripts\Activate.ps1
   pip install -r backend\requirements.txt
   uvicorn backend.app.main:app --reload --port 8000
   ```

   API health: `http://localhost:8000/health`. Interactive docs: `http://localhost:8000/docs`.

## Local demo mode (before OTP/payment providers are configured)

For an end-to-end client walkthrough, the ignored local `.env` has demo mode enabled. On localhost, customers can sign in with any 10-digit Indian number using the displayed demo OTP (`123456`); checkout shows a demo QR and lets you simulate success or failure. A successful demo creates a Supabase purchase/pass for the dashboard. No OTP is sent and no money is charged. The local geolocation control uses a sample Hyderabad location. Demo garages and coupons are clearly labelled in the UI.

The Admin tab requires the local demo username/password configured only in `.env` (`DEMO_ADMIN_USERNAME` and `DEMO_ADMIN_PASSWORD`). The values are never embedded in frontend source. Admin edits and demo purchases are persisted to the configured Supabase project, so you can show garage/coupon management and the user purchase dashboard. After changing `.env`, restart both frontend and backend development servers.

The bypass is restricted to development mode and loopback requests; never enable it for a deployed site. The backend still requires `SUPABASE_SERVICE_ROLE_KEY` to be a genuine Supabase **secret** key (`sb_secret_...`) or legacy `service_role` JWT. A publishable/anon key is not enough for admin data access.

For real authentication/payment, disable both demo flags and configure the providers:

```dotenv
VITE_ADMIN_PREVIEW=false
APP_ENV=production
GARAGE_DEALS_ADMIN_PREVIEW=false
VITE_DEMO_MODE=false
APP_DEMO_MODE=false
```

The dashboard still uses Supabase storage and the purchase/activity schema. Demo OTP and payment are local flow simulation only, not payment/auth verification.

## Supabase access from VS Code

The workspace `.vscode/mcp.json` connects the Supabase MCP server to this project reference and enables the database/docs tools. Reload the VS Code window and complete Supabase's browser OAuth authorization if prompted. The MCP connection is project-scoped and can apply migrations; review write operations before approving them. It does not read a Supabase PAT from `.env`. A PAT is not needed for this OAuth connection, so remove an unused PAT from `.env` and rotate it in Supabase if you no longer need it.

## Environment and provider setup

The template contains all variable names:

- `VITE_API_BASE_URL`: browser-facing API base URL, normally `http://localhost:8000/api`.
- `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`: Supabase project URL and public anon/publishable key.
- `VITE_GOOGLE_MAPS_API_KEY`: browser key for Maps JavaScript API and Geocoding. Restrict it by website referrer and enabled APIs; configure billing in Google Cloud.
- `VITE_GOOGLE_MAP_ID`: optional Google Map ID for custom advanced markers.
- `VITE_TURNSTILE_SITE_KEY`: public Cloudflare Turnstile site key. Keep the matching secret in Supabase Auth settings, not in this file.
- `VITE_DEMO_MODE`: local-only demo OTP and simulated checkout toggle. Keep false outside local development.
- `SUPABASE_URL`, `SUPABASE_ANON_KEY`: backend Auth verification settings.
- `SUPABASE_SERVICE_ROLE_KEY`: backend-only Supabase secret (`sb_secret_...`) or legacy service-role key. Never prefix it with `VITE_` or expose it to the browser.
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`: server-side API credentials; the key ID is returned only to initialize hosted checkout.
- `RAZORPAY_WEBHOOK_SECRET`: webhook signing secret, separate from the API key secret.
- `RESEND_API_KEY`, `GARAGE_NOTIFICATION_FROM`: verified sender for redemption-request emails.
- `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WHATSAPP_FROM`, `TWILIO_WHATSAPP_CONTENT_SID`: Twilio WhatsApp sender and approved Content Template. Configure the template variables in order: customer name, customer phone, vehicle registration, pass ID, pass title, and the 24-hour arrival window.
- `APP_DEMO_MODE`, `DEMO_OTP_CODE`, `DEMO_ADMIN_USERNAME`, `DEMO_ADMIN_PASSWORD`, `DEMO_ADMIN_PHONE`: backend local-demo controls/credentials. Never set demo mode in production; keep credentials in ignored `.env`.
- `APP_FRONTEND_URL`, `CORS_ORIGINS`: deployed frontend URL(s).

Use Razorpay test credentials during development. Configure the webhook endpoint `/api/payments/razorpay/webhook` for `payment.captured`, `order.paid`, `payment.failed`, and `qr_code.credited`. UPI QR Codes API access may need to be enabled on the Razorpay account. Hosted Checkout handles UPI, cards, net banking, and available wallets; the UPI QR is generated through Razorpay's QR Codes API and confirmation is received through its signed webhook.

## First launch checklist

The schema reset leaves garages and coupons empty. Recreate the client's garage and coupon details in the admin portal:

1. Enter the garage street address and locality. Map coordinates are geocoded automatically when Maps is configured; local demo mode uses approximate Hyderabad pins. No one has to manually find latitude/longitude.
2. Add a customer-facing contact phone. Email and WhatsApp contacts are optional until their notification integrations are configured.
3. Confirm tax/invoice treatment and all benefit counts that were not specified in the sample offer. The ₹899 field is the total checkout charge; this MVP does not calculate/itemize GST separately.
4. Choose all participating garages for the coupon. Mark one coupon as featured for the home hero, review the pass terms, activate garages, and publish the offer. Publishing checks address/area and confirmed benefit quantities.

Admin can assign a garage staff member after they have verified a phone account. Local demo location search uses sample Hyderabad coordinates; production uses browser GPS and/or Google geocoding. The home page stays coupon-only; garage details/search are in the separate **Find Garages** tab.

Garage redemption requests are stored with per-channel delivery status so failed or unconfigured email/WhatsApp notifications can be retried from the customer dashboard. Twilio requires an approved WhatsApp Content Template for business-initiated notifications.

The customer-facing pass ID includes the vehicle registration plus a random suffix. QR tokens are separately generated, opaque, and checked by authenticated garage staff. Treat the displayed pass ID, phone number, and registration as private customer data.

## Production readiness

Before live launch, configure HTTPS and production CORS/referrer restrictions, real Supabase SMS delivery and CAPTCHA, verified Razorpay webhooks and UPI QR access, a verified email sender, an approved WhatsApp template, backups/monitoring, privacy/refund disclosures, and client-approved garage locations and offer terms. The downloadable pass uses the browser's print-to-PDF flow; it is not emailed automatically.
