// Tracked listing links: the WhatsApp share sends /s/<token> instead of the plain listing address, so the firm
// sees when (and how often) the client opens it. Server only.
import { randomBytes } from 'node:crypto';
import { createAdminClient } from '@/lib/supabase/admin';

const SITE = process.env.NEXT_PUBLIC_SITE_URL || 'https://nexorautomate.netlify.app';
const ALPHABET = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const HOT_HOURS = 72;          // a client who opened a shared listing in the last 3 days is "hot"
const REPEAT_GAP_MS = 2 * 60 * 1000;  // opens of the same link within 2 minutes count once

const newToken = () => Array.from(randomBytes(8), (b) => ALPHABET[b % ALPHABET.length]).join('');

// The link for this client and listing: the same one every time it is shared, so opens add up.
export async function shareLinkFor({ firmId, clientId, listingId, matchId = null }) {
  const db = createAdminClient();
  const { data: found } = await db.from('share_links').select('token').eq('client_id', clientId).eq('listing_id', listingId).maybeSingle();
  if (found) return `${SITE}/s/${found.token}`;
  for (let i = 0; i < 3; i++) {
    const token = newToken();
    const { error } = await db.from('share_links').insert({ token, firm_id: firmId, client_id: clientId, listing_id: listingId, match_id: matchId });
    if (!error) return `${SITE}/s/${token}`;
    if (error.code !== '23505') throw new Error(error.message);
    // the same client and listing saved meanwhile: use that one
    const { data: again } = await db.from('share_links').select('token').eq('client_id', clientId).eq('listing_id', listingId).maybeSingle();
    if (again) return `${SITE}/s/${again.token}`;
  }
  throw new Error('Could not make a share link.');
}

// Link previews (WhatsApp fetches the page to show the photo and title), search engines and other robots.
const BOT = /bot|crawl|spider|slurp|preview|whatsapp|facebookexternalhit|facebot|telegram|skype|discord|slack|linkedin|embedly|quora|pinterest|vkshare|w3c_validator|curl|wget|python|node-fetch|axios|go-http|java\/|okhttp|headless|lighthouse/i;
export const isBot = (userAgent) => !userAgent || BOT.test(userAgent);

// One open of /s/<token>. Returns where to send the visitor, or null for an unknown link.
// count: false for robots and for the firm's own logged-in team (they test their links).
export async function openShareLink(token, { count }) {
  if (!/^[A-Za-z0-9]{6,16}$/.test(token ?? '')) return null;
  const db = createAdminClient();
  const { data: link } = await db.from('share_links')
    .select('token, firm_id, client_id, listing_id, views, last_viewed_at, firms(slug), listings(title)')
    .eq('token', token).maybeSingle();
  if (!link?.firms?.slug) return null;
  const to = `/${link.firms.slug}/properties/${link.listing_id}`;
  const recent = link.last_viewed_at && Date.now() - new Date(link.last_viewed_at).getTime() < REPEAT_GAP_MS;
  if (!count || recent) return to;

  const now = new Date().toISOString();
  const views = (link.views ?? 0) + 1;
  await Promise.all([
    db.from('share_links').update({ views, last_viewed_at: now, ...(!link.views && { first_viewed_at: now }) }).eq('token', token),
    db.from('share_views').insert({ firm_id: link.firm_id, token, client_id: link.client_id, listing_id: link.listing_id }),
    db.from('client_activities').insert({
      firm_id: link.firm_id, client_id: link.client_id, kind: 'view',
      body: `Opened ${link.listings?.title ?? 'a listing you shared'}${views > 1 ? ` (${views} times so far)` : ''}.`,
    }),
    db.from('clients').update({ last_activity_at: now }).eq('id', link.client_id),
  ]);
  return to;
}

// Clients who opened shared listings in the last HOT_HOURS: most opens first.
// Returns [{ clientId, opens, lastAt, listings: [{ id, title, opens }] }].
export async function hotClients(firmId, { clientId = null, hours = HOT_HOURS, limit = 20 } = {}) {
  let q = createAdminClient().from('share_views').select('client_id, listing_id, created_at, listings(title)')
    .eq('firm_id', firmId).gte('created_at', new Date(Date.now() - hours * 36e5).toISOString())
    .order('created_at', { ascending: false }).limit(2000);
  if (clientId) q = q.eq('client_id', clientId);
  const { data, error } = await q;
  if (error) return [];  // supabase/18 not run yet
  const byClient = new Map();
  for (const v of data ?? []) {
    const c = byClient.get(v.client_id) ?? { clientId: v.client_id, opens: 0, lastAt: v.created_at, listings: new Map() };
    c.opens += 1;
    const l = c.listings.get(v.listing_id) ?? { id: v.listing_id, title: v.listings?.title ?? 'A listing', opens: 0 };
    l.opens += 1;
    c.listings.set(v.listing_id, l);
    byClient.set(v.client_id, c);
  }
  return [...byClient.values()]
    .map((c) => ({ ...c, listings: [...c.listings.values()].sort((a, b) => b.opens - a.opens) }))
    .sort((a, b) => b.opens - a.opens || b.lastAt.localeCompare(a.lastAt))
    .slice(0, limit);
}

// Opens per match id, for the match cards: { [matchId]: { views, lastAt } }.
export async function viewsByMatch(matchIds) {
  if (!matchIds.length) return {};
  const { data, error } = await createAdminClient().from('share_links').select('match_id, views, last_viewed_at').in('match_id', matchIds);
  if (error) return {};
  return Object.fromEntries((data ?? []).filter((l) => l.views > 0).map((l) => [l.match_id, { views: l.views, lastAt: l.last_viewed_at }]));
}
