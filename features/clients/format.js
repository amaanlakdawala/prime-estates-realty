// Labels and messages shared by the clients pages (works in the browser and on the server).
import { formatPrice } from '@/lib/format';

export const STAGES = [
  { value: 'new', label: 'New', tone: 'bg-mist text-muted' },
  { value: 'contacted', label: 'Contacted', tone: 'bg-brand-light text-brand-dark' },
  { value: 'site_visit', label: 'Site visit', tone: 'bg-accent/20 text-ink' },
  { value: 'negotiation', label: 'Negotiation', tone: 'bg-accent/40 text-ink' },
  { value: 'won', label: 'Won', tone: 'bg-green-100 text-green-800' },
  { value: 'lost', label: 'Lost', tone: 'bg-red-50 text-red-800' },
];
export const stageOf = (v) => STAGES.find((s) => s.value === v) ?? STAGES[0];

export const SOURCE_LABELS = { website: 'Website', property: 'Property page', callback: 'Callback form', contact: 'Contact page', chat: 'AI chatbot', whatsapp: 'WhatsApp', call: 'AI call', manual: 'Added by team' };
export const sourceLabel = (s) => (s?.startsWith('portal:') ? s.slice(7) : SOURCE_LABELS[s] ?? s ?? '');

// India time, YYYY-MM-DD.
export const todayIST = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

// digits for wa.me: +919820012345 -> 919820012345
export const waNumber = (phone) => String(phone ?? '').replace(/\D/g, '').replace(/^0+/, '').replace(/^(\d{10})$/, '91$1');

// The WhatsApp message a consultant sends when sharing a matching listing (Hinglish, as brokers write).
export function shareMessage({ client, listing, firmName, link }) {
  const first = (client.name ?? '').trim().split(/\s+/)[0];
  return [
    `Namaste${first ? ` ${first} ji` : ''}, ${firmName} se.`,
    `Aapki requirement ke hisaab se ek property hai: ${listing.title}, ${listing.locality}. ${formatPrice(listing.price, listing.deal_type)}${listing.bhk ? `, ${listing.bhk} BHK` : ''}.`,
    link ? `Photos aur details: ${link}` : '',
    'Dekhna chahenge? Aapke time pe site visit arrange kar dete hain.',
  ].filter(Boolean).join('\n');
}

// "2 h ago", "yesterday", "3 days ago".
export function ago(iso) {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 2) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}

// ---- Deals, renewals, referrals ----

export const RENEWAL_STATUS = {
  '': ['Not contacted', 'bg-mist text-muted'],
  contacted: ['Contacted', 'bg-brand-light text-brand-dark'],
  renewing: ['Renewing', 'bg-green-100 text-green-800'],
  moving: ['Moving out', 'bg-accent/30 text-ink'],
  renewed: ['Renewed', 'bg-green-100 text-green-800'],
  closed: ['Closed', 'bg-mist text-muted'],
};
export const RENEWAL_WINDOW_DAYS = 60;   // reminders start 60 days before the agreement ends
export const RENEWAL_OVERDUE_DAYS = 45;  // and stay on the list 45 days after, until marked
export const REFERRAL_AFTER_DAYS = 3;    // ask for a referral 3 days after the deal (the client is still happy)
export const REFERRAL_UNTIL_DAYS = 60;

// YYYY-MM-DD helpers on plain dates (no time zones involved).
const toDate = (s) => new Date(`${s}T00:00:00Z`);
const toStr = (d) => d.toISOString().slice(0, 10);
export const addDays = (s, n) => { const d = toDate(s); d.setUTCDate(d.getUTCDate() + n); return toStr(d); };
export const daysBetween = (from, to) => Math.round((toDate(to) - toDate(from)) / 864e5);
// An 11-month agreement from 1 Feb ends on 31 Dec.
export function leaseEndOf(start, months) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start ?? '') || !(months > 0)) return null;
  const d = toDate(start);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + Number(months));
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  d.setUTCDate(d.getUTCDate() - 1);
  return toStr(d);
}
export const niceDate = (s) => (s ? toDate(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
export function whenText(days) {
  if (days === 0) return 'today';
  if (days > 0) return days === 1 ? 'tomorrow' : `in ${days} days`;
  return days === -1 ? 'yesterday' : `${-days} days ago`;
}

// "Rahul Mehta" → Rahul; "Mr. Shah" → Shah (titles skipped).
const firstName = (name) => (name ?? '').trim().split(/\s+/).filter((w) => !/^(mr|mrs|ms|miss|dr|shri|sri|smt)\.?$/i.test(w))[0] ?? '';
const hello = (name, firmName) => `Namaste${firstName(name) ? ` ${firstName(name)} ji` : ''}, ${firmName} se.`;

// Renewal reminders on WhatsApp, to the tenant or the landlord (Hinglish, as brokers write).
export function renewalMessage({ to, name, firmName, property, end }) {
  const where = property ? ` (${property})` : '';
  return to === 'landlord'
    ? [hello(name, firmName), `Aapke flat${where} ka rent agreement ${niceDate(end)} ko khatam ho raha hai.`,
      'Current tenant ke saath renew karna hai, ya naya tenant dhoondhna hai? Dono hum arrange kar denge, aap bas bata dijiye.'].join('\n')
    : [hello(name, firmName), `Aapka rent agreement${where} ${niceDate(end)} ko khatam ho raha hai.`,
      'Renew karna hai, ya naya ghar dekhna hai? Dono mein hum poori help kar denge, aap bas bata dijiye.'].join('\n');
}

export function referralMessage({ name, firmName }) {
  return [hello(name, firmName), 'Aapke saath kaam karke bahut accha laga. 🙏',
    'Agar aapke friends, family ya office mein kisi ko ghar lena, bechna ya rent pe chahiye, toh please hamara number share kar dijiye.',
    'Aapka reference hamare liye sabse bada support hai.'].join('\n');
}

export function reviewMessage({ name, firmName, link }) {
  return [hello(name, firmName), 'Aapke saath kaam karke bahut accha laga. 🙏',
    `Agar hamara kaam accha laga, toh 1 minute nikaal ke Google pe review de dijiye: ${link}`,
    'Isse naye clients ko hum pe bharosa karne mein bahut help milti hai.'].join('\n');
}
