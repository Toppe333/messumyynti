import type { Card, Collection, Offer } from './types';

/** Mihin arvoon tarjouksia verrataan: oma hinta-arvio tai Cardmarketin mediaani (jos haettu). */
export type ValueBasis = 'estimate' | 'median';

export function cardValue(c: Card, basis: ValueBasis): number {
  if (basis === 'median' && c.marketMedianCents != null) return c.marketMedianCents;
  return c.priceCents;
}

/** Prosentti kokonaislukuna, puolikkaat pois nollasta. */
function pct(part: number, whole: number): number | null {
  if (whole <= 0) return null;
  return Math.round((part / whole) * 100);
}

export interface OfferEval {
  /** Tarjottujen korttien arvo yhteensä. */
  valueCents: number;
  /** Tarjous prosentteina tarjottujen korttien arvosta. Vertailuluku: suurempi on parempi. */
  ratioPercent: number | null;
  /** Kortit, jotka on poistettu sovelluksesta tarjouksen jälkeen (niiden arvoa ei tiedetä). */
  deleted: string[];
  /** Kortit, joita ei ole enää riittävästi varastossa (esim. myyty muualle). */
  unavailable: string[];
}

const label = (name: string, tag?: string) => (tag ? `${name} [${tag}]` : name);

export function evaluateOffer(offer: Offer, cardsById: Map<string, Card>, basis: ValueBasis): OfferEval {
  let valueCents = 0;
  const deleted: string[] = [];
  const unavailable: string[] = [];
  for (const it of offer.items) {
    const c = cardsById.get(it.cardId);
    if (!c) {
      deleted.push(label(it.name, it.tag));
      continue;
    }
    valueCents += cardValue(c, basis) * it.quantity;
    if (c.quantity < it.quantity) unavailable.push(label(c.name, c.tag));
  }
  return { valueCents, ratioPercent: deleted.length ? null : pct(offer.amountCents, valueCents), deleted, unavailable };
}

export interface RemainingCard {
  cardId: string;
  name: string;
  tag?: string;
  quantity: number;
  valueCents: number;
}

export interface CollectionOfferEval extends OfferEval {
  offer: Offer;
  /** inside: kaikki tarjouksen kortit kuuluvat kokoelmaan. partial: mukana myös muita kortteja. */
  relation: 'inside' | 'partial';
  collectionValueCents: number;
  /** Tarjottujen korttien osuus kokoelman arvosta (vain inside). */
  sharePercent: number | null;
  /** Kokoelman kortit, jotka jäävät tarjouksen ulkopuolelle. */
  remaining: RemainingCard[];
  remainingValueCents: number;
  /** Tarjous + jäljelle jäävien arvo: paljonko kokoelmasta saisi kaikkiaan (vain inside). */
  outcomeCents: number | null;
  /** Kokoelman ulkopuoliset kortit (partial). */
  outside: string[];
}

export function collectionValueBy(collection: Collection, cardsById: Map<string, Card>, basis: ValueBasis): number {
  return collection.items.reduce((s, it) => {
    const c = cardsById.get(it.cardId);
    return c ? s + cardValue(c, basis) * it.quantity : s;
  }, 0);
}

/** Kokoelman kortin osuus kokoelman arvosta, prosentteina. */
export function cardShares(collection: Collection, cardsById: Map<string, Card>, basis: ValueBasis): Map<string, number | null> {
  const total = collectionValueBy(collection, cardsById, basis);
  const m = new Map<string, number | null>();
  for (const it of collection.items) {
    const c = cardsById.get(it.cardId);
    m.set(it.cardId, c ? pct(cardValue(c, basis) * it.quantity, total) : null);
  }
  return m;
}

/** Tarjoukset, joissa on ainakin yksi kokoelman kortti. Paras vertailuluku ensin. */
export function offersForCollection(collection: Collection, offers: Offer[], cardsById: Map<string, Card>, basis: ValueBasis): CollectionOfferEval[] {
  const inCol = new Map(collection.items.map((i) => [i.cardId, i.quantity]));
  const total = collectionValueBy(collection, cardsById, basis);
  const out: CollectionOfferEval[] = [];
  for (const offer of offers) {
    if (!offer.items.some((i) => inCol.has(i.cardId))) continue;
    const ev = evaluateOffer(offer, cardsById, basis);
    const outside = offer.items.filter((i) => !inCol.has(i.cardId)).map((i) => label(cardsById.get(i.cardId)?.name ?? i.name, i.tag));
    const relation = outside.length ? 'partial' : 'inside';
    const offered = new Map<string, number>();
    for (const i of offer.items) offered.set(i.cardId, (offered.get(i.cardId) ?? 0) + i.quantity);
    const remaining: RemainingCard[] = [];
    for (const it of collection.items) {
      const left = it.quantity - (offered.get(it.cardId) ?? 0);
      const c = cardsById.get(it.cardId);
      if (left > 0 && c) remaining.push({ cardId: c.id, name: c.name, tag: c.tag || undefined, quantity: left, valueCents: cardValue(c, basis) * left });
    }
    const remainingValueCents = remaining.reduce((s, r) => s + r.valueCents, 0);
    const inside = relation === 'inside' && ev.deleted.length === 0;
    out.push({
      ...ev,
      offer,
      relation,
      collectionValueCents: total,
      sharePercent: inside ? pct(ev.valueCents, total) : null,
      remaining,
      remainingValueCents,
      outcomeCents: inside ? offer.amountCents + remainingValueCents : null,
      outside,
    });
  }
  // Kokonaan kokoelman sisällä olevat ennen osittaisia (saman tilan sisällä).
  return sortOffers(out).sort((a, b) => STATUS_ORDER[a.offer.status] - STATUS_ORDER[b.offer.status] || (a.relation === b.relation ? 0 : a.relation === 'inside' ? -1 : 1));
}

const STATUS_ORDER: Record<Offer['status'], number> = { open: 0, accepted: 1, rejected: 2 };

/** Avoimet ensin, niiden sisällä paras vertailuluku ensin, sitten suurempi summa. */
export function sortOffers<T extends OfferEval & { offer: Offer }>(list: T[]): T[] {
  return [...list].sort(
    (a, b) =>
      STATUS_ORDER[a.offer.status] - STATUS_ORDER[b.offer.status] ||
      (b.ratioPercent ?? -1) - (a.ratioPercent ?? -1) ||
      b.offer.amountCents - a.offer.amountCents ||
      b.offer.createdAt - a.offer.createdAt,
  );
}

/** Onko tarjous täsmälleen samoille korteille ja määrille kuin valinta. */
export function offerMatchesSelection(offer: Offer, selection: Record<string, number>): boolean {
  const sel = Object.entries(selection).filter(([, q]) => q > 0);
  if (sel.length !== offer.items.length) return false;
  return offer.items.every((i) => selection[i.cardId] === i.quantity);
}

/**
 * Tarjoukset, jotka koskevat täsmälleen samoja kortteja (samat kortit, samat määrät).
 * Palauttaa ryhmän järjestysnumeron niille tarjouksille, joilla on vähintään yksi pari.
 */
export function sameCardGroups(offers: Offer[]): Map<string, number> {
  const byKey = new Map<string, string[]>();
  for (const o of offers) {
    const key = cardSetKey(o);
    byKey.set(key, [...(byKey.get(key) ?? []), o.id]);
  }
  const out = new Map<string, number>();
  let n = 0;
  for (const ids of byKey.values()) {
    if (ids.length < 2) continue;
    for (const id of ids) out.set(id, n);
    n++;
  }
  return out;
}

/** Tarjouksen korttien tunniste vertailuun: samat kortit samoin määrin = sama avain. */
function cardSetKey(o: Offer): string {
  return o.items
    .map((i) => `${i.cardId}:${i.quantity}`)
    .sort()
    .join('|');
}

/**
 * Tarjouksen "muut tarjoukset": avoimet tarjoukset, joissa on täsmälleen samat kortit
 * tai jotka koskevat samaa kokoelmaa (vähintään yksi kortti samasta kokoelmasta kuin tässä).
 */
export function relatedOffers(offer: Offer, offers: Offer[], collections: Collection[]): Offer[] {
  const key = cardSetKey(offer);
  const mine = new Set(offer.items.map((i) => i.cardId));
  const cols = collections.filter((c) => c.items.some((i) => mine.has(i.cardId))).map((c) => new Set(c.items.map((i) => i.cardId)));
  return offers.filter(
    (o) =>
      o.id !== offer.id &&
      o.status === 'open' &&
      (cardSetKey(o) === key || cols.some((col) => o.items.some((i) => col.has(i.cardId)))),
  );
}
