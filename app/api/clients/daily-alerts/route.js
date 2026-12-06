// Sends the morning match alerts. Called every 5 minutes from 9:00 to 9:25 am IST by Supabase pg_cron
// (supabase/cron/match_alerts_cron.sql) with the shared CRON_SECRET. The feature lives in features/clients.
import { NextResponse } from 'next/server';
import { sameSecret } from '@/lib/secret';
import { runDailyAlerts } from '@/features/clients/alerts';

export const dynamic = 'force-dynamic';
export const maxDuration = 26;

export async function POST(request) {
  if (!sameSecret(request.headers.get('x-cron-secret') ?? '', process.env.CRON_SECRET)) {
    return NextResponse.json({ error: 'Not allowed' }, { status: 401 });
  }
  return NextResponse.json(await runDailyAlerts());
}
