import { compareOffer, formatPercent } from './calc';
import { formatEuro } from './money';
import type { Card } from './types';

/**
 * Markkinahinnan tilastot tarjoushinnoista. Selvästi poikkeavat hinnat poistetaan
 * Tukeyn säännöllä: hinta on poikkeava, jos se on yli 1,5 × IQR alemman tai ylemmän
 * kvartiilin ulkopuolella. Alle neljästä hinnasta ei poisteta mitään.
 */
export interface MarketStats {
  lowCents: number;
  highCents: number;
  meanCents: number;
  medianCents: number;
  count: number;
  /** Poistetut poikkeavat hinnat. */
  removed: number[];
}

function quantile(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function median(sorted: number[]): number {
  return quantile(sorted, 0.5);
}

export function marketStats(pricesCents: number[]): MarketStats | null {
  const all = pricesCents.filter((p) => Number.isFinite(p) && p > 0).sort((a, b) => a - b);
  if (all.length === 0) return null;
  let kept = all;
  let removed: number[] = [];
  if (all.length >= 4) {
    const q1 = quantile(all, 0.25);
    const q3 = quantile(all, 0.75);
    const iqr = q3 - q1;
    const lo = q1 - 1.5 * iqr;
    const hi = q3 + 1.5 * iqr;
    kept = all.filter((p) => p >= lo && p <= hi);
    removed = all.filter((p) => p < lo || p > hi);
  }
  const sum = kept.reduce((a, b) => a + b, 0);
  return {
    lowCents: kept[0],
    highCents: kept[kept.length - 1],
    meanCents: Math.round(sum / kept.length),
    medianCents: Math.round(median(kept)),
    count: kept.length,
    removed,
  };
}

/** PriceChartingin hinnat riveinä: [otsikko, sentit]; puuttuvat jätetään pois. */
export function pcPrices(c: Card): [string, number][] {
  const rows: [string, number | null | undefined][] = [
    ['Raw', c.pcRawCents],
    ['PSA 5', c.pcPsa5Cents],
    ['PSA 9', c.pcPsa9Cents],
    ['PSA 10', c.pcPsa10Cents],
  ];
  return rows.filter((r): r is [string, number] => r[1] != null);
}

export function hasMarket(c: Card): boolean {
  return c.marketMedianCents != null || c.marketLowCents != null;
}

/** Sallitaan vain http(s)-linkit, jotta tiedostosta ei voi tuoda vaarallista linkkiä. */
export function safeUrl(u: string | undefined): string | null {
  if (!u) return null;
  try {
    const url = new URL(u);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

/** "2026-12-30" → "30.12.2026" */
export function formatIsoDate(iso: string | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  return m ? `${Number(m[3])}.${Number(m[2])}.${m[1]}` : '';
}

/** Hyväksyy "2026-12-30" ja "30.12.2026". Palauttaa VVVV-KK-PP tai null. */
export function parseDate(raw: string): string | null {
  let y: number, mo: number, d: number;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(raw);
  if (m) [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else {
    m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(raw);
    if (!m) return null;
    [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  }
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

type MarketLike = Pick<Card, 'marketCondition' | 'marketLowCents' | 'marketHighCents' | 'marketMeanCents' | 'marketMedianCents' | 'marketCount' | 'marketDate'>;

/** Hintahaarukka lyhyesti: "14–22 €" tai "16 €". */
export function marketRange(m: MarketLike): string {
  const lo = m.marketLowCents ?? null;
  const hi = m.marketHighCents ?? null;
  if (lo === null && hi === null) return '';
  if (lo === null || hi === null || lo === hi) return formatEuro((lo ?? hi)!);
  return `${formatEuro(lo).replace(/\u00a0€$/, '')}–${formatEuro(hi)}`;
}

/** Koko yhteenveto yhdellä rivillä esikatselua varten. */
export function marketSummary(m: MarketLike): string {
  return [
    marketRange(m),
    m.marketMeanCents != null && `ka ${formatEuro(m.marketMeanCents)}`,
    m.marketMedianCents != null && `mediaani ${formatEuro(m.marketMedianCents)}`,
    m.marketCondition,
    m.marketCount != null && `${m.marketCount} tarjousta`,
    formatIsoDate(m.marketDate),
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Oman hinta-arvion ero mediaaniin, esim. "−2 € (−12 %) mediaanista", tai null. */
export function priceVsMedian(priceCents: number, medianCents: number | null | undefined): { diffCents: number; text: string } | null {
  if (medianCents == null || medianCents <= 0) return null;
  const { diffCents, percent } = compareOffer(medianCents, priceCents);
  if (diffCents === 0) return { diffCents, text: 'sama kuin mediaani' };
  const sign = diffCents > 0 ? '+' : '−';
  return { diffCents, text: `${sign}${formatEuro(Math.abs(diffCents))} (${formatPercent(percent!)}) mediaanista` };
}
