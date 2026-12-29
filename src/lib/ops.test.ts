import { beforeEach, describe, expect, it } from 'vitest';
import { db, useFreshDb } from './db';
import {
  addCard,
  addCollectionToSelection,
  clearSelection,
  dayTotals,
  deleteCard,
  getSelection,
  recordSale,
  saveCollection,
  selectMany,
  setSelectedQuantity,
  setSelection,
  toggleSelected,
  undoLastSale,
  updateCard,
} from './ops';
import type { CardInput } from './types';

let dbn = 0;
beforeEach(() => {
  useFreshDb(`test-ops-${++dbn}`);
});

const input = (over: Partial<CardInput> = {}): CardInput => ({
  name: 'Ditto',
  set: 'Fossil',
  number: '3',
  language: 'EN',
  condition: 'NM',
  priceCents: 4000,
  floorCents: null,
  quantity: 3,
  note: '',
  ...over,
});

describe('valinta', () => {
  it('napautus lisää ja poistaa', async () => {
    const c = await addCard(input());
    await toggleSelected(c.id);
    expect(await getSelection()).toEqual({ [c.id]: 1 });
    await toggleSelected(c.id);
    expect(await getSelection()).toEqual({});
  });
  it('loppunutta korttia ei voi valita', async () => {
    const c = await addCard(input({ quantity: 0 }));
    await toggleSelected(c.id);
    expect(await getSelection()).toEqual({});
  });
  it('määrä rajataan varastoon, 0 poistaa', async () => {
    const c = await addCard(input({ quantity: 3 }));
    await setSelectedQuantity(c.id, 5);
    expect((await getSelection())[c.id]).toBe(3);
    await setSelectedQuantity(c.id, 0);
    expect(await getSelection()).toEqual({});
  });
  it('valitse kaikki näkyvät säilyttää valitut määrät', async () => {
    const a = await addCard(input());
    const b = await addCard(input({ name: 'Mew' }));
    const z = await addCard(input({ name: 'Loppu', quantity: 0 }));
    await setSelectedQuantity(a.id, 2);
    await selectMany([a.id, b.id, z.id]);
    expect(await getSelection()).toEqual({ [a.id]: 2, [b.id]: 1 });
  });
  it('tyhjennys palauttaa edellisen kumoamista varten', async () => {
    const a = await addCard(input());
    await toggleSelected(a.id);
    const prev = await clearSelection();
    expect(await getSelection()).toEqual({});
    await setSelection(prev);
    expect(await getSelection()).toEqual({ [a.id]: 1 });
  });
  it('kortin poisto ja varaston pienennys päivittävät valinnan', async () => {
    const a = await addCard(input({ quantity: 3 }));
    const b = await addCard(input({ name: 'Mew' }));
    await setSelection({ [a.id]: 3, [b.id]: 1 });
    await updateCard(a.id, input({ quantity: 2 }));
    await deleteCard(b.id);
    expect(await getSelection()).toEqual({ [a.id]: 2 });
  });
});

describe('kokoelma valintaan', () => {
  it('lisää kortit eikä muuta tallennettua kokoelmaa', async () => {
    const a = await addCard(input({ quantity: 3 }));
    const b = await addCard(input({ name: 'Mew', quantity: 1 }));
    const col = await saveCollection('Ditto-kokoelma', { [a.id]: 2, [b.id]: 1 }, 9000);
    await setSelection({});
    await addCollectionToSelection(col.id);
    expect(await getSelection()).toEqual({ [a.id]: 2, [b.id]: 1 });
    await setSelectedQuantity(b.id, 0);
    expect((await db.collections.get(col.id))!.items).toHaveLength(2);
  });
});

describe('myynti', () => {
  it('vähentää varastoa, kirjaa myynnin ja tyhjentää valinnan', async () => {
    const a = await addCard(input({ priceCents: 4000, quantity: 3 }));
    const b = await addCard(input({ name: 'Mew', priceCents: 2500, quantity: 1 }));
    await setSelection({ [a.id]: 2, [b.id]: 1 });
    const sale = await recordSale(9000, 1_700_000_000_000);
    expect((await db.cards.get(a.id))!.quantity).toBe(1);
    expect((await db.cards.get(b.id))!.quantity).toBe(0);
    expect(sale.estimateCents).toBe(10500);
    expect(sale.actualCents).toBe(9000);
    expect(sale.items).toEqual(
      expect.arrayContaining([
        { cardId: a.id, name: 'Ditto', quantity: 2, priceCents: 4000 },
        { cardId: b.id, name: 'Mew', quantity: 1, priceCents: 2500 },
      ]),
    );
    expect(await getSelection()).toEqual({});
    expect(await db.sales.count()).toBe(1);
  });
  it('kopioi hinnan myyntihetkeltä', async () => {
    const a = await addCard(input({ priceCents: 4000 }));
    await setSelection({ [a.id]: 1 });
    const sale = await recordSale(4000);
    await updateCard(a.id, input({ priceCents: 9999 }));
    expect((await db.sales.get(sale.id))!.items[0].priceCents).toBe(4000);
  });
  it('ei myy enempää kuin varastossa, eikä muuta mitään', async () => {
    const a = await addCard(input({ quantity: 1 }));
    await db.meta.put({ key: 'selection', value: { [a.id]: 2 } });
    await expect(recordSale(1000)).rejects.toThrow(/Varasto ei riitä/);
    expect((await db.cards.get(a.id))!.quantity).toBe(1);
    expect(await db.sales.count()).toBe(0);
  });
  it('tyhjää valintaa ei voi myydä', async () => {
    await expect(recordSale(1000)).rejects.toThrow(/tyhjä/);
  });
});

describe('myynnin peruminen', () => {
  it('palauttaa varaston ja poistaa vain viimeisimmän myynnin', async () => {
    const a = await addCard(input({ quantity: 5 }));
    await setSelection({ [a.id]: 1 });
    await recordSale(4000, 1000);
    await setSelection({ [a.id]: 2 });
    await recordSale(7000, 2000);
    expect((await db.cards.get(a.id))!.quantity).toBe(2);
    const r = await undoLastSale();
    expect(r!.sale.actualCents).toBe(7000);
    expect(r!.missing).toEqual([]);
    expect((await db.cards.get(a.id))!.quantity).toBe(4);
    expect((await db.sales.toArray()).map((s) => s.actualCents)).toEqual([4000]);
  });
  it('raportoi poistetut kortit', async () => {
    const a = await addCard(input());
    await setSelection({ [a.id]: 1 });
    await recordSale(4000);
    await deleteCard(a.id);
    const r = await undoLastSale();
    expect(r!.missing).toEqual(['Ditto']);
    expect(await db.sales.count()).toBe(0);
  });
  it('ei mitään perutttavaa', async () => {
    expect(await undoLastSale()).toBeNull();
  });
});

describe('päivän summa', () => {
  it('laskee vain saman päivän myynnit', () => {
    const day = new Date(2026, 5, 6, 12).getTime();
    const sales = [
      { time: new Date(2026, 5, 6, 9).getTime(), actualCents: 1000, estimateCents: 1200 },
      { time: new Date(2026, 5, 6, 23, 59).getTime(), actualCents: 500, estimateCents: 500 },
      { time: new Date(2026, 5, 5, 23, 59).getTime(), actualCents: 9999, estimateCents: 9999 },
    ].map((s, i) => ({ ...s, id: String(i), items: [] }));
    expect(dayTotals(sales, day)).toEqual({ count: 2, actualCents: 1500, estimateCents: 1700 });
  });
});
