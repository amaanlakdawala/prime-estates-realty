'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { updateFirm } from '@/app/admin/firms/actions';

// Edits a firm's details. adminFields: also the web address and demo setting (platform admin only).
export default function FirmForm({ firm, adminFields = false }) {
  const router = useRouter();
  const [message, setMessage] = useState(null);
  const [pending, startTransition] = useTransition();
  // AI calling runs on ElevenLabs (voice Sia or Simran) or Sarvam; both are stored in the one voice_agent column.
  const [provider, setProvider] = useState(firm.voiceAgent === 'sarvam' ? 'sarvam' : 'elevenlabs');
  const [elevenVoice, setElevenVoice] = useState(firm.voiceAgent === 'simran' ? 'simran' : 'sia');

  function onSubmit(e) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    setMessage(null);
    startTransition(async () => {
      const result = await updateFirm(firm.id, formData);
      setMessage(result?.error ? { error: true, text: result.error } : { text: 'Saved. The website shows the new details now.' });
      if (!result?.error) router.refresh();
    });
  }

  const field = (name, label, value, props = {}) => (
    <label className={`block ${props.wide ? 'sm:col-span-2' : ''}`}>
      <span className="field-label">{label}{props.optional && <span className="font-normal text-muted"> (optional)</span>}</span>
      <input name={name} defaultValue={value ?? ''} className="field" type={props.type ?? 'text'} placeholder={props.placeholder} required={props.required} />
      {props.hint && <p className="mt-1.5 text-sm text-muted">{props.hint}</p>}
    </label>
  );

  return (
    <form onSubmit={onSubmit} className="grid gap-5 sm:grid-cols-2">
      {field('name', 'Firm name', firm.name, { required: true, placeholder: 'Sea Breeze Realtors' })}
      {adminFields
        ? field('slug', 'Web address', firm.slug, { required: true, hint: `Their site: /${firm.slug}. Changing it breaks links they've already shared.` })
        : <div />}
      {field('city', 'City', firm.city, { placeholder: 'Mumbai' })}
      {field('founded_year', 'Founded in', firm.foundedYear, { type: 'number', placeholder: '2015', hint: 'Shown as "since 2015". Leave empty to hide.' })}
      {field('phone', 'Phone', firm.phoneDisplay, { type: 'tel', placeholder: '+91 98200 12345' })}
      {field('whatsapp', 'WhatsApp number', firm.whatsappRaw, { type: 'tel', optional: true, hint: 'Only if different from the phone number.' })}
      {field('email', 'Email', firm.email, { type: 'email', placeholder: 'hello@seabreezerealtors.in' })}
      {field('hours', 'Office hours', firm.hours, { placeholder: 'Monday to Saturday, 10 am to 7 pm' })}
      {field('address', 'Office address', firm.address, { wide: true, placeholder: 'Shop 3, Lokhandwala Complex, Andheri West, Mumbai 400053' })}
      {field('localities', 'Areas covered', firm.localities.join(', '), { wide: true, placeholder: 'Andheri West, Bandra West, Powai, Juhu', hint: 'Separate with commas. These become the locality filter on their site.' })}
      {field('rera_no', 'MahaRERA agent number', firm.mahareraAgentNo, { optional: true, hint: 'Every MahaRERA mention on the site stays hidden until this is filled in.' })}
      {field('logo_url', 'Logo image link', firm.logoUrl, { optional: true, placeholder: 'https://…/logo.png' })}
      {field('hero_url', 'Home page photo or video link', firm.heroUrl, { optional: true, wide: true, placeholder: 'https://…/building.jpg or …/tour.mp4', hint: 'Shown behind the headline. Empty = sample photo collage.' })}
      <fieldset className="rounded-lg border border-line p-4 sm:col-span-2">
        <legend className="px-1 font-medium">Daily match alert</legend>
        <label className="flex cursor-pointer items-start gap-3">
          <input type="checkbox" name="match_alerts_enabled" defaultChecked={firm.matchAlertsEnabled} className="mt-1 h-4 w-4 accent-brand" />
          <span>
            <span className="block font-medium">Every morning at 9, send the new matches and today&apos;s follow-ups</span>
            <span className="text-sm text-muted">Which listings fit which clients, ready to share. Sent only when there is something new.</span>
          </span>
        </label>
        <div className="mt-3 max-w-md">{field('match_alert_email', 'Send it to', firm.matchAlertEmail, { type: 'email', optional: true, placeholder: firm.email || 'you@yourfirm.in', hint: 'Empty = the email above.' })}</div>
      </fieldset>
      {adminFields && (
        <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-line p-4 sm:col-span-2 has-[:checked]:border-brand has-[:checked]:bg-brand-light">
          <input type="checkbox" name="website_enabled" defaultChecked={firm.websiteEnabled} className="mt-1 h-4 w-4 accent-brand" />
          <span>
            <span className="block font-medium">Public website is live</span>
            <span className="text-sm text-muted">Untick for firms that only use AI calling. Their website is hidden, but their admin panel works and the AI assistant still offers their listings to callers.</span>
          </span>
        </label>
      )}
      {adminFields && (
        <fieldset className="rounded-lg border border-line p-4 sm:col-span-2">
          <legend className="px-1 font-medium">AI calling</legend>
          <label className="flex cursor-pointer items-start gap-3">
            <input type="checkbox" name="ai_calls_enabled" defaultChecked={firm.aiCallsEnabled} className="mt-1 h-4 w-4 accent-brand" />
            <span>
              <span className="block font-medium">Allow this firm to place AI calls</span>
              <span className="text-sm text-muted">Calls are billed to your ElevenLabs and Twilio accounts, or to Sarvam for the Sarvam voice.</span>
            </span>
          </label>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="field-label">Calls per month (limit)</span>
              <input name="ai_calls_monthly_limit" type="number" min="0" defaultValue={firm.aiCallsMonthlyLimit} className="field" />
            </label>
          </div>
          <div className="mt-4">
            <span className="field-label">Calling service</span>
            <input type="hidden" name="voice_agent" value={provider === 'sarvam' ? 'sarvam' : elevenVoice} />
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-line p-4 has-[:checked]:border-brand has-[:checked]:bg-brand-light">
                <input type="radio" name="calling_service" checked={provider === 'elevenlabs'} onChange={() => setProvider('elevenlabs')} className="mt-1 h-4 w-4 accent-brand" />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">ElevenLabs</span>
                  <span className="text-sm text-muted">Riya over the Twilio number in ElevenLabs.</span>
                  <select value={elevenVoice} onChange={(e) => setElevenVoice(e.target.value)} disabled={provider !== 'elevenlabs'} className="field mt-2" aria-label="ElevenLabs voice">
                    <option value="sia">Sia voice</option>
                    <option value="simran">Simran voice</option>
                  </select>
                </span>
              </label>
              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-line p-4 has-[:checked]:border-brand has-[:checked]:bg-brand-light">
                <input type="radio" name="calling_service" checked={provider === 'sarvam'} onChange={() => setProvider('sarvam')} className="mt-1 h-4 w-4 accent-brand" />
                <span>
                  <span className="block font-medium">Sarvam</span>
                  <span className="text-sm text-muted">Riya with the Kavya voice, about a third of the cost per call. Pilot: until an Indian number is connected in Sarvam, calls only reach verified numbers.</span>
                </span>
              </label>
            </div>
          </div>
        </fieldset>
      )}
      {adminFields && (
        <fieldset className="rounded-lg border border-line p-4 sm:col-span-2">
          <legend className="px-1 font-medium">AI chatbot</legend>
          <label className="flex cursor-pointer items-start gap-3">
            <input type="checkbox" name="ai_chat_enabled" defaultChecked={firm.aiChatEnabled} className="mt-1 h-4 w-4 accent-brand" />
            <span>
              <span className="block font-medium">Show the AI chatbot on this firm&apos;s website</span>
              <span className="text-sm text-muted">Riya answers visitors, shows matching listings and saves interested visitors as enquiries (and the automatic call follows, if switched on). Each message is billed to your Google Gemini account; limits: 40 messages per visitor an hour, 600 per firm a day.</span>
            </span>
          </label>
        </fieldset>
      )}
      {adminFields && (
        <fieldset className="rounded-lg border border-line p-4 sm:col-span-2">
          <legend className="px-1 font-medium">Add-on services</legend>
          <div className="space-y-4">
            <label className="flex cursor-pointer items-start gap-3">
              <input type="checkbox" name="portal_leads_enabled" defaultChecked={firm.portalLeadsEnabled} className="mt-1 h-4 w-4 accent-brand" />
              <span>
                <span className="block font-medium">Portal leads: instant callback</span>
                <span className="text-sm text-muted">The firm forwards lead emails from 99acres, MagicBricks, Housing.com… to its own address; each becomes an enquiry and the automatic AI call follows (needs AI calling and automatic calls on). Reading each email is a small Gemini cost.</span>
              </span>
            </label>
            <div>
              <label className="flex cursor-pointer items-start gap-3">
                <input type="checkbox" name="listing_checks_enabled" defaultChecked={firm.listingChecksEnabled} className="mt-1 h-4 w-4 accent-brand" />
                <span>
                  <span className="block font-medium">Listing checks: Riya calls owners</span>
                  <span className="text-sm text-muted">Riya calls the owner of each available listing (owner number saved on the listing) to check it is still available and the price; listings are closed or re-priced from the answer. Short Sarvam calls, about ₹5–8 each.</span>
                </span>
              </label>
              <div className="mt-3 grid gap-4 pl-7 sm:grid-cols-2">
                <label className="block">
                  <span className="field-label">Check calls per month (limit)</span>
                  <input name="listing_checks_monthly_limit" type="number" min="0" defaultValue={firm.listingChecksMonthlyLimit} className="field" />
                </label>
                <label className="block">
                  <span className="field-label">Check each listing every (days)</span>
                  <input name="listing_check_days" type="number" min="3" max="60" defaultValue={firm.listingCheckDays} className="field" />
                </label>
              </div>
            </div>
            <label className="flex cursor-pointer items-start gap-3">
              <input type="checkbox" name="whatsapp_ai_enabled" defaultChecked={firm.whatsappAiEnabled} className="mt-1 h-4 w-4 accent-brand" />
              <span>
                <span className="block font-medium">WhatsApp AI assistant</span>
                <span className="text-sm text-muted">Riya answers clients on the firm&apos;s WhatsApp Business number, sends matching listings and passes interested clients on. Connect the number on the firm&apos;s WhatsApp page. Each reply is a Gemini cost; Meta doesn&apos;t charge for replies.</span>
              </span>
            </label>
          </div>
        </fieldset>
      )}
      {adminFields && (
        <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-line p-4 sm:col-span-2 has-[:checked]:border-accent has-[:checked]:bg-accent/10">
          <input type="checkbox" name="demo_content" defaultChecked={firm.demoContent} className="mt-1 h-4 w-4 accent-brand" />
          <span>
            <span className="block font-medium">Demo firm: show sample testimonials and team</span>
            <span className="text-sm text-muted">Only for your own demo sites. Never tick this for a real client, or invented reviews appear on their site.</span>
          </span>
        </label>
      )}
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <button type="submit" className="btn-primary" disabled={pending}>{pending ? 'Saving…' : 'Save details'}</button>
        {message && <p className={`text-sm ${message.error ? 'text-red-700' : 'text-brand-dark'}`} role="status">{message.text}</p>}
      </div>
    </form>
  );
}
