import { CONDITIONS, type Condition } from './lib/types';

export type Theme = 'system' | 'light' | 'dark';
export type SortKey = 'name' | 'setnum' | 'priceDesc' | 'priceAsc' | 'newest';

export const SORT_LABELS: Record<SortKey, string> = {
  name: 'Nimi A–Ö',
  setnum: 'Setti ja numero',
  priceDesc: 'Hinta, kallein ensin',
  priceAsc: 'Hinta, halvin ensin',
  newest: 'Viimeksi lisätty ensin',
};

export interface Filters {
  sort: SortKey;
  /** Kokoelman id, tai tyhjä = kaikki kortit. */
  collection: string;
  set: string;
  language: string;
  conditions: Condition[];
  showSoldOut: boolean;
}

export const DEFAULT_FILTERS: Filters = { sort: 'name', collection: '', set: '', language: '', conditions: [], showSoldOut: false };

function read<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? { ...fallback, ...JSON.parse(v) } : fallback;
  } catch {
    return fallback;
  }
}

export function loadFilters(): Filters {
  const f = read<Filters & { v?: number }>('mm.filters', DEFAULT_FILTERS);
  // Versio 2: kielisuodatin poistui ja loppuneet piilotetaan oletuksena.
  const migrated = f.v === 2 ? f : { ...f, language: '', showSoldOut: false };
  const { v: _v, ...rest } = migrated;
  return { ...rest, language: '', conditions: rest.conditions.filter((c) => (CONDITIONS as readonly string[]).includes(c)) };
}

export function saveFilters(f: Filters): void {
  localStorage.setItem('mm.filters', JSON.stringify({ ...f, v: 2 }));
}

export function activeFilterCount(f: Filters): number {
  return (f.collection ? 1 : 0) + (f.set ? 1 : 0) + (f.conditions.length ? 1 : 0) + (f.showSoldOut ? 1 : 0);
}

/** Tarjousvertailun pohja: oma hinta-arvio tai markkinahinnan mediaani. */
export function loadOfferBasis(): 'estimate' | 'median' {
  return localStorage.getItem('mm.offerBasis') === 'median' ? 'median' : 'estimate';
}

export function saveOfferBasis(b: 'estimate' | 'median'): void {
  localStorage.setItem('mm.offerBasis', b);
}

export function loadTheme(): Theme {
  const t = localStorage.getItem('mm.theme');
  return t === 'light' || t === 'dark' ? t : 'system';
}

export function applyTheme(t: Theme): void {
  localStorage.setItem('mm.theme', t);
  const root = document.documentElement;
  if (t === 'system') delete root.dataset.theme;
  else root.dataset.theme = t;
  const dark = t === 'dark' || (t === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#15181e' : '#f4f5f7');
}
