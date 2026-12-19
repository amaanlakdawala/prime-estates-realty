// Daily match alert: each morning a firm gets one message with its new matches (a listing that fits a client's
// requirement) and the follow-ups due today. Server only.
// Email through Brevo (BREVO_API_KEY; sender ALERT_FROM_EMAIL, verified in Brevo). WhatsApp through the platform's
// own WhatsApp Business number once Meta approves a template (WHATSAPP_ALERT_TEMPLATE, WHATSAPP_ALERT_NUMBER_ID).
import { createAdminClient } from '@/lib/supabase/admin';
import { formatPrice } from '@/lib/format';
import { refreshClients } from './sync';
import { describeRequirement } from './requirement';
import { niceDate, todayIST, waNumber, whenText } from './format';
import { hotClients } from './share-links';
import { renewalsDue } from './deals';

const SITE = process.env.NEXT_PUBLIC_SITE_URL || 'https://nexorautomate.netlify.app';
const ACTIVE = ['new', 'contacted', 'site_visit', 'negotiation'];
const SEND_FROM_HOUR = 9;      // IST: the morning run starts at 9
const TIME_BUDGET_MS = 18000;  // one ping stays inside the function time limit; later pings carry on
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export const alertEmailOf = (firm) => (firm.match_alert_email || firm.email || '').trim();

// What today's alert says: matches made since the last alert (or the last day), follow-ups due or overdue.
export async function buildDigest(firm) {
  const db = createAdminClient();
  const today = todayIST();
  const since = firm.match_alert_sent_on ? `${firm.match_alert_sent_on}T03:30:00Z` : new Date(Date.now() - 864e5).toISOString();
  const [{ data: matches }, { count: openMatches }, { data: due }, hot, renewals] = await Promise.all([
    db.from('client_matches').select('score, reasons, created_at, clients(id, name, phone, req_deal, req_type, req_bhk_min, req_bhk_max, req_budget_min, req_budget_max, req_areas), listings(id, title, locality, price, deal_type)')
      .eq('firm_id', firm.id).eq('status', 'new').gte('created_at', since).order('score', { ascending: false }).limit(10),
    db.from('client_matches').select('id', { count: 'exact', head: true }).eq('firm_id', firm.id).eq('status', 'new'),
    db.from('clients').select('id, name, phone, next_follow_up, stage').eq('firm_id', firm.id).in('stage', ACTIVE)
      .lte('next_follow_up', today).order('next_follow_up').limit(10),
    hotClients(firm.id, { hours: 24, limit: 10 }),
    renewalsDue(firm.id, { days: 30, limit: 10 }),
  ]);
  // Names for the clients who opened shared listings since yesterday.
  const hotIds = hot.map((h) => h.clientId);
  const { data: hotPeople } = hotIds.length ? await db.from('clients').select('id, name, phone').in('id', hotIds) : { data: [] };
  return {
    firm, today,
    matches: (matches ?? []).filter((m) => m.clients && m.listings),
    openMatches: openMatches ?? 0,
    due: due ?? [],
    hot: hot.map((h) => ({ ...h, client: (hotPeople ?? []).find((c) => c.id === h.clientId) })).filter((h) => h.client),
    // Agreements ending in 30 days that nobody has acted on yet, and ones already ended.
    renewals: renewals.deals.filter((d) => d.renewal_status === '' || d.daysLeft < 0),
  };
}

const worthSending = (d) => d.matches.length > 0 || d.due.length > 0 || d.hot.length > 0 || d.renewals.length > 0;

export function renderEmail(d) {
  const { firm } = d;
  const row = (left, right, href) => `<tr><td style="padding:10px 0;border-bottom:1px solid #E4E8E5"><a href="${href}" style="color:#1F2A2E;text-decoration:none">${left}</a></td><td style="padding:10px 0;border-bottom:1px solid #E4E8E5;text-align:right;white-space:nowrap;color:#0F5C5A;font-weight:700">${right}</td></tr>`;
  const matchRows = d.matches.map((m) => row(
    `<b>${esc(m.clients.name || m.clients.phone)}</b> <span style="color:#6B7A7C">wants ${esc(describeRequirement(m.clients))}</span><br>→ ${esc(m.listings.title)} · ${esc(m.listings.locality)} · ${esc(formatPrice(m.listings.price, m.listings.deal_type))}<br><span style="color:#6B7A7C;font-size:13px">${esc((m.reasons ?? []).join(' · '))}</span>`,
    `${m.score}% fit`, `${SITE}/admin/clients/${m.clients.id}`)).join('');
  const dueRows = d.due.map((c) => row(`<b>${esc(c.name || c.phone)}</b>`, c.next_follow_up < d.today ? '<span style="color:#C2410C">Overdue</span>' : 'Today', `${SITE}/admin/clients/${c.id}`)).join('');
  const hotRows = d.hot.map((h) => row(`<b>${esc(h.client.name || h.client.phone)}</b> <span style="color:#6B7A7C">opened ${esc(h.listings.map((l) => l.title).join(', '))}</span>`, `${h.opens}×`, `${SITE}/admin/clients/${h.clientId}`)).join('');
  const renewalRows = d.renewals.map((r) => row(`<b>${esc(r.clients.name || r.clients.phone)}</b> <span style="color:#6B7A7C">${esc(r.property || 'rental')} · agreement ${r.daysLeft < 0 ? 'ended' : 'ends'} ${niceDate(r.lease_end)}</span>`, r.daysLeft < 0 ? '<span style="color:#C2410C">Ended</span>' : esc(whenText(r.daysLeft)), `${SITE}/admin/renewals`)).join('');
  const subject = [
    d.hot.length && `${d.hot.length} client${d.hot.length === 1 ? '' : 's'} opened your listings`,
    d.matches.length && `${d.matches.length} new match${d.matches.length === 1 ? '' : 'es'}`,
    d.due.length && `${d.due.length} follow-up${d.due.length === 1 ? '' : 's'} due`,
    d.renewals.length && `${d.renewals.length} renewal${d.renewals.length === 1 ? '' : 's'}`,
  ].filter(Boolean).join(' · ');
  const box = (title, rows, extra = '') => `<div style="background:#fff;border:1px solid #DCE3DF;border-radius:16px;padding:8px 20px;margin-bottom:16px"><h2 style="font-size:17px;margin:12px 0 4px">${title}</h2><table style="width:100%;border-collapse:collapse;font-size:15px">${rows}</table>${extra}</div>`;
  const html = `<!doctype html><html><body style="margin:0;background:#F6F4EE;font-family:Arial,Helvetica,sans-serif;color:#1F2A2E">
<div style="max-width:600px;margin:0 auto;padding:24px">
  <p style="margin:0;color:#E59B1A;font-size:12px;font-weight:700;letter-spacing:2px">GOOD MORNING · ${esc(firm.name.toUpperCase())}</p>
  <h1 style="margin:8px 0 4px;font-size:26px">${esc(subject)}</h1>
  <p style="margin:0 0 20px;color:#6B7A7C">Who to call first today, listings that fit your clients, and agreements coming up for renewal.</p>
  ${d.hot.length ? box('🔥 Call them first: opened your listings since yesterday', hotRows) : ''}
  ${d.matches.length ? `<div style="background:#fff;border:1px solid #DCE3DF;border-radius:16px;padding:8px 20px;margin-bottom:16px"><h2 style="font-size:17px;margin:12px 0 4px">New matches</h2><table style="width:100%;border-collapse:collapse;font-size:15px">${matchRows}</table>${d.openMatches > d.matches.length ? `<p style="color:#6B7A7C;font-size:13px">${d.openMatches} open matches in all.</p>` : ''}</div>` : ''}
  ${d.due.length ? `<div style="background:#fff;border:1px solid #DCE3DF;border-radius:16px;padding:8px 20px;margin-bottom:16px"><h2 style="font-size:17px;margin:12px 0 4px">Follow-ups due</h2><table style="width:100%;border-collapse:collapse;font-size:15px">${dueRows}</table></div>` : ''}
  ${d.renewals.length ? box('Rental agreements ending', renewalRows, '<p style="color:#6B7A7C;font-size:13px">Message the tenant and the landlord: renew, or a new home and a new tenant.</p>') : ''}
  <p style="text-align:center;margin:24px 0"><a href="${SITE}/admin/dashboard" style="background:#0F5C5A;color:#fff;text-decoration:none;font-weight:700;padding:14px 28px;border-radius:999px;display:inline-block">Open your dashboard</a></p>
  <p style="color:#6B7A7C;font-size:12px;text-align:center">Sent every morning by Nexora. Switch it off or change the address in Admin → Firm profile.</p>
</div></body></html>`;
  return { subject: `${firm.name}: ${subject}`, html };
}

async function sendEmail(to, { subject, html }) {
  const key = process.env.BREVO_API_KEY, from = process.env.ALERT_FROM_EMAIL;
  if (!key || !from) throw new Error('Email is not set up (BREVO_API_KEY and ALERT_FROM_EMAIL).');
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': key, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ sender: { email: from, name: process.env.ALERT_FROM_NAME || 'Nexora' }, to: [{ email: to }], subject, htmlContent: html }),
  });
  if (!res.ok) throw new Error(`Email not sent (HTTP ${res.status}): ${(await res.text()).slice(0, 200)}`);
}

// WhatsApp needs a Meta-approved template with 4 variables: firm name, new matches, follow-ups due, dashboard link.
async function sendWhatsApp(firm, d) {
  const template = process.env.WHATSAPP_ALERT_TEMPLATE, numberId = process.env.WHATSAPP_ALERT_NUMBER_ID, token = process.env.WHATSAPP_ACCESS_TOKEN;
  const to = waNumber(firm.whatsapp || firm.phone);
  if (!template || !numberId || !token || to.length < 11) return false;
  const res = await fetch(`https://graph.facebook.com/${process.env.WHATSAPP_API_VERSION || 'v23.0'}/${numberId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp', to, type: 'template',
      template: { name: template, language: { code: process.env.WHATSAPP_ALERT_LANGUAGE || 'en' }, components: [{ type: 'body', parameters: [
        firm.name, String(d.matches.length), String(d.due.length), `${SITE}/admin/dashboard`,
      ].map((text) => ({ type: 'text', text })) }] },
    }),
  });
  if (!res.ok) throw new Error(`WhatsApp alert not sent (HTTP ${res.status})`);
  return true;
}

// One firm: refresh its clients and matches, then send if there is anything to say. Returns what happened.
export async function alertFirm(firm, { to = null, markSent = true } = {}) {
  await refreshClients(firm);
  const d = await buildDigest(firm);
  const db = createAdminClient();
  const done = (result) => (markSent ? db.from('firms').update({ match_alert_sent_on: d.today }).eq('id', firm.id).then(() => result) : result);
  if (!worthSending(d)) return done({ firm: firm.slug, sent: false, reason: 'nothing new today' });
  const email = to ?? alertEmailOf(firm);
  const channels = [];
  if (email) { await sendEmail(email, renderEmail(d)); channels.push('email'); }
  if (!to && await sendWhatsApp(firm, d).catch(() => false)) channels.push('whatsapp');
  if (!channels.length) return done({ firm: firm.slug, sent: false, reason: 'no email address or WhatsApp set up' });
  return done({ firm: firm.slug, sent: true, channels, matches: d.matches.length, due: d.due.length });
}

// The morning run (one ping): every active firm with alerts on and not yet handled today, until the time budget.
export async function runDailyAlerts() {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Asia/Kolkata' }).format(new Date()));
  if (hour < SEND_FROM_HOUR) return { done: 'too early' };
  const today = todayIST(), started = Date.now();
  const { data: firms } = await createAdminClient().from('firms').select('*').eq('active', true).eq('match_alerts_enabled', true)
    .or(`match_alert_sent_on.is.null,match_alert_sent_on.lt.${today}`).limit(200);
  const results = [];
  for (const firm of firms ?? []) {
    if (Date.now() - started > TIME_BUDGET_MS) { results.push({ more: 'left for the next ping' }); break; }
    try { results.push(await alertFirm(firm)); } catch (err) { results.push({ firm: firm.slug, error: err.message }); }
  }
  return { done: 'ok', results };
}
