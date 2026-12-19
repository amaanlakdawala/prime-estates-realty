import Link from 'next/link';
import { requireFirm } from '@/lib/auth';
import { formatPrice } from '@/lib/format';
import { activeRentals, referralStats, referralsToAsk, renewalsDue } from '../deals';
import { RENEWAL_STATUS, addDays, daysBetween, niceDate, stageOf, todayIST, whenText } from '../format';
import { firmRow } from './data';
import { AddRentalForm, ReferralActions, RenewalActions, ReviewLinkForm } from './DealForms';

const Badge = ({ status }) => {
  const [label, tone] = RENEWAL_STATUS[status] ?? RENEWAL_STATUS[''];
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone}`}>{label}</span>;
};
const who = (c) => c.name || c.phone;

// Renewals and referrals: business from clients the firm already closed. Rentals ending soon (tenant and landlord
// both need a deal again), referral and review requests after each deal, and who has been sending new clients.
export default async function RenewalsPage() {
  const ctx = await requireFirm();
  if (!ctx) return null;
  const firm = await firmRow(ctx.firm.id);
  const today = todayIST();
  const [due, ask, rentals, refs] = await Promise.all([renewalsDue(firm.id), referralsToAsk(firm.id), activeRentals(firm.id), referralStats(firm.id)]);

  if (due.error) {
    return (
      <div className="max-w-2xl">
        <h1 className="text-3xl font-semibold">Renewals and referrals</h1>
        <p className="mt-3 text-muted">This is being set up. {ctx.isPlatformAdmin ? 'Run supabase/18_deals_and_share_links.sql in Supabase, then reload.' : 'Please check back shortly.'}</p>
      </div>
    );
  }
  const hasReviewLink = /^https:\/\//.test(firm.google_review_url ?? '');
  const commissionDue = due.deals.reduce((s, d) => s + (d.commission ?? 0), 0);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">Renewals and referrals</h1>
          <p className="mt-1 max-w-2xl text-muted">Your next deals are with people you already know. Every rental agreement that ends brings two deals (the tenant and the landlord), and every happy client can send you the next one.</p>
        </div>
        <AddRentalForm />
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ['Ending in 60 days', due.deals.filter((d) => d.daysLeft >= 0).length, 'rental agreements'],
          ['Ended, not settled', due.deals.filter((d) => d.daysLeft < 0).length, 'renew or find a new home'],
          ['Ask for a referral', ask.deals.length, 'deals from the last 2 months'],
          ['Referred clients', refs.thisMonth ?? 0, `this month · ${refs.total ?? 0} in all, ${refs.won ?? 0} won`],
        ].map(([label, value, sub]) => (
          <div key={label} className="rounded-xl border border-line bg-white p-4">
            <p className="font-display text-3xl font-semibold">{value}</p>
            <p className="text-sm font-semibold">{label}</p>
            <p className="text-xs text-muted">{sub}</p>
          </div>
        ))}
      </div>

      <section>
        <h2 className="text-lg font-semibold">Agreements ending soon</h2>
        <p className="text-sm text-muted">From 60 days before the end date. Message both sides, then mark what they decided. {commissionDue > 0 && `Commission on these: ${formatPrice(commissionDue)} last time.`}</p>
        {!due.deals.length ? (
          <p className="mt-3 rounded-xl border border-dashed border-line bg-white p-6 text-sm text-muted">
            No agreement ends in the next 60 days. Add the rentals you closed earlier with <b>Add a rental</b>; new ones come in when you record a deal on a client.
          </p>
        ) : (
          <div className="mt-3 space-y-3">
            {due.deals.map((d) => (
              <div key={d.id} className="rounded-xl border border-line bg-white p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold">
                      <Link href={`/admin/clients/${d.clients.id}`} className="hover:underline">{who(d.clients)}</Link>
                      <span className="font-normal text-muted">{d.property ? ` · ${d.property}` : ''}{d.amount ? ` · ${formatPrice(d.amount, 'rent')}` : ''}</span>
                    </p>
                    <p className="text-sm text-muted">Landlord: {d.landlord_name || (d.landlord_phone ? d.landlord_phone : 'not added')} · agreement {niceDate(d.lease_start)} to {niceDate(d.lease_end)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge status={d.renewal_status} />
                    <span className={`text-sm font-semibold ${d.daysLeft < 0 ? 'text-red-700' : d.daysLeft <= 30 ? 'text-orange-700' : 'text-brand-dark'}`}>
                      {d.daysLeft < 0 ? `Ended ${whenText(d.daysLeft)}` : `Ends ${whenText(d.daysLeft)}`}
                    </span>
                  </div>
                </div>
                <div className="mt-3"><RenewalActions deal={{ ...d, nextStart: addDays(d.lease_end, 1) }} /></div>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
        <section>
          <h2 className="text-lg font-semibold">Ask for a referral</h2>
          <p className="text-sm text-muted">A few days after a deal, while the client is happy. One tap opens WhatsApp with the message written.</p>
          {!ask.deals.length ? <p className="mt-3 text-sm text-muted">Nobody to ask right now. Deals you record show here 3 days after closing.</p> : (
            <ul className="mt-3 space-y-3">
              {ask.deals.map((d) => (
                <li key={d.id} className="rounded-xl border border-line bg-white p-4">
                  <p className="font-semibold"><Link href={`/admin/clients/${d.clients.id}`} className="hover:underline">{who(d.clients)}</Link>
                    <span className="font-normal text-muted"> · {d.deal === 'rent' ? 'rented' : 'bought'}{d.property ? ` ${d.property}` : ''} · {whenText(daysBetween(today, d.closed_on))}</span></p>
                  <div className="mt-2"><ReferralActions deal={d} hasReviewLink={hasReviewLink} /></div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="space-y-6">
          <section className="rounded-xl border border-line bg-white p-5">
            <h2 className="text-lg font-semibold">Your Google review link</h2>
            <div className="mt-3"><ReviewLinkForm url={firm.google_review_url ?? ''} /></div>
          </section>
          <section className="rounded-xl border border-line bg-white p-5">
            <h2 className="text-lg font-semibold">Who sends you clients</h2>
            {!refs.top?.length ? (
              <p className="mt-2 text-sm text-muted">No referrals recorded yet. On a client's page, add who referred them: the people who send you business show here, so you can thank them.</p>
            ) : (
              <ul className="mt-3 divide-y divide-line">
                {refs.top.map((p) => (
                  <li key={p.id} className="flex items-center justify-between py-2 text-sm">
                    <Link href={`/admin/clients/${p.id}`} className="font-semibold hover:underline">{who(p)}</Link>
                    <span className="text-muted">{p.count} referral{p.count === 1 ? '' : 's'}</span>
                  </li>
                ))}
              </ul>
            )}
            {refs.recent?.length > 0 && (
              <>
                <h3 className="mt-4 text-sm font-semibold">Latest referred clients</h3>
                <ul className="mt-1 space-y-1 text-sm">
                  {refs.recent.slice(0, 5).map((c) => (
                    <li key={c.id}><Link href={`/admin/clients/${c.id}`} className="hover:underline">{who(c)}</Link> <span className={`ml-1 rounded-full px-2 py-0.5 text-xs font-semibold ${stageOf(c.stage).tone}`}>{stageOf(c.stage).label}</span></li>
                  ))}
                </ul>
              </>
            )}
          </section>
        </div>
      </div>

      <section>
        <h2 className="text-lg font-semibold">All running rentals <span className="text-base font-normal text-muted">({rentals.deals.length})</span></h2>
        {!rentals.deals.length ? <p className="mt-2 text-sm text-muted">None yet.</p> : (
          <div className="mt-3 overflow-x-auto rounded-xl border border-line bg-white">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b border-line bg-mist text-muted">
                <tr>{['Tenant', 'Property', 'Landlord', 'Rent', 'Agreement ends', 'Status'].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rentals.deals.map((d) => (
                  <tr key={d.id}>
                    <td className="px-4 py-3"><Link href={`/admin/clients/${d.clients.id}`} className="font-semibold text-brand hover:underline">{who(d.clients)}</Link></td>
                    <td className="px-4 py-3">{d.property || '—'}</td>
                    <td className="px-4 py-3">{d.landlord_name || d.landlord_phone || '—'}</td>
                    <td className="whitespace-nowrap px-4 py-3">{d.amount ? formatPrice(d.amount, 'rent') : '—'}</td>
                    <td className="whitespace-nowrap px-4 py-3">{niceDate(d.lease_end)} <span className="text-muted">({whenText(daysBetween(today, d.lease_end))})</span></td>
                    <td className="px-4 py-3"><Badge status={d.renewal_status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
