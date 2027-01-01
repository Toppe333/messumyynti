import { safeUrl } from './market';
import { db } from './db';
import { CONDITIONS, type Card, type Collection, type Offer, type Sale, type Selection } from './types';

export const BACKUP_APP = 'messumyynti';
export const BACKUP_VERSION = 1;

export interface Backup {
  app: typeof BACKUP_APP;
  version: number;
  exportedAt: string;
  cards: Card[];
  collections: Collection[];
  sales: Sale[];
  /** Puuttuu vanhoista varmuuskopioista. */
  offers?: Offer[];
  selection: Selection;
}

export async function exportAll(): Promise<Backup> {
  return db.transaction('r', db.cards, db.collections, db.sales, db.offers, db.meta, async () => ({
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    cards: await db.cards.toArray(),
    collections: await db.collections.toArray(),
    sales: await db.sales.orderBy('time').toArray(),
    offers: await db.offers.orderBy('createdAt').toArray(),
    selection: ((await db.meta.get('selection'))?.value as Selection) ?? {},
  }));
}

const isInt = (v: unknown, min = 0): v is number => Number.isSafeInteger(v) && (v as number) >= min;
const isStr = (v: unknown): v is string => typeof v === 'string';

function cardErrors(c: Record<string, unknown>, i: number): string[] {
  const e: string[] = [];
  const at = `Kortti ${i + 1}`;
  if (!isStr(c.id) || !c.id) e.push(`${at}: id puuttuu`);
  if (!isStr(c.name)) e.push(`${at}: nimi puuttuu`);
  for (const k of ['set', 'number', 'language', 'note']) if (!isStr(c[k])) e.push(`${at}: ${k} ei ole tekstiä`);
  if (c.tag !== undefined && !isStr(c.tag)) e.push(`${at}: oma tunniste ei ole tekstiä`);
  for (const k of ['marketCondition', 'marketDate', 'cardmarketUrl', 'pricechartingUrl'])
    if (c[k] !== undefined && !isStr(c[k])) e.push(`${at}: ${k} ei ole tekstiä`);
  for (const k of ['marketLowCents', 'marketHighCents', 'marketMeanCents', 'marketMedianCents', 'marketCount', 'pcRawCents', 'pcPsa5Cents', 'pcPsa9Cents', 'pcPsa10Cents'])
    if (c[k] !== undefined && c[k] !== null && !isInt(c[k])) e.push(`${at}: ${k} ei ole kokonaisluku`);
  for (const k of ['cardmarketUrl', 'pricechartingUrl']) if (isStr(c[k]) && c[k] !== '' && !safeUrl(c[k] as string)) e.push(`${at}: ${k} ei ole https-linkki`);
  if (!(CONDITIONS as readonly unknown[]).includes(c.condition)) e.push(`${at}: tuntematon kunto`);
  if (!isInt(c.priceCents)) e.push(`${at}: virheellinen hinta`);
  if (c.floorCents !== null && !isInt(c.floorCents)) e.push(`${at}: virheellinen alaraja`);
  if (!isInt(c.quantity)) e.push(`${at}: virheellinen määrä`);
  if (!isInt(c.createdAt) || !isInt(c.updatedAt)) e.push(`${at}: aikaleima puuttuu`);
  return e;
}

export type ParseResult = { ok: true; backup: Backup } | { ok: false; errors: string[] };

export function parseBackup(text: string): ParseResult {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    return { ok: false, errors: ['Tiedosto ei ole kelvollista JSONia.'] };
  }
  const d = data as Record<string, unknown>;
  if (!d || d.app !== BACKUP_APP) return { ok: false, errors: ['Tiedosto ei ole Messumyynnin varmuuskopio.'] };
  if (!isInt(d.version, 1) || d.version > BACKUP_VERSION)
    return { ok: false, errors: [`Varmuuskopion versio ${String(d.version)} ei ole tuettu. Päivitä sovellus.`] };
  if (!Array.isArray(d.cards) || !Array.isArray(d.collections) || !Array.isArray(d.sales))
    return { ok: false, errors: ['Varmuuskopiosta puuttuu kortit, kokoelmat tai myynnit.'] };
  const errors: string[] = [];
  d.cards.forEach((c, i) => errors.push(...cardErrors(c as Record<string, unknown>, i)));
  const ids = new Set((d.cards as Card[]).map((c) => c.id));
  if (ids.size !== d.cards.length) errors.push('Korttien id:issä on tuplia.');
  (d.collections as Record<string, unknown>[]).forEach((c, i) => {
    if (!isStr(c.id) || !isStr(c.name) || !Array.isArray(c.items)) errors.push(`Kokoelma ${i + 1}: virheellinen rakenne`);
    else if (!(c.items as Record<string, unknown>[]).every((it) => isStr(it.cardId) && isInt(it.quantity, 1)))
      errors.push(`Kokoelma ${i + 1}: virheellinen kortti`);
    if (c.bundlePriceCents !== null && !isInt(c.bundlePriceCents)) errors.push(`Kokoelma ${i + 1}: virheellinen pakettihinta`);
  });
  (d.sales as Record<string, unknown>[]).forEach((s, i) => {
    if (!isStr(s.id) || !isInt(s.time) || !Array.isArray(s.items) || !isInt(s.estimateCents) || !isInt(s.actualCents))
      errors.push(`Myynti ${i + 1}: virheellinen rakenne`);
  });
  if (d.offers !== undefined && !Array.isArray(d.offers)) errors.push('Tarjoukset ovat virheellisiä.');
  ((Array.isArray(d.offers) ? d.offers : []) as Record<string, unknown>[]).forEach((o, i) => {
    if (
      !isStr(o.id) ||
      !isInt(o.createdAt) ||
      !isStr(o.buyer) ||
      (o.label !== undefined && !isStr(o.label)) ||
      !isStr(o.note) ||
      !isInt(o.amountCents) ||
      !['open', 'accepted', 'rejected'].includes(o.status as string) ||
      !Array.isArray(o.items) ||
      !(o.items as Record<string, unknown>[]).every((it) => isStr(it.cardId) && isStr(it.name) && isInt(it.quantity, 1))
    )
      errors.push(`Tarjous ${i + 1}: virheellinen rakenne`);
  });
  const sel = (d.selection ?? {}) as Record<string, unknown>;
  if (typeof sel !== 'object' || Array.isArray(sel) || !Object.values(sel).every((q) => isInt(q, 1)))
    errors.push('Valinta on virheellinen.');
  if (errors.length) return { ok: false, errors: errors.slice(0, 20).concat(errors.length > 20 ? [`…ja ${errors.length - 20} muuta`] : []) };
  const cards = (d.cards as Card[]).map((c) => ({ ...c, tag: c.tag ?? '' }));
  return { ok: true, backup: { ...(d as unknown as Backup), cards, offers: (d.offers as Offer[] | undefined) ?? [], selection: sel as Selection } };
}

export interface Counts {
  cards: number;
  pieces: number;
  collections: number;
  sales: number;
  offers: number;
}

export function countsOf(b: Pick<Backup, 'cards' | 'collections' | 'sales' | 'offers'>): Counts {
  return {
    cards: b.cards.length,
    pieces: b.cards.reduce((s, c) => s + c.quantity, 0),
    collections: b.collections.length,
    sales: b.sales.length,
    offers: b.offers?.length ?? 0,
  };
}

export async function currentCounts(): Promise<Counts> {
  const [cards, collections, sales, offers] = await Promise.all([db.cards.toArray(), db.collections.count(), db.sales.count(), db.offers.count()]);
  return { cards: cards.length, pieces: cards.reduce((s, c) => s + c.quantity, 0), collections, sales, offers };
}

/** Korvaa koko data varmuuskopiolla. Valinnasta pudotetaan kortit, joita ei ole. */
export async function importAll(b: Backup): Promise<void> {
  await db.transaction('rw', db.cards, db.collections, db.sales, db.offers, db.meta, async () => {
    await Promise.all([db.cards.clear(), db.collections.clear(), db.sales.clear(), db.offers.clear()]);
    await db.offers.bulkAdd(b.offers ?? []);
    await db.cards.bulkAdd(b.cards);
    await db.collections.bulkAdd(b.collections);
    await db.sales.bulkAdd(b.sales);
    const ids = new Set(b.cards.map((c) => c.id));
    const sel: Selection = {};
    for (const [id, q] of Object.entries(b.selection)) if (ids.has(id)) sel[id] = q;
    await db.meta.put({ key: 'selection', value: sel });
  });
}
