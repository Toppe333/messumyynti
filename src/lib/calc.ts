import type { Card, Collection, Selection } from './types';

export interface SelectionLine {
  card: Card;
  quantity: number;
}

/** Valinnan rivit; poistetut kortit ohitetaan. Järjestys nimen mukaan. */
export function selectionLines(selection: Selection, cardsById: Map<string, Card>): SelectionLine[] {
  const lines: SelectionLine[] = [];
  for (const [id, qty] of Object.entries(selection)) {
    const card = cardsById.get(id);
    if (card && qty > 0) lines.push({ card, quantity: qty });
  }
  return lines.sort((a, b) => a.card.name.localeCompare(b.card.name, 'fi'));
}

export function countPieces(lines: SelectionLine[]): number {
  return lines.reduce((s, l) => s + l.quantity, 0);
}

export function totalEstimate(lines: SelectionLine[]): number {
  return lines.reduce((s, l) => s + l.card.priceCents * l.quantity, 0);
}

export interface FloorSummary {
  /** Alarajojen summa niiltä riveiltä, joilla alaraja on. */
  totalCents: number;
  /** Onko alaraja jokaisella valitulla kortilla. */
  complete: boolean;
  /** Montako riviä (eri korttia) jää ilman alarajaa. */
  missingLines: number;
  coveredLines: number;
}

export function floorSummary(lines: SelectionLine[]): FloorSummary {
  let totalCents = 0;
  let missingLines = 0;
  for (const l of lines) {
    if (l.card.floorCents === null) missingLines++;
    else totalCents += l.card.floorCents * l.quantity;
  }
  return { totalCents, complete: missingLines === 0, missingLines, coveredLines: lines.length - missingLines };
}

/** Pyöristys lähimpään kokonaislukuun, puolikkaat poispäin nollasta (−2,5 → −3). */
function roundHalfAway(x: number): number {
  return Math.sign(x) * Math.round(Math.abs(x));
}

export interface OfferComparison {
  diffCents: number;
  /** Ero prosentteina vertailukohdasta, kokonaislukuna. null, jos vertailukohta on 0. */
  percent: number | null;
}

/** Arvio 120 €, tarjous 100 € → −20 €, −17 %. */
export function compareOffer(referenceCents: number, offerCents: number): OfferComparison {
  const diffCents = offerCents - referenceCents;
  const percent = referenceCents === 0 ? null : roundHalfAway((diffCents / referenceCents) * 100);
  return { diffCents, percent: percent === 0 ? 0 : percent };
}

export function formatPercent(p: number): string {
  if (p > 0) return `+${p} %`;
  if (p < 0) return `−${Math.abs(p)} %`;
  return '0 %';
}

/** Vastaako valinta kokoelmaa täsmälleen (samat kortit, samat määrät). */
export function selectionMatchesCollection(selection: Selection, collection: Collection): boolean {
  const sel = Object.entries(selection).filter(([, q]) => q > 0);
  if (sel.length !== collection.items.length || sel.length === 0) return false;
  const want = new Map(collection.items.map((i) => [i.cardId, i.quantity]));
  return sel.every(([id, q]) => want.get(id) === q);
}

export interface Shortage {
  cardId: string;
  name: string;
  need: number;
  have: number;
  deleted: boolean;
}

/** Kokoelman kortit, joita ei ole varastossa riittävästi. */
export function collectionShortages(collection: Collection, cardsById: Map<string, Card>): Shortage[] {
  const out: Shortage[] = [];
  for (const item of collection.items) {
    const card = cardsById.get(item.cardId);
    if (!card) out.push({ cardId: item.cardId, name: '(poistettu kortti)', need: item.quantity, have: 0, deleted: true });
    else if (card.quantity < item.quantity)
      out.push({ cardId: card.id, name: card.name, need: item.quantity, have: card.quantity, deleted: false });
  }
  return out;
}

/** Kokoelman korttien yhteisarvo nykyisillä hinta-arvioilla (poistetut ohitetaan). */
export function collectionValue(collection: Collection, cardsById: Map<string, Card>): number {
  return collection.items.reduce((s, i) => {
    const c = cardsById.get(i.cardId);
    return c ? s + c.priceCents * i.quantity : s;
  }, 0);
}

/** Lisää kokoelman valintaan: kunkin kortin määräksi vähintään kokoelman määrä, enintään varasto. */
export function mergeCollectionIntoSelection(
  selection: Selection,
  collection: Collection,
  cardsById: Map<string, Card>,
): Selection {
  const next: Selection = { ...selection };
  for (const item of collection.items) {
    const card = cardsById.get(item.cardId);
    if (!card || card.quantity <= 0) continue;
    const wanted = Math.max(next[item.cardId] ?? 0, item.quantity);
    next[item.cardId] = Math.min(wanted, card.quantity);
  }
  return next;
}

/** Tunniste tuplien tunnistamiseen: nimi, setti, numero, kieli ja kunto. */
export function cardKey(c: Pick<Card, 'name' | 'set' | 'number' | 'language' | 'condition'> & { tag?: string }): string {
  const n = (s: string) => s.trim().toLocaleLowerCase('fi').replace(/\s+/g, ' ');
  return [n(c.name), n(c.set), n(c.number), n(c.language), c.condition, n(c.tag ?? '')].join('|');
}

/** Haku: kaikkien sanojen pitää osua nimeen, settiin tai numeroon. Ääkköset ja aksentit ohitetaan. */
export function normalizeSearch(s: string): string {
  return s
    .toLocaleLowerCase('fi')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim();
}

/** Haku: jokaisen sanan pitää osua nimeen, settiin tai numeroon, tai olla täsmälleen kortin oma tunniste. */
export function matchesSearch(card: Card, query: string, knownTags: Set<string> = new Set()): boolean {
  const q = normalizeSearch(query);
  if (!q) return true;
  const hay = normalizeSearch(`${card.name} ${card.set} ${card.number} #${card.number}`);
  const tag = normalizeSearch(card.tag ?? '');
  return q.split(/\s+/).every((t) => {
    if (tag !== '' && t === tag) return true;
    // Yksimerkkinen sana, joka on jonkin kortin tunniste, rajaa vain tunnisteeseen ("charmander a").
    if (t.length === 1 && knownTags.has(t)) return false;
    return hay.includes(t);
  });
}

/**
 * Hae kortit. Jos koko haku on täsmälleen jonkin kortin oma tunniste (esim. "a"),
 * näytetään vain kortit, joilla on se tunniste. Muuten tavallinen haku.
 */
export function searchCards(cards: Card[], query: string): Card[] {
  const q = normalizeSearch(query);
  if (!q) return cards;
  const tags = new Set(cards.map((c) => normalizeSearch(c.tag ?? '')).filter(Boolean));
  if (tags.has(q)) return cards.filter((c) => normalizeSearch(c.tag ?? '') === q);
  return cards.filter((c) => matchesSearch(c, query, tags));
}

/** Kortin nimi tunnisteen kanssa: "Ditto (Charmander) [a]". */
export function displayName(c: { name: string; tag?: string }): string {
  return c.tag ? `${c.name} [${c.tag}]` : c.name;
}

/** Seuraava tunniste sarjassa: a → b, z → aa ei tueta (palauttaa tyhjän), 1 → 2, 09 → 10. */
export function nextTag(tag: string): string {
  const t = tag.trim();
  if (/^\d+$/.test(t)) return String(Number(t) + 1).padStart(t.length, '0');
  if (/^[a-y]$/.test(t)) return String.fromCharCode(t.charCodeAt(0) + 1);
  if (/^[A-Y]$/.test(t)) return String.fromCharCode(t.charCodeAt(0) + 1);
  return '';
}
