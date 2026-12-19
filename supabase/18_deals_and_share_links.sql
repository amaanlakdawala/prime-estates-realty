-- =============================================================
-- Deals, renewals, referrals, and tracked listing links (features/clients).
--  - deals:        a closed deal (rent or sale) for a client. For rentals: the agreement dates and the landlord, so
--                  the firm is reminded before the agreement ends (Mumbai leave-and-licence: usually 11 months).
--                  Also when a referral or a Google review was asked for.
--  - clients.referred_by: the client who sent this one.
--  - firms.google_review_url: the firm's "write a review" link, used in the review request.
--  - share_links:  a short link per client and listing (/s/<token>) sent in the WhatsApp share, so the firm sees
--                  when the client opens it.
--  - share_views:  each counted open (bots, link previews and the firm's own logins are not counted).
-- Run once in Supabase: SQL Editor -> New query -> Run. Safe to run again. Needs 15_clients.sql.
-- =============================================================

create table if not exists public.deals (
  id                 uuid primary key default gen_random_uuid(),
  created_at         timestamptz not null default now(),
  firm_id            uuid not null references public.firms(id) on delete cascade,
  client_id          uuid not null references public.clients(id) on delete cascade,  -- the tenant or buyer
  listing_id         uuid references public.listings(id) on delete set null,
  deal               text not null check (deal in ('rent', 'buy')),
  property           text not null default '' check (char_length(property) <= 200),  -- "2 BHK, Hiranandani, Powai"
  closed_on          date not null default current_date,
  amount             bigint,                         -- monthly rent, or the sale price
  commission         bigint,
  -- Rentals
  lease_start        date,
  lease_months       smallint check (lease_months between 1 and 120),
  lease_end          date,
  landlord_name      text not null default '' check (char_length(landlord_name) <= 120),
  landlord_phone     text not null default '' check (char_length(landlord_phone) <= 20),
  renewal_status     text not null default ''
                     check (renewal_status in ('', 'contacted', 'renewing', 'moving', 'renewed', 'closed')),
  renewal_contacted_at timestamptz,
  renewed_from       uuid references public.deals(id) on delete set null,
  -- After the deal
  referral_asked_at  timestamptz,
  review_asked_at    timestamptz,
  notes              text not null default ''
);
create index if not exists deals_firm_lease_idx on public.deals (firm_id, lease_end) where lease_end is not null;
create index if not exists deals_client_idx on public.deals (client_id, closed_on desc);

alter table public.clients add column if not exists referred_by uuid references public.clients(id) on delete set null;
create index if not exists clients_referred_by_idx on public.clients (referred_by) where referred_by is not null;

alter table public.firms add column if not exists google_review_url text not null default '';

create table if not exists public.share_links (
  token            text primary key check (token ~ '^[A-Za-z0-9]{6,16}$'),
  created_at       timestamptz not null default now(),
  firm_id          uuid not null references public.firms(id) on delete cascade,
  client_id        uuid not null references public.clients(id) on delete cascade,
  listing_id       uuid not null references public.listings(id) on delete cascade,
  match_id         uuid references public.client_matches(id) on delete set null,
  views            integer not null default 0,
  first_viewed_at  timestamptz,
  last_viewed_at   timestamptz,
  unique (client_id, listing_id)
);
create index if not exists share_links_firm_idx on public.share_links (firm_id, last_viewed_at desc);

create table if not exists public.share_views (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  firm_id     uuid not null references public.firms(id) on delete cascade,
  token       text not null references public.share_links(token) on delete cascade,
  client_id   uuid not null references public.clients(id) on delete cascade,
  listing_id  uuid not null references public.listings(id) on delete cascade
);
create index if not exists share_views_firm_idx on public.share_views (firm_id, created_at desc);
create index if not exists share_views_client_idx on public.share_views (client_id, created_at desc);

-- A firm reads and changes only its own rows. Opens are recorded by the server with the secret key.
alter table public.deals enable row level security;
alter table public.share_links enable row level security;
alter table public.share_views enable row level security;
do $$
declare t text;
begin
  foreach t in array array['deals', 'share_links', 'share_views'] loop
    execute format('drop policy if exists "Firm reads its %1$s" on public.%1$s', t);
    execute format('drop policy if exists "Firm changes its %1$s" on public.%1$s', t);
    execute format('create policy "Firm reads its %1$s" on public.%1$s for select to authenticated using (public.is_platform_admin() or firm_id = public.my_firm_id())', t);
    execute format('create policy "Firm changes its %1$s" on public.%1$s for all to authenticated using (public.can_manage_firm(firm_id)) with check (public.can_manage_firm(firm_id))', t);
  end loop;
end $$;
