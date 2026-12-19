// A tracked listing link from a WhatsApp share: records the open, then shows the listing (features/clients/share-links.js).
import { NextResponse } from 'next/server';
import { isBot, openShareLink } from '@/features/clients/share-links';

export const dynamic = 'force-dynamic';

export async function GET(request, { params }) {
  const { token } = await params;
  // The firm's own team testing a link is logged in (Supabase auth cookie): not counted.
  const teamMember = request.cookies.getAll().some((c) => c.name.startsWith('sb-') && c.name.includes('-auth-token'));
  let to = null;
  try {
    to = await openShareLink(token, { count: !isBot(request.headers.get('user-agent')) && !teamMember });
  } catch {
    to = null;
  }
  const res = NextResponse.redirect(new URL(to ?? '/', request.url), 302);
  res.headers.set('Cache-Control', 'no-store');
  res.headers.set('X-Robots-Tag', 'noindex');
  return res;
}
