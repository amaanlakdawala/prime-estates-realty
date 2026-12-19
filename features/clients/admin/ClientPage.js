import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireFirm, isUuid } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { formatDateTime, whatsappLink } from '@/lib/format';
import { describeRequirement } from '../requirement';
import { sourceLabel, stageOf, waNumber } from '../format';
import { runMatching } from '../sync';
import { firmRow, loadMatches } from './data';
import { NoteForm, RequirementForm, StageControl } from './ClientForms';
import MatchCard from './MatchCard';
import { dealsOfClient, referralsOf } from '../deals';
import { hotClients } from '../share-links';
import { RENEWAL_STATUS, ago, daysBetween, niceDate, todayIST, whenText } from '../format';
import { formatPrice } from '@/lib/format';
import { DealForm, DeleteDealButton, ReferralActions, ReferrerForm } from './DealForms';

const KIND = { enquiry: 'Enquiry', call: 'AI call', stage: 'Stage', note: 'Note', share: 'Shared', follow_up: 'Follow-up', view: 'Opened a listing', deal: 'Deal' };

// One client: contact, stage and follow-up, requirement, matching listings, history.
export default async function ClientPage({ params }) {
  const { id } = await params;
  const ctx = await requireFirm();
  if (!ctx) return null;
  if (!isUuid(id)) notFound();
  const firm = await firmRow(ctx.firm.id);
  const db = createAdminClient();
  const { data: client } = await db.from('clients').select('*').eq('id', id).eq('firm_id', firm.id).maybeSingle();
  if (!client) notFound();
  await runMatching(firm, { clientId: client.id }).catch(() => null);

  const [{ matches }, { data: history }, deals, refs, [hot]] = await Promise.all([
    loadMatches(firm.id, (q) => q.eq('client_id', client.id).neq('status', 'dismissed'), 30),
    db.from('client_activities').select('*').eq('client_id', client.id).order('created_at', { ascending: false }).limit(100),
    dealsOfClient(firm.id, client.id),
    referralsOf(firm.id, client.id),
    hotClients(firm.id, { clientId: client.id }),
  ]);
  const stage = stageOf(client.stage);
  const today = todayIST();
  const dealsReady = !deals.error; // supabase/18 run
  const hasReviewLink = /^https:///.test(firm.google_review_url ?? '');
  // Listings this client was matched with, to pick from when recording the deal.
  const dealListings = matches.map((m) => ({ id: m.listing.id, title: `${m.listing.title}, ${m.listing.locality}` }));

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/clients" className="text-sm font-medium text-brand hover:underline">← All clients</Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold">{client.name || client.phone}</h1>
          <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${stage.tone}`}>{stage.label}</span>
          {hot && <span className="rounded-full bg-orange-100 px-2.5 py-1 text-xs font-semibold text-orange-800">🔥 Opened your listings {hot.opens}× in 3 days · last {ago(hot.lastAt)}</span>}
        </div>
        <p className="mt-1 text-sm text-muted">{client.phone} · came from {sourceLabel(client.source)} · since {formatDateTime(client.created_at)}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <a href={`tel:${client.phone}`} className="btn-outline py-2">Call</a>
          <a href={whatsappLink(waNumber(client.phone), `Namaste${client.name ? ` ${client.name.split(' ')[0]} ji` : ''}, ${firm.name} se.`)} target="_blank" rel="noopener noreferrer" className="btn-whatsapp py-2">WhatsApp</a>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <div className="space-y-6">
          <section className="rounded-xl border border-line bg-white p-5 sm:p-6">
            <h2 className="text-lg font-semibold">Matching listings <span className="text-base font-normal text-muted">({matches.length})</span></h2>
            <p className="mt-1 text-sm text-muted">Wants: {describeRequirement(client)}</p>
            {!matches.length ? <p className="mt-4 text-sm text-muted">No listing fits yet. New listings are checked against this requirement automatically.</p>
              : <div className="mt-4 space-y-3">{matches.map((m) => <MatchCard key={m.id} m={m} show="listing" canCall={firm.ai_calls_enabled} />)}</div>}
          </section>
          <section className="rounded-xl border border-line bg-white p-5 sm:p-6">
            <h2 className="text-lg font-semibold">Requirement</h2>
            <div className="mt-4"><RequirementForm client={client} /></div>
          </section>
        </div>

        <div className="space-y-6">
          <section className="rounded-xl border border-line bg-white p-5 sm:p-6">
            <h2 className="text-lg font-semibold">Stage and follow-up</h2>
            <div className="mt-4"><StageControl clientId={client.id} stage={client.stage} followUp={client.next_follow_up} /></div>
          </section>
          {dealsReady && (
            <section className={`rounded-xl border bg-white p-5 sm:p-6 ${client.stage === 'won' && !deals.deals.length ? 'border-brand' : 'border-line'}`}>
              <h2 className="text-lg font-semibold">Deals and referrals</h2>
              {client.stage === 'won' && !deals.deals.length && <p className="mt-1 text-sm text-brand-dark">Won! Record the deal: for a rental you are reminded before the agreement ends, and you are prompted to ask for a referral.</p>}
              {deals.deals.length > 0 && (
                <ul className="mt-4 space-y-3">
                  {deals.deals.map((d) => (
                    <li key={d.id} className="rounded-lg border border-line p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-semibold">{d.deal === 'rent' ? 'Rented' : 'Bought'}{d.property ? ` · ${d.property}` : ''}{d.amount ? <span className="font-normal text-muted"> · {formatPrice(d.amount, d.deal)}</span> : null}</p>
                        <DeleteDealButton dealId={d.id} />
                      </div>
                      <p className="text-muted">Closed {niceDate(d.closed_on)}{d.renewed_from ? ' (renewal)' : ''}{d.commission ? ` · commission ${formatPrice(d.commission)}` : ''}</p>
                      {d.deal === 'rent' && d.lease_end && (
                        <p className="mt-1">Agreement {niceDate(d.lease_start)} to <b>{niceDate(d.lease_end)}</b> <span className="text-muted">({whenText(daysBetween(today, d.lease_end))})</span>
                          {' '}<span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${(RENEWAL_STATUS[d.renewal_status] ?? RENEWAL_STATUS[''])[1]}`}>{(RENEWAL_STATUS[d.renewal_status] ?? RENEWAL_STATUS[''])[0]}</span>
                          {d.landlord_name || d.landlord_phone ? <span className="block text-muted">Landlord: {d.landlord_name} {d.landlord_phone}</span> : null}</p>
                      )}
                      {!d.renewed_from && <div className="mt-2"><ReferralActions deal={d} hasReviewLink={hasReviewLink} /></div>}
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-4"><DealForm clientId={client.id} listings={dealListings} defaultDeal={client.req_deal || 'rent'} startOpen={client.stage === 'won' && !deals.deals.length} /></div>
              <div className="mt-5 border-t border-line pt-4">
                <ReferrerForm clientId={client.id} referrer={refs.referrer} />
                {refs.referred.length > 0 && (
                  <p className="mt-2 text-sm">Sent you {refs.referred.length} client{refs.referred.length === 1 ? '' : 's'}: {refs.referred.map((r, i) => (
                    <span key={r.id}>{i > 0 && ', '}<Link href={`/admin/clients/${r.id}`} className="font-semibold text-brand hover:underline">{r.name || r.phone}</Link></span>
                  ))}</p>
                )}
              </div>
            </section>
          )}
          <section className="rounded-xl border border-line bg-white p-5 sm:p-6">
            <h2 className="text-lg font-semibold">Notes and history</h2>
            <div className="mt-4"><NoteForm clientId={client.id} /></div>
            <ol className="mt-5 space-y-3 border-t border-line pt-5">
              {(history ?? []).map((a) => (
                <li key={a.id} className="text-sm">
                  <p className="text-muted"><span className="font-semibold text-ink">{KIND[a.kind] ?? a.kind}</span> · {formatDateTime(a.created_at)}</p>
                  {a.body && <p className="mt-0.5 whitespace-pre-line">{a.body}</p>}
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>
    </div>
  );
}
