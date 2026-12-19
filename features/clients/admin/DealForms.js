'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { addDeal, addRental, dealWhatsApp, deleteDeal, renewDeal, saveReviewLink, setReferrer, setRenewalStatus } from '../deal-actions';
import { leaseEndOf, niceDate, todayIST } from '../format';

function useAction() {
  const router = useRouter();
  const [message, setMessage] = useState(null);
  const [pending, startTransition] = useTransition();
  const act = (fn, ok) => {
    setMessage(null);
    startTransition(async () => {
      const r = await fn();
      if (r?.error) setMessage({ error: true, text: r.error });
      else { setMessage(ok ? { text: typeof ok === 'function' ? ok(r) : ok } : null); router.refresh(); }
    });
  };
  // Open WhatsApp from the click itself (a window opened after an await is often blocked), then fill in the link.
  const whatsapp = (fn) => {
    const win = window.open('about:blank', '_blank');
    setMessage(null);
    startTransition(async () => {
      const r = await fn();
      if (r?.error) { win?.close(); setMessage({ error: true, text: r.error }); return; }
      if (win) win.location.href = r.url; else window.location.href = r.url;
      router.refresh();
    });
  };
  const note = message && <span className={`text-sm ${message.error ? 'text-red-700' : 'text-brand-dark'}`} role="status">{message.text}</span>;
  return { act, whatsapp, pending, note };
}

// Rental fields shared by "Record the deal" and "Add a rental": agreement start, months, the end it gives, landlord.
function RentalFields({ start, setStart, months, setMonths }) {
  const end = leaseEndOf(start, Number(months));
  return (
    <>
      <label className="block"><span className="field-label">Agreement starts</span>
        <input name="lease_start" type="date" value={start} onChange={(e) => setStart(e.target.value)} className="field" required /></label>
      <label className="block"><span className="field-label">Months</span>
        <input name="lease_months" type="number" min="1" max="120" value={months} onChange={(e) => setMonths(e.target.value)} className="field" />
        <span className="mt-1 block text-sm text-muted">{end ? `Ends ${niceDate(end)}. You are reminded 60 days before.` : 'Usually 11 months.'}</span></label>
      <label className="block"><span className="field-label">Landlord's name</span><input name="landlord_name" className="field" placeholder="Mr. Shah" /></label>
      <label className="block"><span className="field-label">Landlord's mobile</span><input name="landlord_phone" type="tel" className="field" placeholder="98200 12345" />
        <span className="mt-1 block text-sm text-muted">So you can remind the landlord too: renew, or find a new tenant.</span></label>
    </>
  );
}

// Client page: "Record the deal". listings: [{ id, title }] the client was matched with (to pick the property).
export function DealForm({ clientId, listings = [], defaultDeal = 'rent', startOpen = false }) {
  const { act, pending, note } = useAction();
  const [open, setOpen] = useState(startOpen);
  const [deal, setDeal] = useState(defaultDeal === 'buy' ? 'buy' : 'rent');
  const [start, setStart] = useState(todayIST());
  const [months, setMonths] = useState('11');
  const [listingId, setListingId] = useState('');
  if (!open) return <button type="button" className="btn-outline py-1.5 text-sm" onClick={() => setOpen(true)}>Record a deal</button>;
  return (
    <form onSubmit={(e) => { e.preventDefault(); const data = new FormData(e.currentTarget); act(() => addDeal(clientId, data), () => { setOpen(false); return 'Deal saved.'; }); }}
      className="grid gap-4 sm:grid-cols-2">
      <label className="block"><span className="field-label">Deal</span>
        <select name="deal" value={deal} onChange={(e) => setDeal(e.target.value)} className="field"><option value="rent">Rented</option><option value="buy">Bought</option></select></label>
      <label className="block"><span className="field-label">Closed on</span><input name="closed_on" type="date" defaultValue={todayIST()} className="field" /></label>
      {listings.length > 0 && (
        <label className="block sm:col-span-2"><span className="field-label">Which listing</span>
          <select name="listing_id" value={listingId} onChange={(e) => setListingId(e.target.value)} className="field">
            <option value="">Not one of my listings</option>
            {listings.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}
          </select></label>
      )}
      <label className="block sm:col-span-2"><span className="field-label">Property</span>
        <input name="property" className="field" placeholder="2 BHK, Hiranandani Gardens, Powai"
          key={listingId} defaultValue={listings.find((l) => l.id === listingId)?.title ?? ''} /></label>
      <label className="block"><span className="field-label">{deal === 'rent' ? 'Monthly rent' : 'Price'}</span><input name="amount" className="field" placeholder={deal === 'rent' ? '55k' : '1.4 cr'} /></label>
      <label className="block"><span className="field-label">Your commission</span><input name="commission" className="field" placeholder="optional" /></label>
      {deal === 'rent' && <RentalFields start={start} setStart={setStart} months={months} setMonths={setMonths} />}
      {listingId && <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="mark_listing" defaultChecked /> Mark the listing as {deal === 'rent' ? 'rented' : 'sold'} (it leaves the website)</label>}
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <button type="submit" className="btn-primary" disabled={pending}>{pending ? 'Saving…' : 'Save deal'}</button>
        <button type="button" className="btn-outline" onClick={() => setOpen(false)}>Cancel</button>
        {note}
      </div>
    </form>
  );
}

// Renewals page: a tenancy closed before Nexora, so its renewal is not missed.
export function AddRentalForm() {
  const { act, pending, note } = useAction();
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState('');
  const [months, setMonths] = useState('11');
  if (!open) return <button type="button" className="btn-primary" onClick={() => setOpen(true)}>Add a rental</button>;
  return (
    <form onSubmit={(e) => { e.preventDefault(); const form = e.currentTarget; const data = new FormData(form); act(() => addRental(data), (r) => { form.reset(); setStart(''); return `Saved. Agreement ends ${r.endsOn}.`; }); }}
      className="grid w-full gap-4 rounded-xl border border-line bg-white p-5 sm:grid-cols-2">
      <p className="text-sm text-muted sm:col-span-2">Add the rentals you closed earlier, so you are reminded before each agreement ends. Add one, save, add the next.</p>
      <label className="block"><span className="field-label">Tenant's name</span><input name="tenant_name" className="field" placeholder="Rahul Mehta" /></label>
      <label className="block"><span className="field-label">Tenant's mobile</span><input name="tenant_phone" type="tel" className="field" required placeholder="98200 12345" /></label>
      <label className="block sm:col-span-2"><span className="field-label">Property</span><input name="property" className="field" placeholder="2 BHK, Hiranandani Gardens, Powai" /></label>
      <label className="block"><span className="field-label">Monthly rent</span><input name="amount" className="field" placeholder="55k" /></label>
      <label className="block"><span className="field-label">Your commission</span><input name="commission" className="field" placeholder="optional" /></label>
      <RentalFields start={start} setStart={setStart} months={months} setMonths={setMonths} />
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <button type="submit" className="btn-primary" disabled={pending}>{pending ? 'Saving…' : 'Save rental'}</button>
        <button type="button" className="btn-outline" onClick={() => setOpen(false)}>Close</button>
        {note}
      </div>
    </form>
  );
}

// A rental coming up for renewal: message tenant / landlord, then mark what they decided.
export function RenewalActions({ deal }) {
  const { act, whatsapp, pending, note } = useAction();
  const [renewing, setRenewing] = useState(false);
  const status = deal.renewal_status;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={pending} onClick={() => whatsapp(() => dealWhatsApp(deal.id, 'tenant'))} className="btn-whatsapp py-1.5 text-sm">WhatsApp tenant</button>
        {deal.landlord_phone && <button type="button" disabled={pending} onClick={() => whatsapp(() => dealWhatsApp(deal.id, 'landlord'))} className="btn-whatsapp py-1.5 text-sm">WhatsApp landlord</button>}
        {status !== 'renewing' && <button type="button" disabled={pending} onClick={() => act(() => setRenewalStatus(deal.id, 'renewing'))} className="btn-outline py-1.5 text-sm">Renewing</button>}
        <button type="button" disabled={pending} onClick={() => setRenewing((v) => !v)} className="btn-outline py-1.5 text-sm">Renewed</button>
        {status !== 'moving' && <button type="button" disabled={pending} onClick={() => act(() => setRenewalStatus(deal.id, 'moving'), 'The tenant is back in New: find them a new home.')} className="btn-outline py-1.5 text-sm">Moving out</button>}
        <button type="button" disabled={pending} onClick={() => act(() => setRenewalStatus(deal.id, 'closed'))} className="text-sm font-medium text-muted underline">Close</button>
        {note}
      </div>
      {renewing && (
        <form onSubmit={(e) => { e.preventDefault(); const data = new FormData(e.currentTarget); act(() => renewDeal(deal.id, data), (r) => { setRenewing(false); return `Renewed. The new agreement ends ${r.endsOn}.`; }); }}
          className="flex flex-wrap items-end gap-3 rounded-lg bg-mist p-3">
          <label className="block"><span className="field-label">New agreement from</span><input name="lease_start" type="date" defaultValue={deal.nextStart} className="field py-1.5" /></label>
          <label className="block w-24"><span className="field-label">Months</span><input name="lease_months" type="number" min="1" max="120" defaultValue={deal.lease_months ?? 11} className="field py-1.5" /></label>
          <label className="block w-32"><span className="field-label">New rent</span><input name="amount" className="field py-1.5" placeholder="same" /></label>
          <label className="block w-32"><span className="field-label">Commission</span><input name="commission" className="field py-1.5" placeholder="optional" /></label>
          <button type="submit" className="btn-primary py-2" disabled={pending}>Save renewal</button>
        </form>
      )}
    </div>
  );
}

// After a deal: ask for a referral, and a Google review when the firm has added its review link.
export function ReferralActions({ deal, hasReviewLink }) {
  const { whatsapp, pending, note } = useAction();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" disabled={pending} onClick={() => whatsapp(() => dealWhatsApp(deal.id, 'referral'))} className="btn-whatsapp py-1.5 text-sm">
        {deal.referral_asked_at ? 'Ask for a referral again' : 'Ask for a referral'}
      </button>
      {hasReviewLink && (
        <button type="button" disabled={pending} onClick={() => whatsapp(() => dealWhatsApp(deal.id, 'review'))} className="btn-outline py-1.5 text-sm">
          {deal.review_asked_at ? 'Ask for a review again' : 'Ask for a Google review'}
        </button>
      )}
      {note}
    </div>
  );
}

export function DeleteDealButton({ dealId }) {
  const { act, pending, note } = useAction();
  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" disabled={pending} className="text-xs font-medium text-muted underline"
        onClick={() => { if (window.confirm('Remove this deal? Its renewal reminder goes too.')) act(() => deleteDeal(dealId)); }}>Remove</button>
      {note}
    </span>
  );
}

// Client page: who referred this client (their mobile number).
export function ReferrerForm({ clientId, referrer }) {
  const { act, pending, note } = useAction();
  const [editing, setEditing] = useState(false);
  if (!editing) {
    return (
      <p className="text-sm">
        {referrer ? <>Referred by <a href={`/admin/clients/${referrer.id}`} className="font-semibold text-brand hover:underline">{referrer.name || referrer.phone}</a></> : <span className="text-muted">Not referred by anyone.</span>}{' '}
        <button type="button" className="font-medium text-brand underline" onClick={() => setEditing(true)}>{referrer ? 'Change' : 'Add who referred them'}</button>
      </p>
    );
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); const phone = new FormData(e.currentTarget).get('phone'); act(() => setReferrer(clientId, phone), () => { setEditing(false); return 'Saved.'; }); }}
      className="flex flex-wrap items-end gap-2">
      <label className="block"><span className="field-label">Referred by (mobile)</span><input name="phone" type="tel" defaultValue={referrer?.phone ?? ''} className="field py-1.5" placeholder="98200 12345" /></label>
      <button type="submit" className="btn-outline py-2 text-sm" disabled={pending}>Save</button>
      <button type="button" className="text-sm text-muted underline" onClick={() => setEditing(false)}>Cancel</button>
      {note}
      <span className="block w-full text-xs text-muted">Leave empty and save to clear. Someone new is added as a client, so their referrals count.</span>
    </form>
  );
}

// Renewals page: the firm's Google review link, used in "Ask for a Google review".
export function ReviewLinkForm({ url }) {
  const { act, pending, note } = useAction();
  return (
    <form onSubmit={(e) => { e.preventDefault(); const v = new FormData(e.currentTarget).get('url'); act(() => saveReviewLink(v), 'Saved.'); }} className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <input name="url" type="url" defaultValue={url} className="field min-w-0 flex-1" placeholder="https://g.page/r/…/review" />
        <button type="submit" className="btn-outline" disabled={pending}>Save</button>
      </div>
      <p className="text-sm text-muted">Find it in Google Business Profile → <b>Ask for reviews</b> (or "Get more reviews") → copy the link. {note}</p>
    </form>
  );
}
