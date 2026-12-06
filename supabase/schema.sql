-- Garage Deals minimal schema: 6 application tables.
-- WARNING: this reset drops all Garage Deals public tables and their data.
create extension if not exists pgcrypto;

drop trigger if exists on_auth_user_created on auth.users;
drop trigger if exists on_auth_user_updated on auth.users;
drop function if exists public.handle_new_auth_user() cascade;
drop function if exists public.is_admin() cascade;
drop function if exists public.is_garage_member(uuid) cascade;
drop function if exists public.is_coupon_public(uuid) cascade;
drop function if exists public.touch_offer_updated_at_from_garage_mapping() cascade;
drop function if exists public.touch_offer_updated_at_from_benefit() cascade;
drop function if exists public.set_updated_at() cascade;
drop function if exists public.touch_coupon_updated_at_from_mapping() cascade;
drop function if exists public.reserve_purchase(uuid, uuid, uuid, text, text, text, text, timestamptz) cascade;
drop function if exists public.release_purchase_reservation(uuid) cascade;
drop function if exists public.expire_stale_purchase_reservations() cascade;
drop function if exists public.finalize_purchase_payment(uuid, text) cascade;
drop function if exists public.claim_purchase_refund(uuid) cascade;
drop function if exists public.create_visit_session(uuid, uuid) cascade;
drop function if exists public.close_visit_session(uuid, uuid) cascade;
drop function if exists public.activate_benefit(uuid, uuid, uuid, text) cascade;
drop function if exists public.request_redemption(uuid, uuid) cascade;

drop table if exists
  public.benefit_redemptions,
  public.visit_sessions,
  public.purchase_entitlements,
  public.redemption_requests,
  public.garage_monthly_sales,
  public.garage_memberships,
  public.offer_benefits,
  public.offer_garages,
  public.purchases,
  public.offers,
  public.profiles,
  public.purchase_activity,
  public.coupon_garages,
  public.coupons,
  public.customers,
  public.garages
cascade;

create table public.garages (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  description text,
  address text,
  locality text,
  city text not null default 'Hyderabad',
  postal_code text,
  latitude double precision check (latitude is null or latitude between -90 and 90),
  longitude double precision check (longitude is null or longitude between -180 and 180),
  phone text,
  contact_email text,
  whatsapp_phone text,
  logo_url text,
  opening_hours jsonb not null default '{}'::jsonb,
  is_active boolean not null default false,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.customers (
  customer_id uuid primary key references auth.users (id) on delete cascade,
  email text,
  phone text,
  full_name text,
  role text not null default 'customer'
    check (role in ('customer', 'admin', 'garage_staff')),
  garage_id uuid references public.garages (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index customers_phone_unique_idx
  on public.customers (phone) where phone is not null;

create table public.coupons (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  description text not null default '',
  price_inr numeric(10, 2) check (price_inr is null or price_inr >= 1),
  currency text not null default 'INR' check (currency = 'INR'),
  validity_days integer not null default 365 check (validity_days between 1 and 3650),
  terms_and_conditions text[] not null default '{}',
  benefits jsonb not null default '[]'::jsonb check (jsonb_typeof(benefits) = 'array'),
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  is_featured boolean not null default false,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index coupons_one_featured_idx
  on public.coupons (is_featured) where is_featured;
create index coupons_status_created_idx
  on public.coupons (status, created_at desc);

create table public.coupon_garages (
  coupon_id uuid not null references public.coupons (id) on delete cascade,
  garage_id uuid not null references public.garages (id) on delete cascade,
  primary key (coupon_id, garage_id)
);
create index coupon_garages_by_garage_idx on public.coupon_garages (garage_id, coupon_id);

create table public.purchases (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers (customer_id) on delete restrict,
  coupon_template_id uuid not null references public.coupons (id) on delete restrict,
  garage_id uuid not null references public.garages (id) on delete restrict,
  garage_name_snapshot text not null,
  coupon_title_snapshot text not null,
  terms_snapshot text[] not null default '{}',
  benefits_snapshot jsonb not null default '[]'::jsonb check (jsonb_typeof(benefits_snapshot) = 'array'),
  validity_days_snapshot integer not null check (validity_days_snapshot between 1 and 3650),
  vehicle_registration text not null,
  coupon_id text not null unique,
  qr_token text not null unique,
  price_inr numeric(10, 2) not null check (price_inr >= 0),
  currency text not null default 'INR' check (currency = 'INR'),
  status text not null default 'pending_payment'
    check (status in ('pending_payment', 'paid', 'refunded', 'payment_failed', 'expired', 'refund_required', 'refunding')),
  payment_method text not null default 'hosted' check (payment_method in ('hosted', 'upi_qr')),
  razorpay_order_id text unique,
  razorpay_qr_code_id text unique,
  razorpay_qr_image_url text,
  razorpay_payment_id text unique,
  quota_month date not null default (date_trunc('month', now() at time zone 'Asia/Kolkata')::date),
  current_visit_id uuid,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  expires_at timestamptz not null default (now() + interval '15 minutes'),
  valid_until timestamptz
);
create index purchases_customer_created_idx on public.purchases (customer_id, created_at desc);
create index purchases_pending_expiry_idx on public.purchases (status, expires_at);
create index purchases_garage_quota_idx on public.purchases (garage_id, quota_month, status);
create index purchases_template_idx on public.purchases (coupon_template_id);

create table public.purchase_activity (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.purchases (id) on delete cascade,
  customer_id uuid not null references public.customers (customer_id) on delete restrict,
  garage_id uuid not null references public.garages (id) on delete restrict,
  event_type text not null check (
    event_type in ('redemption_request', 'visit_started', 'visit_closed', 'benefit_redemption')
  ),
  visit_id uuid,
  benefit_id uuid,
  token text unique,
  status text not null check (status in ('requested', 'open', 'closed', 'active', 'redeemed', 'cancelled')),
  event_data jsonb not null default '{}'::jsonb,
  redeemed_by_customer_id uuid references public.customers (customer_id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index purchase_activity_purchase_created_idx
  on public.purchase_activity (purchase_id, created_at desc);
create index purchase_activity_customer_created_idx
  on public.purchase_activity (customer_id, created_at desc);
create index purchase_activity_visit_status_idx
  on public.purchase_activity (visit_id, status);
create index purchase_activity_benefit_status_idx
  on public.purchase_activity (purchase_id, benefit_id, status);
create index purchase_activity_garage_idx
  on public.purchase_activity (garage_id, created_at desc);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger customers_set_updated_at before update on public.customers
for each row execute function public.set_updated_at();
create trigger garages_set_updated_at before update on public.garages
for each row execute function public.set_updated_at();
create trigger coupons_set_updated_at before update on public.coupons
for each row execute function public.set_updated_at();
create trigger purchase_activity_set_updated_at before update on public.purchase_activity
for each row execute function public.set_updated_at();

create or replace function public.touch_coupon_updated_at_from_mapping()
returns trigger
language plpgsql
as $$
begin
  update public.coupons
  set updated_at = now()
  where id = coalesce(new.coupon_id, old.coupon_id);
  return null;
end;
$$;
create trigger coupon_garages_touch_coupon
after insert or update or delete on public.coupon_garages
for each row execute function public.touch_coupon_updated_at_from_mapping();

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.customers (customer_id, email, phone, full_name)
  values (
    new.id,
    new.email,
    new.phone,
    nullif(new.raw_user_meta_data ->> 'full_name', '')
  )
  on conflict (customer_id) do update set
    email = excluded.email,
    phone = excluded.phone,
    full_name = coalesce(excluded.full_name, customers.full_name);
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_auth_user();
create trigger on_auth_user_updated after update of email, phone, raw_user_meta_data on auth.users
for each row execute function public.handle_new_auth_user();

insert into public.customers (customer_id, email, phone, full_name)
select
  id,
  email,
  phone,
  nullif(raw_user_meta_data ->> 'full_name', '')
from auth.users
on conflict (customer_id) do nothing;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.customers
    where customer_id = auth.uid() and role = 'admin'
  );
$$;

create or replace function public.is_garage_member(target_garage_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.customers
    where customer_id = auth.uid()
      and role = 'garage_staff'
      and garage_id = target_garage_id
  );
$$;

create or replace function public.is_coupon_public(target_coupon_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.coupon_garages cg
    join public.coupons c on c.id = cg.coupon_id
    join public.garages g on g.id = cg.garage_id
    where cg.coupon_id = target_coupon_id
      and c.status = 'published' and not c.is_demo
      and g.is_active and not g.is_demo
  );
$$;

create or replace function public.reserve_purchase(
  p_customer_id uuid,
  p_coupon_template_id uuid,
  p_garage_id uuid,
  p_vehicle_registration text,
  p_coupon_id text,
  p_qr_token text,
  p_payment_method text,
  p_expected_coupon_updated_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  coupon_row public.coupons%rowtype;
  garage_active boolean;
  garage_name text;
  month_key date := date_trunc('month', now() at time zone 'Asia/Kolkata')::date;
  counted_reservations integer;
  purchase_id uuid := gen_random_uuid();
  benefit_snapshots jsonb;
begin
  select c.* into coupon_row
  from public.coupons c
  where c.id = p_coupon_template_id and c.status = 'published'
  for share;

  if not found or coupon_row.price_inr is null then
    raise exception 'coupon_not_available';
  end if;
  if p_expected_coupon_updated_at is null or coupon_row.updated_at <> p_expected_coupon_updated_at then
    raise exception 'coupon_updated_since_review';
  end if;
  if p_payment_method is null or p_payment_method not in ('hosted', 'upi_qr') then
    raise exception 'invalid_payment_method';
  end if;
  if not exists (
    select 1 from public.coupon_garages cg
    where cg.coupon_id = coupon_row.id and cg.garage_id = p_garage_id
  ) then
    raise exception 'coupon_not_available_at_garage';
  end if;

  select g.is_active, g.name into garage_active, garage_name
  from public.garages g
  where g.id = p_garage_id
  for share;
  if not coalesce(garage_active, false) then
    raise exception 'garage_not_available';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_customer_id::text), hashtext(p_garage_id::text));
  if exists (
    select 1 from public.purchases p
    where p.customer_id = p_customer_id
      and p.garage_id = p_garage_id
      and p.status = 'pending_payment'
  ) then
    raise exception 'pending_checkout_exists';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_garage_id::text), hashtext(month_key::text));
  select count(*) into counted_reservations
  from public.purchases p
  where p.garage_id = p_garage_id
    and p.quota_month = month_key
    and p.status in ('pending_payment', 'paid', 'refunding', 'refunded');
  if counted_reservations >= 300 then
    raise exception 'monthly_limit_reached';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', coalesce(b->>'id', gen_random_uuid()::text),
        'title_snapshot', b->>'title',
        'description_snapshot', b->>'description',
        'quantity_total', coalesce((b->>'max_uses_per_pass')::integer, 1),
        'is_redeemable', coalesce((b->>'is_redeemable')::boolean, true),
        'display_order', coalesce((b->>'display_order')::integer, 0)
      )
      order by coalesce((b->>'display_order')::integer, 0)
    ),
    '[]'::jsonb
  ) into benefit_snapshots
  from jsonb_array_elements(coupon_row.benefits) as b;

  insert into public.purchases (
    id, customer_id, coupon_template_id, garage_id, garage_name_snapshot,
    coupon_title_snapshot, terms_snapshot, benefits_snapshot, validity_days_snapshot,
    vehicle_registration, coupon_id, qr_token, price_inr, payment_method, quota_month
  )
  values (
    purchase_id, p_customer_id, coupon_row.id, p_garage_id, garage_name,
    coupon_row.title, coupon_row.terms_and_conditions, benefit_snapshots, coupon_row.validity_days,
    p_vehicle_registration, p_coupon_id, p_qr_token, coupon_row.price_inr, p_payment_method, month_key
  );
  return purchase_id;
end;
$$;

create or replace function public.release_purchase_reservation(p_purchase_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.purchases
  set status = 'payment_failed'
  where id = p_purchase_id and status = 'pending_payment';
end;
$$;

create or replace function public.expire_stale_purchase_reservations()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  expired_count integer;
begin
  update public.purchases
  set status = 'expired'
  where status = 'pending_payment' and expires_at <= now();
  get diagnostics expired_count = row_count;
  return expired_count;
end;
$$;

create or replace function public.finalize_purchase_payment(
  p_purchase_id uuid,
  p_payment_id text
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  purchase_row public.purchases%rowtype;
begin
  select * into purchase_row
  from public.purchases
  where id = p_purchase_id
  for update;
  if not found then
    raise exception 'purchase_not_found';
  end if;
  if purchase_row.status = 'paid' then
    return 'paid';
  end if;
  if purchase_row.status in ('refunding', 'refunded') then
    return purchase_row.status;
  end if;
  if purchase_row.status <> 'pending_payment' then
    if purchase_row.status <> 'refund_required' then
      update public.purchases
      set status = 'refund_required', razorpay_payment_id = p_payment_id
      where id = p_purchase_id;
    end if;
    return 'refund_required';
  end if;
  if purchase_row.expires_at <= now() then
    update public.purchases
    set status = 'refund_required', razorpay_payment_id = p_payment_id
    where id = p_purchase_id;
    return 'refund_required';
  end if;

  update public.purchases
  set status = 'paid',
      razorpay_payment_id = p_payment_id,
      paid_at = now(),
      valid_until = now() + make_interval(days => purchase_row.validity_days_snapshot)
  where id = p_purchase_id;
  return 'paid';
end;
$$;

create or replace function public.claim_purchase_refund(p_purchase_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  claimed_id uuid;
begin
  update public.purchases
  set status = 'refunding'
  where id = p_purchase_id and status = 'refund_required'
  returning id into claimed_id;
  return claimed_id is not null;
end;
$$;

create or replace function public.create_visit_session(p_customer_id uuid, p_purchase_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  purchase_row public.purchases%rowtype;
  new_visit_id uuid;
begin
  select * into purchase_row
  from public.purchases
  where id = p_purchase_id
    and customer_id = p_customer_id
    and status = 'paid'
    and valid_until > now()
  for update;
  if not found then
    raise exception 'valid_paid_purchase_not_found';
  end if;
  if purchase_row.current_visit_id is not null then
    return purchase_row.current_visit_id;
  end if;

  new_visit_id := gen_random_uuid();
  update public.purchases set current_visit_id = new_visit_id where id = p_purchase_id;
  insert into public.purchase_activity (
    purchase_id, customer_id, garage_id, event_type, visit_id, status
  )
  values (p_purchase_id, p_customer_id, purchase_row.garage_id, 'visit_started', new_visit_id, 'open');
  return new_visit_id;
end;
$$;

create or replace function public.close_visit_session(p_customer_id uuid, p_visit_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  purchase_row public.purchases%rowtype;
begin
  select * into purchase_row
  from public.purchases
  where customer_id = p_customer_id and current_visit_id = p_visit_id
  for update;
  if not found then
    raise exception 'open_visit_not_found';
  end if;

  update public.purchase_activity
  set status = 'closed'
  where purchase_id = purchase_row.id
    and event_type = 'visit_started'
    and visit_id = p_visit_id
    and status = 'open';
  update public.purchase_activity
  set status = 'cancelled'
  where purchase_id = purchase_row.id
    and event_type = 'benefit_redemption'
    and visit_id = p_visit_id
    and status = 'active';
  update public.purchases set current_visit_id = null where id = purchase_row.id;
  insert into public.purchase_activity (
    purchase_id, customer_id, garage_id, event_type, visit_id, status
  )
  values (purchase_row.id, p_customer_id, purchase_row.garage_id, 'visit_closed', p_visit_id, 'closed');
end;
$$;

create or replace function public.activate_benefit(
  p_customer_id uuid,
  p_visit_id uuid,
  p_benefit_id uuid,
  p_token text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  purchase_row public.purchases%rowtype;
  benefit_row jsonb;
  current_visit_count integer;
  used_count integer;
  activity_id uuid;
begin
  select * into purchase_row
  from public.purchases
  where customer_id = p_customer_id and current_visit_id = p_visit_id
  for update;
  if not found then
    raise exception 'open_visit_not_found';
  end if;
  if purchase_row.status <> 'paid' or purchase_row.valid_until <= now() then
    raise exception 'purchase_expired';
  end if;

  select b into benefit_row
  from jsonb_array_elements(purchase_row.benefits_snapshot) as b
  where b->>'id' = p_benefit_id::text
  limit 1;
  if benefit_row is null or not coalesce((benefit_row->>'is_redeemable')::boolean, false) then
    raise exception 'benefit_not_redeemable';
  end if;

  select count(*) into current_visit_count
  from public.purchase_activity
  where visit_id = p_visit_id
    and event_type = 'benefit_redemption'
    and status in ('active', 'redeemed');
  if current_visit_count >= 2 then
    raise exception 'visit_benefit_limit_reached';
  end if;

  select count(*) into used_count
  from public.purchase_activity
  where purchase_id = purchase_row.id
    and benefit_id = p_benefit_id
    and event_type = 'benefit_redemption'
    and status in ('active', 'redeemed');
  if used_count >= coalesce((benefit_row->>'quantity_total')::integer, 0) then
    raise exception 'benefit_uses_exhausted';
  end if;

  insert into public.purchase_activity (
    purchase_id, customer_id, garage_id, event_type, visit_id, benefit_id, token, status
  )
  values (
    purchase_row.id, p_customer_id, purchase_row.garage_id, 'benefit_redemption',
    p_visit_id, p_benefit_id, p_token, 'active'
  )
  returning id into activity_id;
  return activity_id;
end;
$$;

create or replace function public.request_redemption(p_customer_id uuid, p_purchase_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  purchase_row public.purchases%rowtype;
  request_id uuid;
begin
  select * into purchase_row
  from public.purchases
  where id = p_purchase_id
    and customer_id = p_customer_id
    and status = 'paid'
    and valid_until > now()
  for update;
  if not found then
    raise exception 'valid_paid_purchase_not_found';
  end if;
  if not exists (
    select 1
    from jsonb_array_elements(purchase_row.benefits_snapshot) as b
    where coalesce((b->>'is_redeemable')::boolean, false)
      and coalesce((b->>'quantity_total')::integer, 0) > (
        select count(*)
        from public.purchase_activity a
        where a.purchase_id = p_purchase_id
          and a.benefit_id = (b->>'id')::uuid
          and a.event_type = 'benefit_redemption'
          and a.status in ('active', 'redeemed')
      )
  ) then
    raise exception 'no_redeemable_benefits_remaining';
  end if;
  if exists (
    select 1 from public.purchase_activity a
    where a.purchase_id = p_purchase_id
      and a.event_type = 'redemption_request'
      and a.created_at > now() - interval '24 hours'
  ) then
    raise exception 'redemption_request_already_active';
  end if;

  insert into public.purchase_activity (
    purchase_id, customer_id, garage_id, event_type, status, event_data
  )
  values (
    p_purchase_id, p_customer_id, purchase_row.garage_id, 'redemption_request', 'requested',
    jsonb_build_object(
      'email_status', 'pending',
      'whatsapp_status', 'pending'
    )
  )
  returning id into request_id;
  return request_id;
end;
$$;

alter table public.customers enable row level security;
alter table public.garages enable row level security;
alter table public.coupons enable row level security;
alter table public.coupon_garages enable row level security;
alter table public.purchases enable row level security;
alter table public.purchase_activity enable row level security;

create policy customers_read_self on public.customers
for select to authenticated using (customer_id = auth.uid() or public.is_admin());
create policy customers_admin_manage on public.customers
for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy garages_public_read on public.garages
for select to anon, authenticated using (is_active and not is_demo);
create policy garages_admin_manage on public.garages
for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy coupons_public_read on public.coupons
for select to anon, authenticated using (public.is_coupon_public(id));
create policy coupons_admin_manage on public.coupons
for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy coupon_garages_public_read on public.coupon_garages
for select to anon, authenticated using (public.is_coupon_public(coupon_id));
create policy coupon_garages_admin_manage on public.coupon_garages
for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy purchases_read_owner on public.purchases
for select to authenticated using (customer_id = auth.uid() or public.is_admin());
create policy purchases_admin_manage on public.purchases
for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy purchase_activity_read_owner on public.purchase_activity
for select to authenticated using (
  customer_id = auth.uid() or public.is_admin() or public.is_garage_member(garage_id)
);
create policy purchase_activity_admin_manage on public.purchase_activity
for all to authenticated using (public.is_admin()) with check (public.is_admin());

revoke all on function public.reserve_purchase(uuid, uuid, uuid, text, text, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.release_purchase_reservation(uuid) from public, anon, authenticated;
revoke all on function public.expire_stale_purchase_reservations() from public, anon, authenticated;
revoke all on function public.finalize_purchase_payment(uuid, text) from public, anon, authenticated;
revoke all on function public.claim_purchase_refund(uuid) from public, anon, authenticated;
revoke all on function public.create_visit_session(uuid, uuid) from public, anon, authenticated;
revoke all on function public.close_visit_session(uuid, uuid) from public, anon, authenticated;
revoke all on function public.activate_benefit(uuid, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.request_redemption(uuid, uuid) from public, anon, authenticated;
grant execute on function public.reserve_purchase(uuid, uuid, uuid, text, text, text, text, timestamptz) to service_role;
grant execute on function public.release_purchase_reservation(uuid) to service_role;
grant execute on function public.expire_stale_purchase_reservations() to service_role;
grant execute on function public.finalize_purchase_payment(uuid, text) to service_role;
grant execute on function public.claim_purchase_refund(uuid) to service_role;
grant execute on function public.create_visit_session(uuid, uuid) to service_role;
grant execute on function public.close_visit_session(uuid, uuid) to service_role;
grant execute on function public.activate_benefit(uuid, uuid, uuid, text) to service_role;
grant execute on function public.request_redemption(uuid, uuid) to service_role;

revoke all on public.customers, public.garages, public.coupons, public.coupon_garages,
  public.purchases, public.purchase_activity from anon, authenticated;
grant all on public.customers, public.garages, public.coupons, public.coupon_garages,
  public.purchases, public.purchase_activity to service_role;
grant select (
  id, name, slug, description, address, locality, city, postal_code,
  latitude, longitude, phone, logo_url, opening_hours, is_active, created_at, updated_at
) on public.garages to anon, authenticated;
grant select (
  id, slug, title, description, price_inr, currency, validity_days,
  terms_and_conditions, benefits, status, is_featured, created_at, updated_at
) on public.coupons to anon, authenticated;
grant select (coupon_id, garage_id) on public.coupon_garages to anon, authenticated;
grant select (
  customer_id, email, phone, full_name, role, garage_id, created_at, updated_at
) on public.customers to authenticated;
grant select (
  id, customer_id, coupon_template_id, garage_id, garage_name_snapshot,
  coupon_title_snapshot, terms_snapshot, benefits_snapshot, validity_days_snapshot,
  vehicle_registration, coupon_id, qr_token, price_inr, currency, status,
  payment_method, quota_month, current_visit_id, created_at, paid_at, expires_at, valid_until
) on public.purchases to authenticated;
grant select (
  id, purchase_id, customer_id, garage_id, event_type, visit_id, benefit_id,
  token, status, event_data, redeemed_by_customer_id, created_at, updated_at
) on public.purchase_activity to authenticated;
