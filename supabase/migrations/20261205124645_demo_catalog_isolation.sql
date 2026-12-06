begin;

alter table public.garages
  add column if not exists is_demo boolean not null default false;
alter table public.offers
  add column if not exists is_demo boolean not null default false;

drop policy if exists garages_public_read on public.garages;
create policy garages_public_read on public.garages for select to anon, authenticated
using (is_active and not is_demo);

drop policy if exists offers_public_read on public.offers;
create policy offers_public_read on public.offers for select to anon, authenticated
using (
  status = 'published'
  and not is_demo
  and exists (
    select 1 from public.garages g
    where g.id = garage_id and g.is_active and not g.is_demo
  )
);

drop policy if exists benefits_public_read on public.offer_benefits;
create policy benefits_public_read on public.offer_benefits for select to anon, authenticated
using (
  exists (
    select 1
    from public.offers o
    join public.garages g on g.id = o.garage_id
    where o.id = offer_id
      and o.status = 'published'
      and not o.is_demo
      and g.is_active
      and not g.is_demo
  )
);

drop policy if exists offer_garages_public_read on public.offer_garages;
create policy offer_garages_public_read on public.offer_garages for select to anon, authenticated
using (
  exists (
    select 1
    from public.offers o
    join public.garages g on g.id = offer_garages.garage_id
    where o.id = offer_garages.offer_id
      and o.status = 'published'
      and not o.is_demo
      and g.is_active
      and not g.is_demo
  )
);

notify pgrst, 'reload schema';
commit;
