import { GoogleAuth } from 'google-auth-library';
import type { AdminListeningTotals } from '../data/postgres-admin-listening';

const metricRegisteredOn = '2026-11-11';
const listeningEvents = ['listening_time', 'tv_listening_heartbeat', 'desktop_listening_heartbeat'];

interface ListeningReport {
  rows?: { dimensionValues?: { value?: string }[]; metricValues?: { value?: string }[] }[];
  rowCount?: number;
  metadata?: { timeZone?: string; subjectToThresholding?: boolean; samplingMetadatas?: unknown[]; dataLossFromOtherRow?: boolean };
}

function dateOnly(date: Date) { return date.toISOString().slice(0, 10); }

export function summarizeGaListening(report: ListeningReport, now: Date): AdminListeningTotals {
  if (!report.metadata?.timeZone || (report.rowCount ?? 0) > (report.rows?.length ?? 0)) {
    throw new Error('Incomplete Google Analytics listening report');
  }
  const today = new Date(new Intl.DateTimeFormat('sv-SE', {
    timeZone: report.metadata.timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now) + 'T00:00:00Z');
  const todayDate = dateOnly(today);
  const yesterday = new Date(today);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 3, 1));
  const lastDay = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
  start.setUTCDate(Math.min(today.getUTCDate(), lastDay));
  const calendarStart = dateOnly(start);
  const recentStartsOn = calendarStart;
  let todaySeconds: number | null = null;
  let allTimeSeconds = 0, recentSeconds = 0, firstRecordedDate: string | null = null;
  for (const row of report.rows ?? []) {
    const rawDate = row.dimensionValues?.[0]?.value ?? '';
    const seconds = Number(row.metricValues?.[0]?.value ?? NaN);
    if (!/^\d{8}$/.test(rawDate) || !Number.isFinite(seconds) || seconds < 0) throw new Error('Invalid listening report row');
    const day = `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6)}`;
    if (day < metricRegisteredOn || day > todayDate) throw new Error('Unexpected listening report date');
    if (day === todayDate) todaySeconds = (todaySeconds ?? 0) + seconds;
    if (seconds === 0) continue;
    allTimeSeconds += seconds;
    if (day >= recentStartsOn) recentSeconds += seconds;
    if (!firstRecordedDate || day < firstRecordedDate) firstRecordedDate = day;
  }
  return {
    source: 'google-analytics', allTimeSeconds, recentSeconds, recentStartsOn, firstRecordedDate,
    throughDate: todaySeconds === null ? dateOnly(yesterday) : todayDate,
    today: { date: todayDate, seconds: todaySeconds },
    partial: Boolean(report.metadata.subjectToThresholding || report.metadata.samplingMetadatas?.length || report.metadata.dataLossFromOtherRow),
  };
}

export async function readGa4ListeningTotals(): Promise<AdminListeningTotals | null> {
  const credentials = process.env.GA4_LISTENING_SERVICE_ACCOUNT_JSON;
  const property = process.env.GA4_LISTENING_PROPERTY_ID;
  if (!credentials || !property || !/^\d+$/.test(property)) return null;
  const auth = new GoogleAuth({
    credentials: JSON.parse(credentials), scopes: ['https://www.googleapis.com/auth/analytics.readonly'],
  });
  const { data } = await auth.request<ListeningReport>({
    url: `https://analyticsdata.googleapis.com/v1beta/properties/${property}:runReport`,
    method: 'POST', timeout: 8_000, retry: false,
    data: {
      dateRanges: [{ startDate: metricRegisteredOn, endDate: 'today' }],
      dimensions: [{ name: 'date' }],
      metrics: [{ name: 'customEvent:duration_seconds' }],
      dimensionFilter: { filter: { fieldName: 'eventName', inListFilter: { values: listeningEvents, caseSensitive: true } } },
      limit: '10000',
    },
  });
  return summarizeGaListening(data, new Date());
}
