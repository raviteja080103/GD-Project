begin;

insert into public.garages (
  name, slug, description, address, locality, city, postal_code,
  latitude, longitude, phone, is_active, is_demo
)
values
  (
    'Garage Deals Demo Garage — Jubilee Hills',
    'garage-deals-demo-jubilee-hills',
    'DEMO ONLY — Sample garage location for the client walkthrough.',
    'DEMO ONLY — Road No. 36, Jubilee Hills, Hyderabad',
    'Jubilee Hills · Demo',
    'Hyderabad',
    '500033',
    17.4238,
    78.4071,
    null,
    true,
    true
  ),
  (
    'Garage Deals Demo Garage — Gachibowli',
    'garage-deals-demo-gachibowli',
    'DEMO ONLY — Sample garage location for the client walkthrough.',
    'DEMO ONLY — Gachibowli, Hyderabad',
    'Gachibowli · Demo',
    'Hyderabad',
    '500032',
    17.4401,
    78.3489,
    null,
    true,
    true
  )
on conflict (slug) do update set
  name = excluded.name,
  description = excluded.description,
  address = excluded.address,
  locality = excluded.locality,
  city = excluded.city,
  postal_code = excluded.postal_code,
  latitude = excluded.latitude,
  longitude = excluded.longitude,
  is_active = true,
  is_demo = true;

update public.offers
set is_featured = false
where is_featured
  and slug not in ('demo-rodeo-vip-pass', 'demo-everyday-care-coupon');

insert into public.offers (
  garage_id, slug, title, description, price_inr, validity_days,
  terms_and_conditions, status, is_featured, is_demo
)
select
  g.id,
  'demo-rodeo-vip-pass',
  'Rodeo VIP Privilege Pass · DEMO',
  'DEMO ONLY — Sample one-year car-care coupon based on the provided Rodeo VIP benefits.',
  899.00,
  365,
  array[
    'DEMO ONLY — Not a real garage location or live commercial offer.',
    'Coupon is linked to one vehicle registration.',
    'A maximum of two benefits may be activated per visit.',
    'Demo payment is simulated; no money will be charged.'
  ],
  'published',
  true,
  true
from public.garages g
where g.slug = 'garage-deals-demo-jubilee-hills'
on conflict (garage_id, slug) do update set
  title = excluded.title,
  description = excluded.description,
  price_inr = excluded.price_inr,
  validity_days = excluded.validity_days,
  terms_and_conditions = excluded.terms_and_conditions,
  status = excluded.status,
  is_featured = excluded.is_featured,
  is_demo = excluded.is_demo;

insert into public.offers (
  garage_id, slug, title, description, price_inr, validity_days,
  terms_and_conditions, status, is_featured, is_demo
)
select
  g.id,
  'demo-everyday-care-coupon',
  'Everyday City Care Coupon · DEMO',
  'DEMO ONLY — A simple sample coupon for routine city driving.',
  499.00,
  365,
  array[
    'DEMO ONLY — Not a real garage location or live commercial offer.',
    'Coupon is linked to one vehicle registration.',
    'Demo payment is simulated; no money will be charged.'
  ],
  'published',
  false,
  true
from public.garages g
where g.slug = 'garage-deals-demo-jubilee-hills'
on conflict (garage_id, slug) do update set
  title = excluded.title,
  description = excluded.description,
  price_inr = excluded.price_inr,
  validity_days = excluded.validity_days,
  terms_and_conditions = excluded.terms_and_conditions,
  status = excluded.status,
  is_featured = excluded.is_featured,
  is_demo = excluded.is_demo;

insert into public.offer_garages (offer_id, garage_id)
select o.id, g.id
from public.offers o
cross join public.garages g
where o.slug in ('demo-rodeo-vip-pass', 'demo-everyday-care-coupon')
  and g.slug in ('garage-deals-demo-jubilee-hills', 'garage-deals-demo-gachibowli')
on conflict (offer_id, garage_id) do nothing;

insert into public.offer_benefits (
  offer_id, title, description, max_uses_per_pass, is_redeemable, quantity_confirmed, display_order
)
select demo_offer.id, source_benefit.title, source_benefit.description,
  source_benefit.max_uses_per_pass, source_benefit.is_redeemable, true, source_benefit.display_order
from public.offers demo_offer
join public.offers source_offer on source_offer.slug = 'vip-privilege-pass'
join public.offer_benefits source_benefit on source_benefit.offer_id = source_offer.id
where demo_offer.slug = 'demo-rodeo-vip-pass'
on conflict (offer_id, title) do update set
  description = excluded.description,
  max_uses_per_pass = excluded.max_uses_per_pass,
  is_redeemable = excluded.is_redeemable,
  quantity_confirmed = true,
  display_order = excluded.display_order;

insert into public.offer_benefits (
  offer_id, title, description, max_uses_per_pass, is_redeemable, quantity_confirmed, display_order
)
select demo_offer.id, demo_benefit.title, demo_benefit.description, demo_benefit.uses, true, true, demo_benefit.position
from public.offers demo_offer
cross join (values
  ('Free demo car wash', 'One complimentary demo car wash.', 1, 10),
  ('Free demo health check', 'One complimentary demo vehicle health check.', 1, 20),
  ('10% off demo labour', 'Discount on labour in the demo flow.', 2, 30)
) as demo_benefit(title, description, uses, position)
where demo_offer.slug = 'demo-everyday-care-coupon'
on conflict (offer_id, title) do update set
  description = excluded.description,
  max_uses_per_pass = excluded.max_uses_per_pass,
  quantity_confirmed = true,
  display_order = excluded.display_order;

notify pgrst, 'reload schema';
commit;
