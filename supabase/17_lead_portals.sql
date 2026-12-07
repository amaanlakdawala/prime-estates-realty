-- Leads: which property portals a brokerage advertises on (99acres, MagicBricks, Housing.com, ...).
-- Brokers who pay for portal leads are the best prospects for AI calling: every portal lead gets a call within a
-- minute, before the other brokers who got the same lead. Filled by the web search on the lead (with the owner
-- search, lib/lead-owner.js) and by what brokers tell Riya on sales calls.
-- Run once in Supabase → SQL Editor, after supabase/13_lead_owners.sql. Safe to run again.

alter table public.leads add column if not exists portals text not null default '';      -- e.g. '99acres, MagicBricks'
alter table public.leads add column if not exists portals_source text not null default ''; -- where that was found
alter table public.leads add column if not exists portals_checked_at timestamptz;          -- when the web was searched

create index if not exists leads_portals_idx on public.leads (portals) where portals <> '';
