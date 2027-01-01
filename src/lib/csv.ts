import { cardKey, compareOffer } from './calc';
import { parseDate, safeUrl } from './market';
import { db, newId } from './db';
import { centsToCsv, parseEuro } from './money';
import { CONDITIONS, type Card, type Condition } from './types';

/**
 * Korttien CSV-muoto (Excel-yhteensopiva): puolipiste-erotin, UTF-8 BOM, CRLF-rivinvaihdot.
 * Sarakkeet tunnistetaan otsikon nimestä, joten järjestys on vapaa ja sarakkeita voi jättää pois.
 *  - Rivi, jonka id löytyy sovelluksesta, päivittää kortin (vain tiedostossa olevat sarakkeet).
 *  - Rivi ilman id:tä (tai tuntemattomalla id:llä) lisätään uutena; silloin nimi, kunto ja hinta ovat pakollisia.
 */
export const CSV_COLUMNS = [
  'id',
  'tunniste',
  'nimi',
  'setti',
  'numero',
  'kieli',
  'kunto',
  'hinta',
  'alaraja',
  'kpl',
  'muistiinpano',
  'markkina_kunto',
  'markkina_min',
  'markkina_max',
  'markkina_ka',
  'markkina_mediaani',
  'markkina_otos',
  'markkina_pvm',
  'cardmarket',
  'pricecharting',
  'pricecharting_raw',
  'pricecharting_psa5',
  'pricecharting_psa9',
  'pricecharting_psa10',
] as const;
/** Vain tuonnissa: rivit, joilla on sama kokoelman nimi, kootaan nimetyksi kokoelmaksi. */
type Column = (typeof CSV_COLUMNS)[number] | 'kokoelma';

const ALIASES: Record<string, Column> = {
  id: 'id',
  tunniste: 'tunniste',
  'oma tunniste': 'tunniste',
  tag: 'tunniste',
  nimi: 'nimi',
  name: 'nimi',
  setti: 'setti',
  set: 'setti',
  numero: 'numero',
  number: 'numero',
  nro: 'numero',
  kieli: 'kieli',
  language: 'kieli',
  kunto: 'kunto',
  condition: 'kunto',
  hinta: 'hinta',
  'hinta-arvio': 'hinta',
  arvio: 'hinta',
  price: 'hinta',
  alaraja: 'alaraja',
  alarajahinta: 'alaraja',
  floor: 'alaraja',
  kpl: 'kpl',
  'kappalemäärä': 'kpl',
  'määrä': 'kpl',
  quantity: 'kpl',
  muistiinpano: 'muistiinpano',
  note: 'muistiinpano',
  kokoelma: 'kokoelma',
  collection: 'kokoelma',
  markkina_kunto: 'markkina_kunto',
  market_condition: 'markkina_kunto',
  markkina_min: 'markkina_min',
  market_low: 'markkina_min',
  markkina_max: 'markkina_max',
  market_high: 'markkina_max',
  markkina_ka: 'markkina_ka',
  markkina_keskiarvo: 'markkina_ka',
  market_mean: 'markkina_ka',
  markkina_mediaani: 'markkina_mediaani',
  market_median: 'markkina_mediaani',
  markkina_otos: 'markkina_otos',
  market_count: 'markkina_otos',
  markkina_pvm: 'markkina_pvm',
  market_date: 'markkina_pvm',
  cardmarket: 'cardmarket',
  cardmarket_url: 'cardmarket',
  pricecharting: 'pricecharting',
  pricecharting_url: 'pricecharting',
  pricecharting_raw: 'pricecharting_raw',
  pc_raw: 'pricecharting_raw',
  pricecharting_ungraded: 'pricecharting_raw',
  pricecharting_psa5: 'pricecharting_psa5',
  pc_psa5: 'pricecharting_psa5',
  pricecharting_psa9: 'pricecharting_psa9',
  pc_psa9: 'pricecharting_psa9',
  pricecharting_psa10: 'pricecharting_psa10',
  pc_psa10: 'pricecharting_psa10',
};

// ---------- Vienti ----------

function csvField(v: string): string {
  return /[;"\r\n]/.test(v) || v !== v.trim() ? `"${v.replace(/"/g, '""')}"` : v;
}

export function cardsToCsv(cards: Card[]): string {
  const rows = [CSV_COLUMNS.join(';')];
  for (const c of cards) {
    rows.push(
      [
        c.id,
        c.tag ?? '',
        c.name,
        c.set,
        c.number,
        c.language,
        c.condition,
        centsToCsv(c.priceCents),
        centsToCsv(c.floorCents),
        String(c.quantity),
        c.note,
        c.marketCondition ?? '',
        centsToCsv(c.marketLowCents ?? null),
        centsToCsv(c.marketHighCents ?? null),
        centsToCsv(c.marketMeanCents ?? null),
        centsToCsv(c.marketMedianCents ?? null),
        c.marketCount == null ? '' : String(c.marketCount),
        c.marketDate ?? '',
        c.cardmarketUrl ?? '',
        c.pricechartingUrl ?? '',
        centsToCsv(c.pcRawCents ?? null),
        centsToCsv(c.pcPsa5Cents ?? null),
        centsToCsv(c.pcPsa9Cents ?? null),
        centsToCsv(c.pcPsa10Cents ?? null),
      ]
        .map(csvField)
        .join(';'),
    );
  }
  return '﻿' + rows.join('\r\n') + '\r\n';
}

// ---------- Jäsennys ----------

/** Jäsentää CSV-tekstin riveiksi. Tukee lainausmerkkejä, rivinvaihtoja kentissä, BOMia ja CRLF:ää. */
export function parseCsv(text: string, delimiter?: string): string[][] {
  let s = text.replace(/^﻿/, '');
  const firstLine = s.split(/\r?\n/, 1)[0] ?? '';
  const delim = delimiter ?? (firstLine.includes(';') ? ';' : firstLine.includes('\t') ? '\t' : ',');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inQuotes) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += ch;
    } else if (ch === '"' && field === '') inQuotes = true;
    else if (ch === delim) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ''));
}

// ---------- Tuonnin suunnitelma ----------

export const MARKET_FIELDS = [
  'marketCondition',
  'marketLowCents',
  'marketHighCents',
  'marketMeanCents',
  'marketMedianCents',
  'marketCount',
  'marketDate',
] as const;
export const LINK_FIELDS = ['cardmarketUrl', 'pricechartingUrl'] as const;
export const PC_FIELDS = ['pcRawCents', 'pcPsa5Cents', 'pcPsa9Cents', 'pcPsa10Cents'] as const;
type MarketField = (typeof MARKET_FIELDS)[number] | (typeof LINK_FIELDS)[number] | (typeof PC_FIELDS)[number];

export type CardFields = Pick<Card, 'tag' | 'name' | 'set' | 'number' | 'language' | 'condition' | 'priceCents' | 'floorCents' | 'quantity' | 'note'> &
  Required<Pick<Card, MarketField>>;
type FieldName = keyof CardFields;

const TEXT_DEFAULT = new Set<FieldName>(['tag', 'marketCondition', 'marketDate', 'cardmarketUrl', 'pricechartingUrl']);
const NULL_DEFAULT = new Set<FieldName>(['marketLowCents', 'marketHighCents', 'marketMeanCents', 'marketMedianCents', 'marketCount', ...PC_FIELDS]);

/** Kortin kentän arvo; vanhoilta korteilta puuttuvat kentät tulkitaan tyhjiksi. */
function currentValue(c: Card, key: FieldName): CardFields[FieldName] {
  const v = (c as unknown as Record<string, unknown>)[key];
  if (v === undefined && TEXT_DEFAULT.has(key)) return '';
  if (v === undefined && NULL_DEFAULT.has(key)) return null;
  return v as CardFields[FieldName];
}

export const FIELD_LABELS: Record<FieldName, string> = {
  tag: 'oma tunniste',
  name: 'nimi',
  set: 'setti',
  number: 'numero',
  language: 'kieli',
  condition: 'kunto',
  priceCents: 'hinta',
  floorCents: 'alaraja',
  quantity: 'kpl',
  note: 'muistiinpano',
  marketCondition: 'markkinahinnan kunto',
  marketLowCents: 'markkina min',
  marketHighCents: 'markkina max',
  marketMeanCents: 'markkina ka',
  marketMedianCents: 'markkina mediaani',
  marketCount: 'markkina otos',
  marketDate: 'markkina pvm',
  cardmarketUrl: 'Cardmarket-linkki',
  pricechartingUrl: 'PriceCharting-linkki',
  pcRawCents: 'PriceCharting raw',
  pcPsa5Cents: 'PriceCharting PSA 5',
  pcPsa9Cents: 'PriceCharting PSA 9',
  pcPsa10Cents: 'PriceCharting PSA 10',
};

const COLUMN_TO_FIELD: Record<Exclude<Column, 'id' | 'kokoelma'>, FieldName> = {
  tunniste: 'tag',
  nimi: 'name',
  setti: 'set',
  numero: 'number',
  kieli: 'language',
  kunto: 'condition',
  hinta: 'priceCents',
  alaraja: 'floorCents',
  kpl: 'quantity',
  muistiinpano: 'note',
  markkina_kunto: 'marketCondition',
  markkina_min: 'marketLowCents',
  markkina_max: 'marketHighCents',
  markkina_ka: 'marketMeanCents',
  markkina_mediaani: 'marketMedianCents',
  markkina_otos: 'marketCount',
  markkina_pvm: 'marketDate',
  cardmarket: 'cardmarketUrl',
  pricecharting: 'pricechartingUrl',
  pricecharting_raw: 'pcRawCents',
  pricecharting_psa5: 'pcPsa5Cents',
  pricecharting_psa9: 'pcPsa9Cents',
  pricecharting_psa10: 'pcPsa10Cents',
};

export interface FieldChange {
  field: FieldName;
  from: CardFields[FieldName];
  to: CardFields[FieldName];
}

export type PlanKind = 'new' | 'update' | 'unchanged' | 'duplicate' | 'error';

export interface PlanRow {
  /** Rivinumero tiedostossa (otsikko on rivi 1). */
  line: number;
  kind: PlanKind;
  /** Uuden kortin id (tiedostosta tai luotu). */
  id?: string;
  fields?: Partial<CardFields>;
  existing?: Card;
  changes?: FieldChange[];
  /** Kokoelma, johon rivin kortti liitetään (sarake "kokoelma"). */
  collection?: string;
  /** Kokoelmaan tuleva määrä: rivin kpl, tai kortin nykyinen määrä jos kpl puuttuu. */
  collectionQty?: number;
  errors: string[];
}

export interface ImportPlan {
  rows: PlanRow[];
  /** Otsikon virheet: tuntemattomat tai puuttuvat sarakkeet. */
  headerErrors: string[];
  unknownColumns: string[];
  counts: Record<PlanKind, number>;
}

function parseRowFields(cols: (Column | null)[], cells: string[]): { id: string; collection: string; fields: Partial<CardFields>; errors: string[] } {
  const fields: Partial<CardFields> = {};
  const errors: string[] = [];
  let id = '';
  let collection = '';
  cols.forEach((col, i) => {
    if (!col) return;
    const raw = (cells[i] ?? '').trim();
    switch (col) {
      case 'id':
        id = raw;
        break;
      case 'kokoelma':
        collection = raw;
        break;
      case 'tunniste':
      case 'nimi':
      case 'setti':
      case 'numero':
      case 'kieli':
      case 'muistiinpano':
        fields[COLUMN_TO_FIELD[col] as 'name'] = raw;
        break;
      case 'kunto': {
        const k = raw.toUpperCase();
        if (raw === '') break;
        if ((CONDITIONS as readonly string[]).includes(k)) fields.condition = k as Condition;
        else errors.push(`Tuntematon kunto "${raw}" (sallitut: ${CONDITIONS.join(', ')})`);
        break;
      }
      case 'hinta': {
        if (raw === '') break;
        const v = parseEuro(raw);
        if (v === null) errors.push(`Virheellinen hinta "${raw}"`);
        else fields.priceCents = v;
        break;
      }
      case 'alaraja': {
        if (raw === '') {
          fields.floorCents = null;
          break;
        }
        const v = parseEuro(raw);
        if (v === null) errors.push(`Virheellinen alaraja "${raw}"`);
        else fields.floorCents = v;
        break;
      }
      case 'kpl': {
        if (raw === '') break;
        if (!/^\d+$/.test(raw)) errors.push(`Virheellinen kappalemäärä "${raw}"`);
        else fields.quantity = Number(raw);
        break;
      }
      case 'markkina_kunto': {
        const k = raw.toUpperCase();
        if (raw === '' || (CONDITIONS as readonly string[]).includes(k)) fields.marketCondition = k;
        else errors.push(`Tuntematon markkinahinnan kunto "${raw}"`);
        break;
      }
      case 'markkina_min':
      case 'markkina_max':
      case 'markkina_ka':
      case 'markkina_mediaani':
      case 'pricecharting_raw':
      case 'pricecharting_psa5':
      case 'pricecharting_psa9':
      case 'pricecharting_psa10': {
        const key = COLUMN_TO_FIELD[col] as 'marketLowCents';
        if (raw === '') {
          fields[key] = null;
          break;
        }
        const v = parseEuro(raw);
        if (v === null) errors.push(`Virheellinen summa sarakkeessa ${col}: "${raw}"`);
        else fields[key] = v;
        break;
      }
      case 'markkina_otos': {
        if (raw === '') fields.marketCount = null;
        else if (!/^\d+$/.test(raw)) errors.push(`Virheellinen otos "${raw}"`);
        else fields.marketCount = Number(raw);
        break;
      }
      case 'markkina_pvm': {
        if (raw === '') {
          fields.marketDate = '';
          break;
        }
        const d = parseDate(raw);
        if (d === null) errors.push(`Virheellinen päivämäärä "${raw}" (muoto 30.12.2026 tai 2026-12-30)`);
        else fields.marketDate = d;
        break;
      }
      case 'cardmarket':
      case 'pricecharting': {
        const key = COLUMN_TO_FIELD[col] as 'cardmarketUrl';
        if (raw === '') {
          fields[key] = '';
          break;
        }
        const u = safeUrl(raw);
        if (u === null) errors.push(`Linkin pitää alkaa https:// (${col})`);
        else fields[key] = u;
        break;
      }
    }
  });
  return { id, collection, fields, errors };
}

export function planCsvImport(text: string, existingCards: Card[]): ImportPlan {
  const table = parseCsv(text);
  const counts: Record<PlanKind, number> = { new: 0, update: 0, unchanged: 0, duplicate: 0, error: 0 };
  const plan: ImportPlan = { rows: [], headerErrors: [], unknownColumns: [], counts };
  if (table.length === 0) {
    plan.headerErrors.push('Tiedosto on tyhjä.');
    return plan;
  }
  const header = table[0].map((h) => h.trim().toLocaleLowerCase('fi'));
  const cols: (Column | null)[] = header.map((h) => ALIASES[h] ?? null);
  header.forEach((h, i) => {
    if (!cols[i] && h !== '') plan.unknownColumns.push(table[0][i].trim());
  });
  const seen = new Set<Column>();
  cols.forEach((c, i) => {
    if (!c) return;
    if (seen.has(c)) {
      plan.headerErrors.push(`Sarake "${table[0][i].trim()}" on kahteen kertaan.`);
      cols[i] = null;
    }
    seen.add(c);
  });
  if (!seen.has('id') && !seen.has('nimi')) {
    plan.headerErrors.push('Otsikkorivi puuttuu tai siinä ei ole id- eikä nimi-saraketta.');
    return plan;
  }

  const byId = new Map(existingCards.map((c) => [c.id, c]));
  const byKey = new Map(existingCards.map((c) => [cardKey(c), c]));

  table.slice(1).forEach((cells, idx) => {
    const line = idx + 2;
    const { id, collection, fields, errors } = parseRowFields(cols, cells);
    const existing = id ? byId.get(id) : undefined;
    const col = collection ? { collection } : {};
    if (existing) {
      if (fields.name !== undefined && fields.name === '') errors.push('Nimi ei voi olla tyhjä.');
      if (errors.length) {
        plan.rows.push({ line, kind: 'error', id, fields, existing, errors });
        return;
      }
      const changes: FieldChange[] = [];
      for (const key of Object.keys(fields) as FieldName[]) {
        const from = currentValue(existing, key);
        if (fields[key] !== from) changes.push({ field: key, from, to: fields[key]! });
      }
      plan.rows.push({ line, kind: changes.length ? 'update' : 'unchanged', id, fields, existing, changes, errors, ...col, collectionQty: fields.quantity ?? existing.quantity });
      return;
    }
    if (!fields.name) errors.push('Nimi puuttuu.');
    if (fields.condition === undefined && !errors.some((e) => e.startsWith('Tuntematon kunto'))) errors.push('Kunto puuttuu.');
    if (fields.priceCents === undefined && !errors.some((e) => e.startsWith('Virheellinen hinta'))) errors.push('Hinta puuttuu.');
    if (errors.length) {
      plan.rows.push({ line, kind: 'error', fields, errors });
      return;
    }
    const full: CardFields = {
      tag: fields.tag ?? '',
      name: fields.name!,
      set: fields.set ?? '',
      number: fields.number ?? '',
      language: fields.language ?? '',
      condition: fields.condition!,
      priceCents: fields.priceCents!,
      floorCents: fields.floorCents ?? null,
      quantity: fields.quantity ?? 1,
      note: fields.note ?? '',
      marketCondition: fields.marketCondition ?? '',
      marketLowCents: fields.marketLowCents ?? null,
      marketHighCents: fields.marketHighCents ?? null,
      marketMeanCents: fields.marketMeanCents ?? null,
      marketMedianCents: fields.marketMedianCents ?? null,
      pcRawCents: fields.pcRawCents ?? null,
      pcPsa5Cents: fields.pcPsa5Cents ?? null,
      pcPsa9Cents: fields.pcPsa9Cents ?? null,
      pcPsa10Cents: fields.pcPsa10Cents ?? null,
      marketCount: fields.marketCount ?? null,
      marketDate: fields.marketDate ?? '',
      cardmarketUrl: fields.cardmarketUrl ?? '',
      pricechartingUrl: fields.pricechartingUrl ?? '',
    };
    const dup = byKey.get(cardKey(full));
    plan.rows.push({ line, kind: dup ? 'duplicate' : 'new', id: id || newId(), fields: full, existing: dup, errors, ...col, collectionQty: full.quantity });
  });
  for (const r of plan.rows) counts[r.kind]++;
  return plan;
}

export interface PriceChange {
  fromCents: number;
  toCents: number;
  diffCents: number;
  /** Muutos prosentteina vanhasta hinnasta; null, jos vanha hinta oli 0. */
  percent: number | null;
}

/** Päivitysrivin hinta-arvion muutos, tai null jos hinta ei muutu. */
export function priceChange(row: PlanRow): PriceChange | null {
  const ch = row.changes?.find((c) => c.field === 'priceCents');
  if (!ch) return null;
  const fromCents = ch.from as number;
  const toCents = ch.to as number;
  const { diffCents, percent } = compareOffer(fromCents, toCents);
  return { fromCents, toCents, diffCents, percent };
}

/** Järjestä päivitysrivit suurimmasta hinnanmuutoksesta (euroina) alkaen. Rivit ilman hinnanmuutosta viimeisinä. */
export function sortByPriceChange(rows: PlanRow[]): PlanRow[] {
  return rows
    .map((r, i) => ({ r, i, d: priceChange(r) }))
    .sort((a, b) => {
      if (a.d && b.d) return Math.abs(b.d.diffCents) - Math.abs(a.d.diffCents) || a.i - b.i;
      if (a.d) return -1;
      if (b.d) return 1;
      return a.i - b.i;
    })
    .map((x) => x.r);
}

/** Kokoelmat, jotka tuonti luo tai joita se täydentää: nimi → rivien määrä. */
export function planCollections(plan: ImportPlan, excluded?: Set<number>): { name: string; rows: number; pieces: number }[] {
  const m = new Map<string, { name: string; rows: number; pieces: number }>();
  for (const r of plan.rows) {
    if (!r.collection || r.kind === 'error' || excluded?.has(r.line)) continue;
    const e = m.get(r.collection) ?? { name: r.collection, rows: 0, pieces: 0 };
    e.rows++;
    e.pieces += r.collectionQty ?? 0;
    m.set(r.collection, e);
  }
  return [...m.values()];
}

/** Tuplarivin käsittely: lisää uutena, kasvata olemassa olevan määrää, tai ohita. */
export type DuplicateAction = 'skip' | 'add' | 'increase';

export interface ApplyOptions {
  /** Rivit (rivinumero), jotka jätetään tuomatta. */
  excluded?: Set<number>;
  /** Tuplarivien käsittely rivinumeroittain; oletus "skip". */
  duplicateActions?: Map<number, DuplicateAction>;
}

export interface ApplyResult {
  added: number;
  updated: number;
  increased: number;
  skipped: number;
  /** Uudet kokoelmat ja täydennetyt olemassa olevat kokoelmat. */
  collectionsCreated: number;
  collectionsUpdated: number;
}

export async function applyCsvImport(plan: ImportPlan, opts: ApplyOptions = {}): Promise<ApplyResult> {
  const res: ApplyResult = { added: 0, updated: 0, increased: 0, skipped: 0, collectionsCreated: 0, collectionsUpdated: 0 };
  const now = Date.now();
  await db.transaction('rw', db.cards, db.collections, async () => {
    // Kokoelman nimi → (kortin id → määrä)
    const colItems = new Map<string, Map<string, number>>();
    const join = (row: PlanRow, cardId: string) => {
      if (!row.collection) return;
      const items = colItems.get(row.collection) ?? new Map<string, number>();
      items.set(cardId, (items.get(cardId) ?? 0) + Math.max(1, row.collectionQty ?? 1));
      colItems.set(row.collection, items);
    };

    for (const row of plan.rows) {
      if (opts.excluded?.has(row.line) || row.kind === 'error') {
        res.skipped++;
        continue;
      }
      if (row.kind === 'unchanged' && row.existing) {
        res.skipped++;
        join(row, row.existing.id);
        continue;
      }
      if (row.kind === 'update' && row.existing) {
        const patch: Partial<Card> = { updatedAt: now };
        for (const ch of row.changes ?? []) (patch as Record<string, unknown>)[ch.field] = ch.to;
        await db.cards.update(row.existing.id, patch);
        res.updated++;
        join(row, row.existing.id);
        continue;
      }
      const f = row.fields as CardFields;
      if (row.kind === 'duplicate') {
        const action = opts.duplicateActions?.get(row.line) ?? 'skip';
        if (action === 'skip') {
          res.skipped++;
          if (row.existing) join(row, row.existing.id);
          continue;
        }
        if (action === 'increase' && row.existing) {
          const cur = await db.cards.get(row.existing.id);
          if (cur) {
            await db.cards.update(cur.id, { quantity: cur.quantity + f.quantity, updatedAt: now });
            res.increased++;
            join(row, cur.id);
            continue;
          }
        }
      }
      let id = row.id ?? newId();
      if (await db.cards.get(id)) id = newId();
      await db.cards.add({ ...f, id, createdAt: now, updatedAt: now });
      res.added++;
      join(row, id);
    }

    // Kokoelmat: samanniminen olemassa oleva kokoelma täydennetään, muuten luodaan uusi.
    const existingCols = await db.collections.toArray();
    for (const [name, items] of colItems) {
      const found = existingCols.find((c) => c.name.trim().toLocaleLowerCase('fi') === name.toLocaleLowerCase('fi'));
      if (found) {
        const merged = new Map(found.items.map((i) => [i.cardId, i.quantity]));
        for (const [cardId, q] of items) merged.set(cardId, Math.max(merged.get(cardId) ?? 0, q));
        await db.collections.update(found.id, { items: [...merged].map(([cardId, quantity]) => ({ cardId, quantity })) });
        res.collectionsUpdated++;
      } else {
        await db.collections.add({
          id: newId(),
          name,
          items: [...items].map(([cardId, quantity]) => ({ cardId, quantity })),
          bundlePriceCents: null,
          createdAt: now,
        });
        res.collectionsCreated++;
      }
    }
  });
  return res;
}
