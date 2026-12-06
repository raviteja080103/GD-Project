begin;

alter table public.offers
  add column if not exists is_featured boolean not null default false;

create unique index if not exists offers_one_featured_idx
  on public.offers (is_featured) where is_featured;

create table if not exists public.offer_garages (
  offer_id uuid not null references public.offers (id) on delete cascade,
  garage_id uuid not null references public.garages (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (offer_id, garage_id)
);

insert into public.offer_garages (offer_id, garage_id)
select o.id, o.garage_id
from public.offers o
on conflict (offer_id, garage_id) do nothing;

create or replace function public.touch_offer_updated_at_from_garage_mapping()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE' then
    update public.offers set updated_at = now() where id = old.offer_id;
    return old;
  end if;

  update public.offers set updated_at = now() where id = new.offer_id;
  if tg_op = 'UPDATE' and old.offer_id is distinct from new.offer_id then
    update public.offers set updated_at = now() where id = old.offer_id;
  end if;
  return new;
end;
$$;

drop trigger if exists offer_garages_touch_offer on public.offer_garages;
create trigger offer_garages_touch_offer
after insert or update or delete on public.offer_garages
for each row execute function public.touch_offer_updated_at_from_garage_mapping();

alter table public.offer_garages enable row level security;

drop policy if exists offer_garages_public_read on public.offer_garages;
create policy offer_garages_public_read on public.offer_garages for select to anon, authenticated
using (
  exists (
    select 1
    from public.offers o
    join public.garages g on g.id = offer_garages.garage_id
    where o.id = offer_garages.offer_id
      and o.status = 'published'
      and g.is_active
  )
);

drop policy if exists offer_garages_admin_all on public.offer_garages;
create policy offer_garages_admin_all on public.offer_garages for all to authenticated
using (public.is_admin()) with check (public.is_admin());

grant select on public.offer_garages to anon, authenticated;

drop function if exists public.reserve_purchase(uuid, uuid, text, text, text, timestamptz);
drop function if exists public.reserve_purchase(uuid, uuid, text, text, text, text, timestamptz);

create or replace function public.reserve_purchase(
  p_user_id uuid,
  p_offer_id uuid,
  p_garage_id uuid,
  p_vehicle_registration text,
  p_coupon_id text,
  p_qr_token text,
  p_payment_method text,
  p_expected_offer_updated_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  offer_row public.offers%rowtype;
  garage_active boolean;
  garage_name text;
  month_key date := date_trunc('month', now() at time zone 'Asia/Kolkata')::date;
  sales_row public.garage_monthly_sales%rowtype;
  purchase_id uuid := gen_random_uuid();
begin
  select o.* into offer_row
  from public.offers o
  where o.id = p_offer_id and o.status = 'published'
  for share;

  if not found or offer_row.price_inr is null then
    raise exception 'offer_not_available';
  end if;
  if p_expected_offer_updated_at is null or offer_row.updated_at <> p_expected_offer_updated_at then
    raise exception 'offer_updated_since_review';
  end if;
  if p_payment_method is null or p_payment_method not in ('hosted', 'upi_qr') then
    raise exception 'invalid_payment_method';
  end if;
  if not exists (
    select 1 from public.offer_garages og
    where og.offer_id = offer_row.id and og.garage_id = p_garage_id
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

  perform pg_advisory_xact_lock(hashtext(p_user_id::text), hashtext(p_garage_id::text));
  if exists (
    select 1 from public.purchases p
    where p.user_id = p_user_id
      and p.garage_id = p_garage_id
      and p.status = 'pending_payment'
  ) then
    raise exception 'pending_checkout_exists';
  end if;

  insert into public.garage_monthly_sales (garage_id, month_start)
  values (p_garage_id, month_key)
  on conflict (garage_id, month_start) do nothing;

  select * into sales_row
  from public.garage_monthly_sales
  where garage_id = p_garage_id and month_start = month_key
  for update;
  if sales_row.paid_count + sales_row.reserved_count >= 300 then
    raise exception 'monthly_limit_reached';
  end if;

  update public.garage_monthly_sales
  set reserved_count = reserved_count + 1
  where garage_id = p_garage_id and month_start = month_key;

  insert into public.purchases (
    id, user_id, offer_id, garage_id, garage_name_snapshot,
    offer_title_snapshot, terms_snapshot, validity_days_snapshot,
    vehicle_registration, coupon_id, qr_token, price_inr, payment_method
  )
  values (
    purchase_id, p_user_id, offer_row.id, p_garage_id, garage_name,
    offer_row.title, offer_row.terms_and_conditions, offer_row.validity_days,
    p_vehicle_registration, p_coupon_id, p_qr_token, offer_row.price_inr, p_payment_method
  );

  insert into public.purchase_entitlements (
    purchase_id, source_benefit_id, title_snapshot, description_snapshot,
    quantity_total, is_redeemable, display_order
  )
  select
    purchase_id, b.id, b.title, b.description,
    b.max_uses_per_pass, b.is_redeemable, b.display_order
  from public.offer_benefits b
  where b.offer_id = offer_row.id
  order by b.display_order, b.created_at;

  return purchase_id;
end;
$$;

revoke all on function public.reserve_purchase(uuid, uuid, uuid, text, text, text, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.reserve_purchase(uuid, uuid, uuid, text, text, text, text, timestamptz)
  to service_role;

notify pgrst, 'reload schema';
commit;
