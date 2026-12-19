'use server';

// Deals, renewals and referrals: the firm's buttons (client page, Renewals page, dashboard).
import { revalidatePath } from 'next/cache';
import { getAdminContext, isUuid } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { toIndianMobile } from '@/lib/voice';
import { whatsappLink } from '@/lib/format';
import { parseAmount } from './requirement';
import { addDays, leaseEndOf, niceDate, referralMessage, renewalMessage, reviewMessage, todayIST, waNumber } from './format';

const clip = (v, n) => (v ?? '').toString().trim().slice(0, n);
const run = (fn) => fn().catch((err) => ({ error: /deals|referred_by|google_review_url|schema cache/i.test(err.message) ? 'Renewals and referrals are being set up (run supabase/18_deals_and_share_links.sql).' : err.message }));
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s ?? '');
const refresh = (clientId) => {
  ['/admin/dashboard', '/admin/clients', '/admin/renewals'].forEach((p) => revalidatePath(p));
  if (clientId) revalidatePath(`/admin/clients/${clientId}`);
};

async function requireFirmRow() {
  const ctx = await getAdminContext();
  if (!ctx?.firm) throw new Error('Choose a firm first.');
  if (!ctx.isPlatformAdmin && !ctx.firm.active) throw new Error('Your account is paused.');
  const { data: firm } = await createAdminClient().from('firms').select('*').eq('id', ctx.firm.id).single();
  return { ctx, firm };
}
async function ownClient(db, firmId, clientId) {
  if (!isUuid(clientId)) throw new Error('Unknown client.');
  const { data } = await db.from('clients').select('*').eq('id', clientId).eq('firm_id', firmId).maybeSingle();
  if (!data) throw new Error('Unknown client.');
  return data;
}
async function ownDeal(db, firmId, dealId) {
  if (!isUuid(dealId)) throw new Error('Unknown deal.');
  const { data, error } = await db.from('deals').select('*, clients(*)').eq('id', dealId).eq('firm_id', firmId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data?.clients) throw new Error('This deal no longer exists.');
  return data;
}
const log = (db, firmId, clientId, kind, body) => db.from('client_activities').insert({ firm_id: firmId, client_id: clientId, kind, body: clip(body, 1000) });

// The deal fields from a form (client page "Record the deal", Renewals page "Add a rental").
function dealFields(formData) {
  const deal = formData.get('deal') === 'buy' ? 'buy' : 'rent';
  const closedOn = isDate(formData.get('closed_on')) ? formData.get('closed_on') : todayIST();
  const fields = {
    deal, closed_on: closedOn,
    property: clip(formData.get('property'), 200),
    amount: parseAmount(formData.get('amount')),
    commission: parseAmount(formData.get('commission')),
    notes: clip(formData.get('notes'), 500),
    listing_id: isUuid(formData.get('listing_id')) ? formData.get('listing_id') : null,
  };
  if (deal === 'rent') {
    const start = isDate(formData.get('lease_start')) ? formData.get('lease_start') : closedOn;
    const months = Math.min(120, Math.max(1, Number.parseInt(formData.get('lease_months'), 10) || 11));
    const landlordPhone = clip(formData.get('landlord_phone'), 20);
    if (landlordPhone && !toIndianMobile(landlordPhone)) throw new Error("Enter the landlord's 10-digit mobile number, or leave it empty.");
    Object.assign(fields, {
      lease_start: start, lease_months: months, lease_end: leaseEndOf(start, months),
      landlord_name: clip(formData.get('landlord_name'), 120), landlord_phone: toIndianMobile(landlordPhone) ?? '',
    });
  }
  return fields;
}

async function insertDeal(db, firm, client, fields, who, { markListing = false } = {}) {
  const { data, error } = await db.from('deals').insert({ firm_id: firm.id, client_id: client.id, ...fields }).select('id').single();
  if (error) throw new Error(error.message);
  // "Mark the listing as rented / sold": it leaves the website and stops matching.
  if (fields.listing_id && markListing) {
    await db.from('listings').update({ status: fields.deal === 'rent' ? 'rented' : 'sold' }).eq('id', fields.listing_id).eq('firm_id', firm.id);
  }
  if (client.stage !== 'won') await db.from('clients').update({ stage: 'won', updated_at: new Date().toISOString() }).eq('id', client.id);
  await db.from('client_matches').delete().eq('client_id', client.id).eq('status', 'new');
  const what = fields.deal === 'rent'
    ? `Rented${fields.property ? ` ${fields.property}` : ''}: agreement ${niceDate(fields.lease_start)} to ${niceDate(fields.lease_end)} (${fields.lease_months} months).`
    : `Bought${fields.property ? ` ${fields.property}` : ''}.`;
  await log(db, firm.id, client.id, 'deal', `${what}${who ? ` Recorded by ${who}.` : ''}`);
  return data.id;
}

// Client page: "Record the deal" (also shown when a client is moved to Won).
export async function addDeal(clientId, formData) {
  return run(async () => {
    const { ctx, firm } = await requireFirmRow();
    const db = createAdminClient();
    const client = await ownClient(db, firm.id, clientId);
    const fields = dealFields(formData);
    const id = await insertDeal(db, firm, client, fields, ctx.user.email, { markListing: formData.get('mark_listing') === 'on' });
    refresh(client.id);
    return { id };
  });
}

// Renewals page: "Add a rental" for a tenancy closed before Nexora, so its renewal is not missed.
export async function addRental(formData) {
  return run(async () => {
    const { ctx, firm } = await requireFirmRow();
    const db = createAdminClient();
    const phone = toIndianMobile(formData.get('tenant_phone'));
    if (!phone) throw new Error("Enter the tenant's 10-digit mobile number.");
    if (!isDate(formData.get('lease_start'))) throw new Error('Enter the date the agreement started.');
    let { data: client } = await db.from('clients').select('*').eq('firm_id', firm.id).eq('phone', phone).maybeSingle();
    if (!client) {
      const { data, error } = await db.from('clients').insert({
        firm_id: firm.id, phone, name: clip(formData.get('tenant_name'), 120), source: 'manual', stage: 'won',
      }).select('*').single();
      if (error) throw new Error(error.message);
      client = data;
    }
    formData.set('deal', 'rent');
    if (!isDate(formData.get('closed_on'))) formData.set('closed_on', formData.get('lease_start'));
    const fields = dealFields(formData);
    // A past tenancy: the referral moment has gone, so it does not show in "Ask for a referral".
    if (fields.closed_on < addDays(todayIST(), -30)) fields.referral_asked_at = new Date().toISOString();
    await insertDeal(db, firm, client, fields, ctx.user.email);
    refresh(client.id);
    return { success: true, endsOn: niceDate(fields.lease_end) };
  });
}

export async function deleteDeal(dealId) {
  return run(async () => {
    const { firm } = await requireFirmRow();
    const db = createAdminClient();
    const d = await ownDeal(db, firm.id, dealId);
    const { error } = await db.from('deals').delete().eq('id', d.id);
    if (error) throw new Error(error.message);
    await log(db, firm.id, d.client_id, 'deal', `Deal removed${d.property ? `: ${d.property}` : ''}.`);
    refresh(d.client_id);
    return { success: true };
  });
}

// A ready WhatsApp message: renewal to the tenant or landlord, or a referral / Google review request.
// Records that it was sent, so the reminder moves on.
export async function dealWhatsApp(dealId, kind) {
  return run(async () => {
    const { firm } = await requireFirmRow();
    const db = createAdminClient();
    const d = await ownDeal(db, firm.id, dealId);
    const now = new Date().toISOString();
    let phone, text, update = {}, note;
    if (kind === 'tenant' || kind === 'landlord') {
      phone = kind === 'tenant' ? d.clients.phone : d.landlord_phone;
      if (!phone) throw new Error("Add the landlord's number to this rental first.");
      text = renewalMessage({ to: kind, name: kind === 'tenant' ? d.clients.name : d.landlord_name, firmName: firm.name, property: d.property, end: d.lease_end });
      update = { renewal_contacted_at: now, ...(d.renewal_status === '' && { renewal_status: 'contacted' }) };
      note = `Renewal reminder sent to the ${kind}${kind === 'landlord' && d.landlord_name ? ` (${d.landlord_name})` : ''}.`;
    } else if (kind === 'referral') {
      phone = d.clients.phone;
      text = referralMessage({ name: d.clients.name, firmName: firm.name });
      update = { referral_asked_at: now };
      note = 'Asked for a referral.';
    } else if (kind === 'review') {
      if (!/^https:\/\//.test(firm.google_review_url ?? '')) throw new Error('Add your Google review link on the Renewals page first.');
      phone = d.clients.phone;
      text = reviewMessage({ name: d.clients.name, firmName: firm.name, link: firm.google_review_url });
      update = { review_asked_at: now };
      note = 'Asked for a Google review.';
    } else throw new Error('Unknown message.');
    await db.from('deals').update(update).eq('id', d.id);
    await log(db, firm.id, d.client_id, 'share', note);
    refresh(d.client_id);
    return { url: whatsappLink(waNumber(phone), text) };
  });
}

// "Renewing" / "Moving out" / "Closed". Moving out: the tenant needs a new home, so they go back to New with a
// follow-up today (and the matching starts again); the landlord's flat is free to list again.
export async function setRenewalStatus(dealId, status) {
  return run(async () => {
    if (!['', 'contacted', 'renewing', 'moving', 'closed'].includes(status)) throw new Error('Unknown status.');
    const { firm } = await requireFirmRow();
    const db = createAdminClient();
    const d = await ownDeal(db, firm.id, dealId);
    await db.from('deals').update({ renewal_status: status }).eq('id', d.id);
    if (status === 'moving') {
      await db.from('clients').update({ stage: 'new', next_follow_up: todayIST(), updated_at: new Date().toISOString(), last_activity_at: new Date().toISOString() }).eq('id', d.client_id);
      await log(db, firm.id, d.client_id, 'stage', `Moving out when the agreement ends (${niceDate(d.lease_end)}): needs a new home. Back to New, follow-up today.`);
    } else if (status) {
      await log(db, firm.id, d.client_id, 'note', status === 'renewing' ? 'Tenant wants to renew the agreement.' : 'Renewal closed.');
    }
    refresh(d.client_id);
    return { success: true };
  });
}

// "Renewed": a new agreement from the day after the old one ends (or the date given), same tenant and landlord.
export async function renewDeal(dealId, formData) {
  return run(async () => {
    const { ctx, firm } = await requireFirmRow();
    const db = createAdminClient();
    const d = await ownDeal(db, firm.id, dealId);
    const start = isDate(formData.get('lease_start')) ? formData.get('lease_start') : addDays(d.lease_end, 1);
    const months = Math.min(120, Math.max(1, Number.parseInt(formData.get('lease_months'), 10) || d.lease_months || 11));
    const fields = {
      deal: 'rent', property: d.property, listing_id: d.listing_id, closed_on: todayIST(),
      amount: parseAmount(formData.get('amount')) ?? d.amount, commission: parseAmount(formData.get('commission')),
      lease_start: start, lease_months: months, lease_end: leaseEndOf(start, months),
      landlord_name: d.landlord_name, landlord_phone: d.landlord_phone, renewed_from: d.id,
      referral_asked_at: d.referral_asked_at, review_asked_at: d.review_asked_at,
    };
    await insertDeal(db, firm, d.clients, fields, ctx.user.email);
    await db.from('deals').update({ renewal_status: 'renewed' }).eq('id', d.id);
    refresh(d.client_id);
    return { success: true, endsOn: niceDate(fields.lease_end) };
  });
}

// Client page: "Referred by" (the referrer's mobile number; empty clears it).
export async function setReferrer(clientId, phoneInput) {
  return run(async () => {
    const { firm } = await requireFirmRow();
    const db = createAdminClient();
    const client = await ownClient(db, firm.id, clientId);
    if (!clip(phoneInput, 20)) {
      await db.from('clients').update({ referred_by: null }).eq('id', client.id).throwOnError();
      refresh(client.id);
      return { success: true };
    }
    const phone = toIndianMobile(phoneInput);
    if (!phone) throw new Error('Enter the 10-digit mobile number of the person who referred them.');
    let { data: referrer } = await db.from('clients').select('id, name, phone').eq('firm_id', firm.id).eq('phone', phone).maybeSingle();
    if (referrer?.id === client.id) throw new Error('A client cannot refer themselves.');
    if (!referrer) {
      // Not a client yet (a friend, an old customer): add them, so their referrals are counted.
      const { data, error } = await db.from('clients').insert({ firm_id: firm.id, phone, source: 'manual', stage: 'won', notes: 'Added as a referrer.' }).select('id, name, phone').single();
      if (error) throw new Error(error.message);
      referrer = data;
    }
    const { error } = await db.from('clients').update({ referred_by: referrer.id }).eq('id', client.id);
    if (error) throw new Error(error.message);
    await log(db, firm.id, client.id, 'note', `Referred by ${referrer.name || referrer.phone}.`);
    await log(db, firm.id, referrer.id, 'note', `Referred ${client.name || client.phone}.`);
    refresh(client.id);
    revalidatePath(`/admin/clients/${referrer.id}`);
    return { success: true };
  });
}

// Renewals page: the firm's Google "write a review" link (Google Business Profile → Ask for reviews).
export async function saveReviewLink(url) {
  return run(async () => {
    const { firm } = await requireFirmRow();
    const value = clip(url, 300);
    if (value && !/^https:\/\/\S+$/.test(value)) throw new Error('Paste the full link, starting with https://');
    const { error } = await createAdminClient().from('firms').update({ google_review_url: value }).eq('id', firm.id);
    if (error) throw new Error(error.message);
    refresh();
    return { success: true };
  });
}
