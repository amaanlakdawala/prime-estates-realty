import { GoogleGenAI } from '@google/genai';
import { cleanName } from '@/lib/leads';

// One web search per brokerage for two things Google Places never lists:
// - the person who runs it and makes its decisions (owner, proprietor, founder or partner), to ask for them by name;
// - the property portals it advertises on. Brokers who pay 99acres, MagicBricks or Housing for leads are the best
//   prospects for AI calling, so they are called first (features/sales-caller/auto.js).
// Gemini searches the web (the firm's website, MahaRERA, JustDial, the portals' own agent pages).
// Server only (GEMINI_API_KEY; web search needs billing switched on for the key).
const MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
const ROLES = ['Owner', 'Proprietor', 'Founder', 'Co-founder', 'Partner', 'Director', 'Managing Director', 'CEO'];
export const PORTALS = ['99acres', 'MagicBricks', 'Housing.com', 'NoBroker', 'Square Yards', 'Makaan', 'CommonFloor', 'PropTiger'];

function prompt(lead) {
  return `Research this real estate brokerage on the web.

Business: ${cleanName(lead.name)}
Address: ${lead.address || lead.city || 'Mumbai'}
Website: ${lead.website || 'none'}
Phone: ${lead.phone || 'not listed'}

1. Find the person who runs it and makes its decisions: the owner, proprietor, founder, partner or director.
   Search the firm's own website, MahaRERA agent registrations, JustDial, IndiaMART, Google Business and LinkedIn pages that appear in search results.
   Only name a person when a source clearly ties them to this business (same firm name, and the same area or phone number). A person from a different firm with a similar name is not an answer.
2. Find which property portals this brokerage advertises on: ${PORTALS.join(', ')}.
   Count a portal only when search results show this same firm (same name, and the same city or area) as an agent or dealer there, or as the poster of listings there. A different firm with a similar name does not count.

Answer with JSON only, no other text:
{"name": "full name or null", "role": "one of ${ROLES.join(', ')}", "confidence": "high or medium or low", "source": "where the person was found, in a few words",
 "portals": ["portal names from the list above, empty when none found"], "portals_source": "where the portal presence was seen, in a few words"}`;
}

// What the web says about the lead: { owner: { name, role, source } | null, portals: [...], portalsSource }.
// Throws when Gemini cannot be reached.
export async function researchLead(lead) {
  if (!process.env.GEMINI_API_KEY) throw new Error('GEMINI_API_KEY is not set on the server.');
  const client = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY, httpOptions: { timeout: 25000 } });
  let response;
  try {
    response = await client.models.generateContent({
      model: MODEL,
      contents: prompt(lead),
      config: { tools: [{ googleSearch: {} }], thinkingConfig: { thinkingLevel: 'low' }, maxOutputTokens: 2000 },
    });
  } catch (err) {
    if (err.status === 429) throw new Error('Gemini refused the web search (quota). Switch on billing for the Gemini key in Google AI Studio.');
    if (err.status === 503) throw new Error('Gemini is busy right now. Try again in a minute.');
    throw err;
  }
  const json = (response.text ?? '').match(/\{[\s\S]*\}/)?.[0];
  let answer;
  try {
    answer = JSON.parse(json ?? 'null');
  } catch {
    return { owner: null, portals: [], portalsSource: '' };
  }
  const sources = (response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? []).map((c) => c.web?.title).filter(Boolean);
  const cite = sources.length ? `(${[...new Set(sources)].slice(0, 3).join(', ')})` : '';

  // A guess is worse than nothing: you would greet the wrong person.
  const name = String(answer?.name ?? '').trim();
  const owner = name && name !== 'null' && name.length <= 80 && ['high', 'medium'].includes(answer.confidence)
    ? {
        name,
        role: ROLES.find((r) => r.toLowerCase() === String(answer.role ?? '').trim().toLowerCase()) ?? 'Owner',
        source: [String(answer.source ?? '').trim(), cite].filter(Boolean).join(' ').slice(0, 300),
      }
    : null;

  const portals = PORTALS.filter((p) => (Array.isArray(answer?.portals) ? answer.portals : [])
    .some((a) => portalKey(a) === portalKey(p)));
  const portalsSource = portals.length ? String(answer.portals_source ?? '').trim().slice(0, 300) : '';
  return { owner, portals, portalsSource };
}

const portalKey = (s) => String(s).toLowerCase().replace(/\.com$/, '').replace(/[^a-z0-9]/g, '');

// Portals named in what a broker said on a call ("99 acres", "Housing, MagicBricks", "online portals").
export function portalsIn(text) {
  const t = String(text ?? '').toLowerCase();
  const found = [];
  if (/99\s*acre/.test(t)) found.push('99acres');
  if (/magic\s*brick|magicbrick/.test(t)) found.push('MagicBricks');
  if (/housing/.test(t)) found.push('Housing.com');
  if (/no\s*broker/.test(t)) found.push('NoBroker');
  if (/square\s*yard/.test(t)) found.push('Square Yards');
  if (!found.length && /portal/.test(t)) found.push('Portals');
  return found;
}
