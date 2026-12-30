import { db, newId } from './db';
import { mergeCollectionIntoSelection } from './calc';
import type { Card, CardInput, Collection, Offer, OfferItem, Sale, Selection } from './types';

// ---------- Meta ----------

export async function getMeta<T>(key: string, fallback: T): Promise<T> {
  const row = await db.meta.get(key);
  return row ? (row.value as T) : fallback;
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  await db.meta.put({ key, value });
}

// ---------- Kortit ----------

export function cleanCardInput(input: CardInput): CardInput & { tag: string } {
  return {
    ...input,
    tag: (input.tag ?? '').trim(),
    name: input.name.trim(),
    set: input.set.trim(),
    number: input.number.trim(),
    language: input.language.trim(),
    note: input.note.trim(),
    quantity: Math.max(0, Math.floor(input.quantity)),
  };
}

export async function addCard(input: CardInput): Promise<Card> {
  const now = Date.now();
  const card: Card = { ...cleanCardInput(input), id: newId(), createdAt: now, updatedAt: now };
  await db.cards.add(card);
  return card;
}

export async function updateCard(id: string, input: CardInput): Promise<void> {
  await db.transaction('rw', db.cards, db.meta, async () => {
    await db.cards.update(id, { ...cleanCardInput(input), updatedAt: Date.now() });
    // Valittu määrä ei saa ylittää uutta varastoa.
    const sel = await getSelection();
    if (sel[id] !== undefined) {
      const q = Math.min(sel[id], Math.max(0, Math.floor(input.quantity)));
      const next = { ...sel };
      if (q > 0) next[id] = q;
      else delete next[id];
      await setSelection(next);
    }
  });
}

export async function deleteCard(id: string): Promise<void> {
  await db.transaction('rw', db.cards, db.meta, async () => {
    await db.cards.delete(id);
    const sel = await getSelection();
    if (sel[id] !== undefined) {
      const next = { ...sel };
      delete next[id];
      await setSelection(next);
    }
  });
}

// ---------- Valinta ----------

export async function getSelection(): Promise<Selection> {
  return getMeta<Selection>('selection', {});
}

export async function setSelection(sel: Selection): Promise<void> {
  await setMeta('selection', sel);
}

/** Napautus: lisää yksi kappale valintaan tai poista kortti valinnasta. */
export async function toggleSelected(cardId: string): Promise<void> {
  await db.transaction('rw', db.cards, db.meta, async () => {
    const sel = await getSelection();
    const next = { ...sel };
    if (next[cardId] !== undefined) delete next[cardId];
    else {
      const card = await db.cards.get(cardId);
      if (!card || card.quantity <= 0) return;
      next[cardId] = 1;
    }
    await setSelection(next);
  });
}

/** Aseta valittu määrä; 0 poistaa, yläraja on varasto. */
export async function setSelectedQuantity(cardId: string, quantity: number): Promise<void> {
  await db.transaction('rw', db.cards, db.meta, async () => {
    const card = await db.cards.get(cardId);
    const sel = await getSelection();
    const next = { ...sel };
    const q = Math.min(Math.floor(quantity), card?.quantity ?? 0);
    if (q > 0) next[cardId] = q;
    else delete next[cardId];
    await setSelection(next);
  });
}

/** Valitse kaikki annetut (näkyvät) kortit, joita on varastossa. Jo valittujen määrä säilyy. */
export async function selectMany(cardIds: string[]): Promise<void> {
  await db.transaction('rw', db.cards, db.meta, async () => {
    const sel = await getSelection();
    const next = { ...sel };
    const cards = await db.cards.bulkGet(cardIds);
    for (const c of cards) if (c && c.quantity > 0 && next[c.id] === undefined) next[c.id] = 1;
    await setSelection(next);
  });
}

/** Tyhjennä valinta. Palauttaa edellisen valinnan kumoamista varten. */
export async function clearSelection(): Promise<Selection> {
  const prev = await getSelection();
  await setSelection({});
  return prev;
}

// ---------- Kokoelmat ----------

export async function saveCollection(name: string, selection: Selection, bundlePriceCents: number | null): Promise<Collection> {
  const items = Object.entries(selection)
    .filter(([, q]) => q > 0)
    .map(([cardId, quantity]) => ({ cardId, quantity }));
  if (items.length === 0) throw new Error('Valinta on tyhjä.');
  const col: Collection = { id: newId(), name: name.trim(), items, bundlePriceCents, createdAt: Date.now() };
  await db.collections.add(col);
  return col;
}

export async function updateCollection(id: string, changes: Partial<Pick<Collection, 'name' | 'bundlePriceCents' | 'items'>>): Promise<void> {
  await db.collections.update(id, changes);
}

export async function deleteCollection(id: string): Promise<void> {
  await db.collections.delete(id);
}

/** Lisää kokoelma valintaan. Tallennettu kokoelma ei muutu. */
export async function addCollectionToSelection(collectionId: string): Promise<void> {
  await db.transaction('rw', db.cards, db.collections, db.meta, async () => {
    const col = await db.collections.get(collectionId);
    if (!col) return;
    const cards = await db.cards.bulkGet(col.items.map((i) => i.cardId));
    const byId = new Map(cards.filter((c): c is Card => !!c).map((c) => [c.id, c]));
    await setSelection(mergeCollectionIntoSelection(await getSelection(), col, byId));
  });
}

// ---------- Myynti ----------

export class SaleError extends Error {}

/**
 * Kirjaa nykyinen valinta myydyksi: vähentää varastoa, tallentaa myynnin ja tyhjentää valinnan.
 * Korttien nimi ja hinta-arvio kopioidaan myyntihetkeltä.
 */
export async function recordSale(actualCents: number, now = Date.now()): Promise<Sale> {
  if (!Number.isSafeInteger(actualCents) || actualCents < 0) throw new SaleError('Virheellinen hinta.');
  return db.transaction('rw', db.cards, db.sales, db.meta, async () => {
    const sel = await getSelection();
    const sale = await sellEntries(Object.entries(sel), actualCents, now);
    await setSelection({});
    return sale;
  });
}

/** Myy annetut kortit (id, määrä): tarkistaa varaston, vähentää sitä ja tallentaa myynnin. Kutsutaan transaktion sisältä. */
async function sellEntries(entriesIn: [string, number][], actualCents: number, now: number): Promise<Sale> {
  const entries = entriesIn.filter(([, q]) => q > 0);
  if (entries.length === 0) throw new SaleError('Valinta on tyhjä.');
  const cards = await db.cards.bulkGet(entries.map(([id]) => id));
  const items: Sale['items'] = [];
  const short: string[] = [];
  entries.forEach(([id, q], i) => {
    const c = cards[i];
    if (!c) short.push('(poistettu kortti)');
    else if (c.quantity < q) short.push(`${c.name}${c.tag ? ` [${c.tag}]` : ''} (varastossa ${c.quantity}, tarvitaan ${q})`);
    else items.push({ cardId: id, name: c.name, ...(c.tag ? { tag: c.tag } : {}), quantity: q, priceCents: c.priceCents });
  });
  if (short.length) throw new SaleError(`Varasto ei riitä: ${short.join(', ')}`);
  for (const [i, [, q]] of entries.entries()) {
    const c = cards[i]!;
    await db.cards.update(c.id, { quantity: c.quantity - q, updatedAt: now });
  }
  const sale: Sale = {
    id: newId(),
    time: now,
    items,
    estimateCents: items.reduce((s, it) => s + it.priceCents * it.quantity, 0),
    actualCents,
  };
  await db.sales.add(sale);
  return sale;
}

export async function lastSale(): Promise<Sale | undefined> {
  return db.sales.orderBy('time').last();
}

export interface UndoResult {
  sale: Sale;
  /** Kortit, joita ei voitu palauttaa, koska ne on poistettu myynnin jälkeen. */
  missing: string[];
}

/** Peru viimeisin myynti: varasto palautuu ja myynti poistuu historiasta. */
export async function undoLastSale(): Promise<UndoResult | null> {
  return db.transaction('rw', db.cards, db.sales, db.offers, async () => {
    const sale = await db.sales.orderBy('time').last();
    if (!sale) return null;
    // Tarjouksesta tehty myynti: tarjous palaa avoimeksi.
    await db.offers.where('status').equals('accepted').modify((o) => {
      if (o.saleId === sale.id) {
        o.status = 'open';
        delete o.saleId;
        delete o.decidedAt;
      }
    });
    const missing: string[] = [];
    for (const it of sale.items) {
      const c = await db.cards.get(it.cardId);
      if (!c) missing.push(it.name);
      else await db.cards.update(c.id, { quantity: c.quantity + it.quantity, updatedAt: Date.now() });
    }
    await db.sales.delete(sale.id);
    return { sale, missing };
  });
}

export function sameLocalDay(a: number, b: number): boolean {
  const x = new Date(a);
  const y = new Date(b);
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
}

export function dayTotals(sales: Sale[], day: number): { count: number; actualCents: number; estimateCents: number } {
  const today = sales.filter((s) => sameLocalDay(s.time, day));
  return {
    count: today.length,
    actualCents: today.reduce((s, x) => s + x.actualCents, 0),
    estimateCents: today.reduce((s, x) => s + x.estimateCents, 0),
  };
}

// ---------- Tarjoukset ----------

export async function saveOffer(input: { label?: string; buyer: string; note: string; amountCents: number; selection: Selection }, now = Date.now()): Promise<Offer> {
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents < 0) throw new SaleError('Virheellinen summa.');
  const entries = Object.entries(input.selection).filter(([, q]) => q > 0);
  if (entries.length === 0) throw new SaleError('Valinta on tyhjä.');
  const cards = await db.cards.bulkGet(entries.map(([id]) => id));
  const items: OfferItem[] = [];
  entries.forEach(([cardId, quantity], i) => {
    const c = cards[i];
    if (c) items.push({ cardId, quantity, name: c.name, ...(c.tag ? { tag: c.tag } : {}) });
  });
  if (items.length === 0) throw new SaleError('Valinnan kortteja ei löydy.');
  const offer: Offer = { id: newId(), createdAt: now, label: (input.label ?? '').trim(), buyer: input.buyer.trim(), note: input.note.trim(), items, amountCents: input.amountCents, status: 'open' };
  await db.offers.add(offer);
  return offer;
}

export async function updateOffer(id: string, changes: Partial<Pick<Offer, 'label' | 'buyer' | 'note' | 'amountCents'>>): Promise<void> {
  const c = { ...changes };
  if (c.label !== undefined) c.label = c.label.trim();
  if (c.buyer !== undefined) c.buyer = c.buyer.trim();
  if (c.note !== undefined) c.note = c.note.trim();
  await db.offers.update(id, c);
}

export async function deleteOffer(id: string): Promise<void> {
  await db.offers.delete(id);
}

export async function rejectOffer(id: string, now = Date.now()): Promise<void> {
  await db.offers.update(id, { status: 'rejected', decidedAt: now });
}

/** Palauta hylätty tarjous avoimeksi. Hyväksytty palautuu vain perumalla myynti. */
export async function reopenOffer(id: string): Promise<void> {
  const o = await db.offers.get(id);
  if (o?.status === 'rejected') await db.offers.update(id, { status: 'open', decidedAt: undefined });
}

/** Hyväksy tarjous: myy sen kortit tarjouksen summalla. Valinnasta poistuu, mitä ei enää ole varastossa. */
export async function acceptOffer(id: string, now = Date.now()): Promise<Sale> {
  return db.transaction('rw', db.cards, db.sales, db.offers, db.meta, async () => {
    const offer = await db.offers.get(id);
    if (!offer) throw new SaleError('Tarjousta ei löydy.');
    if (offer.status !== 'open') throw new SaleError('Tarjous ei ole avoin.');
    const sale = await sellEntries(
      offer.items.map((i) => [i.cardId, i.quantity]),
      offer.amountCents,
      now,
    );
    await db.offers.update(id, { status: 'accepted', saleId: sale.id, decidedAt: now });
    const sel = await getSelection();
    const next: Selection = {};
    for (const [cid, q] of Object.entries(sel)) {
      const c = await db.cards.get(cid);
      const left = Math.min(q, c?.quantity ?? 0);
      if (left > 0) next[cid] = left;
    }
    await setSelection(next);
    return sale;
  });
}

/** Korvaa valinta tarjouksen korteilla (enintään varaston verran). */
export async function loadOfferToSelection(id: string): Promise<{ missing: number }> {
  return db.transaction('rw', db.offers, db.cards, db.meta, async () => {
    const offer = await db.offers.get(id);
    if (!offer) return { missing: 0 };
    const next: Selection = {};
    let missing = 0;
    for (const it of offer.items) {
      const c = await db.cards.get(it.cardId);
      const q = Math.min(it.quantity, c?.quantity ?? 0);
      if (q > 0) next[it.cardId] = q;
      if (q < it.quantity) missing++;
    }
    await setSelection(next);
    return { missing };
  });
}
