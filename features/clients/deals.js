// Deals, rental renewals and referral requests: what the firm should do next with clients it already closed.
// Server only. Needs supabase/18_deals_and_share_links.sql; until then every list is empty.
import { createAdminClient } from '@/lib/supabase/admin';
import { REFERRAL_AFTER_DAYS, REFERRAL_UNTIL_DAYS, RENEWAL_OVERDUE_DAYS, RENEWAL_WINDOW_DAYS, addDays, daysBetween, todayIST } from './format';

const DEAL_FIELDS = 'id, created_at, client_id, listing_id, deal, property, closed_on, amount, commission, lease_start, lease_months, lease_end, landlord_name, landlord_phone, renewal_status, renewal_contacted_at, renewed_from, referral_asked_at, review_asked_at, notes';
const OPEN_RENEWAL = ['', 'contacted', 'renewing', 'moving'];

// Rentals whose agreement ends within the next 60 days (or ended up to 45 days ago) and are not settled yet.
export async function renewalsDue(firmId, { days = RENEWAL_WINDOW_DAYS, limit = 100 } = {}) {
  const today = todayIST();
  const { data, error } = await createAdminClient().from('deals').select(`${DEAL_FIELDS}, clients(id, name, phone)`)
    .eq('firm_id', firmId).eq('deal', 'rent').in('renewal_status', OPEN_RENEWAL)
    .gte('lease_end', addDays(today, -RENEWAL_OVERDUE_DAYS)).lte('lease_end', addDays(today, days))
    .order('lease_end').limit(limit);
  if (error) return { error, deals: [] };
  return { deals: (data ?? []).filter((d) => d.clients).map((d) => ({ ...d, daysLeft: daysBetween(today, d.lease_end) })) };
}

// Deals closed 3–60 days ago where nobody has asked for a referral yet.
export async function referralsToAsk(firmId, { limit = 50 } = {}) {
  const today = todayIST();
  const { data, error } = await createAdminClient().from('deals').select(`${DEAL_FIELDS}, clients(id, name, phone)`)
    .eq('firm_id', firmId).is('referral_asked_at', null).is('renewed_from', null)
    .lte('closed_on', addDays(today, -REFERRAL_AFTER_DAYS)).gte('closed_on', addDays(today, -REFERRAL_UNTIL_DAYS))
    .order('closed_on', { ascending: false }).limit(limit);
  if (error) return { error, deals: [] };
  return { deals: (data ?? []).filter((d) => d.clients) };
}

// All rentals still running (agreement not ended more than 45 days ago), for the full list.
export async function activeRentals(firmId) {
  const { data, error } = await createAdminClient().from('deals').select(`${DEAL_FIELDS}, clients(id, name, phone)`)
    .eq('firm_id', firmId).eq('deal', 'rent').neq('renewal_status', 'renewed').neq('renewal_status', 'closed')
    .gte('lease_end', addDays(todayIST(), -RENEWAL_OVERDUE_DAYS)).order('lease_end').limit(1000);
  if (error) return { error, deals: [] };
  return { deals: (data ?? []).filter((d) => d.clients) };
}

export async function dealsOfClient(firmId, clientId) {
  const { data, error } = await createAdminClient().from('deals').select(DEAL_FIELDS)
    .eq('firm_id', firmId).eq('client_id', clientId).order('closed_on', { ascending: false });
  return { error, deals: data ?? [] };
}

// Referrals: who sent whom. { referrer, referred: [...] } for the client page; top referrers for the renewals page.
export async function referralsOf(firmId, clientId) {
  const db = createAdminClient();
  const [{ data: me, error }, { data: sent }] = await Promise.all([
    db.from('clients').select('referred_by').eq('id', clientId).eq('firm_id', firmId).maybeSingle(),
    db.from('clients').select('id, name, phone, stage, created_at').eq('firm_id', firmId).eq('referred_by', clientId).order('created_at', { ascending: false }),
  ]);
  if (error) return { error, referrer: null, referred: [] };
  const referrer = me?.referred_by
    ? (await db.from('clients').select('id, name, phone').eq('id', me.referred_by).maybeSingle()).data
    : null;
  return { referrer, referred: sent ?? [] };
}

export async function referralStats(firmId) {
  const { data, error } = await createAdminClient().from('clients').select('id, name, phone, stage, created_at, referred_by')
    .eq('firm_id', firmId).not('referred_by', 'is', null).order('created_at', { ascending: false }).limit(2000);
  if (error) return { error, total: 0, won: 0, thisMonth: 0, top: [] };
  const rows = data ?? [];
  const monthStart = `${todayIST().slice(0, 8)}01`;
  const counts = new Map();
  for (const r of rows) counts.set(r.referred_by, (counts.get(r.referred_by) ?? 0) + 1);
  const topIds = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const { data: people } = topIds.length
    ? await createAdminClient().from('clients').select('id, name, phone').in('id', topIds.map(([id]) => id))
    : { data: [] };
  return {
    total: rows.length,
    won: rows.filter((r) => r.stage === 'won').length,
    thisMonth: rows.filter((r) => r.created_at >= monthStart).length,
    recent: rows.slice(0, 10),
    top: topIds.map(([id, n]) => ({ ...(people ?? []).find((p) => p.id === id), count: n })).filter((p) => p.id),
  };
}
