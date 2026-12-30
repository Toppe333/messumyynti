import { beforeEach, describe, expect, it } from 'vitest';
import { card } from '../test/fixtures';
import { db, useFreshDb } from './db';
import { cardShares, evaluateOffer, offerMatchesSelection, offersForCollection, relatedOffers, sameCardGroups } from './offers';
import { acceptOffer, addCard, getSelection, loadOfferToSelection, rejectOffer, reopenOffer, saveOffer, setSelection, undoLastSale } from './ops';
import type { Card, Collection, Offer } from './types';

let dbn = 0;
beforeEach(() => {
  useFreshDb(`test-offers-${++dbn}`);
});

// Käyttäjän esimerkki: Dittot A–D, kokoelman arvo 100 €.
const A = card({ id: 'A', tag: 'a', name: 'Ditto', priceCents: 4000 });
const B = card({ id: 'B', tag: 'b', name: 'Ditto', priceCents: 3000 });
const C = card({ id: 'C', tag: 'c', name: 'Ditto', priceCents: 2000, marketMedianCents: 3000 });
const D = card({ id: 'D', tag: 'd', name: 'Ditto', priceCents: 1000 });
const X = card({ id: 'X', name: 'Charizard', priceCents: 10000 });
const byId = new Map<string, Card>([A, B, C, D, X].map((c) => [c.id, c]));
const col: Collection = { id: 'col', name: 'Ditto', items: ['A', 'B', 'C', 'D'].map((cardId) => ({ cardId, quantity: 1 })), bundlePriceCents: null, createdAt: 1 };

function offer(id: string, ids: string[], amountCents: number, over: Partial<Offer> = {}): Offer {
  return { id, createdAt: 1, buyer: id, note: '', amountCents, status: 'open', items: ids.map((cardId) => ({ cardId, quantity: 1, name: byId.get(cardId)!.name })), ...over };
}

describe('tarjousvertailu', () => {
  it('ABC 80 € vs ADC 65 €: ADC on suhteessa parempi', () => {
    const list = offersForCollection(col, [offer('abc', ['A', 'B', 'C'], 8000), offer('adc', ['A', 'D', 'C'], 6500)], byId, 'estimate');
    expect(list.map((e) => e.offer.id)).toEqual(['adc', 'abc']);
    const [adc, abc] = list;
    expect(abc).toMatchObject({ valueCents: 9000, ratioPercent: 89, sharePercent: 90, remainingValueCents: 1000, outcomeCents: 9000, relation: 'inside' });
    expect(abc.remaining.map((r) => r.cardId)).toEqual(['D']);
    expect(adc).toMatchObject({ valueCents: 7000, ratioPercent: 93, sharePercent: 70, remainingValueCents: 3000, outcomeCents: 9500 });
  });
  it('korttien osuudet kokoelmasta', () => {
    expect([...cardShares(col, byId, 'estimate').values()]).toEqual([40, 30, 20, 10]);
  });
  it('mediaanipohja käyttää mediaania, jos se on haettu, muuten hinta-arviota', () => {
    expect(evaluateOffer(offer('o', ['A', 'C'], 7000), byId, 'median')).toMatchObject({ valueCents: 7000, ratioPercent: 100 });
    expect(evaluateOffer(offer('o', ['A', 'C'], 7000), byId, 'estimate')).toMatchObject({ valueCents: 6000, ratioPercent: 117 });
  });
  it('kokoelman ulkopuolisia kortteja sisältävä tarjous näkyy osittaisena', () => {
    const [e] = offersForCollection(col, [offer('p', ['A', 'X'], 12000)], byId, 'estimate');
    expect(e).toMatchObject({ relation: 'partial', sharePercent: null, outcomeCents: null, ratioPercent: 86 });
    expect(e.outside).toEqual(['Charizard']);
  });
  it('kokonaan kokoelmassa olevat ennen osittaisia', () => {
    const list = offersForCollection(col, [offer('p', ['A', 'X'], 99999), offer('i', ['A'], 100)], byId, 'estimate');
    expect(list.map((e) => e.offer.id)).toEqual(['i', 'p']);
  });
  it('tarjous ilman kokoelman kortteja ei näy', () => {
    expect(offersForCollection(col, [offer('x', ['X'], 100)], byId, 'estimate')).toEqual([]);
  });
  it('avoimet ensin, hylätyt viimeisenä', () => {
    const list = offersForCollection(col, [offer('r', ['A'], 9000, { status: 'rejected' }), offer('o', ['A'], 1000)], byId, 'estimate');
    expect(list.map((e) => e.offer.id)).toEqual(['o', 'r']);
  });
  it('myyty ja poistettu kortti merkitään', () => {
    const sold = new Map(byId).set('B', { ...B, quantity: 0 });
    sold.delete('C');
    const e = evaluateOffer(offer('o', ['A', 'B', 'C'], 8000), sold, 'estimate');
    expect(e.unavailable).toEqual(['Ditto [b]']);
    expect(e.deleted).toEqual(['Ditto']);
    expect(e.ratioPercent).toBeNull();
  });
  it('vastaako tarjous valintaa', () => {
    expect(offerMatchesSelection(offer('o', ['A', 'B'], 1), { A: 1, B: 1 })).toBe(true);
    expect(offerMatchesSelection(offer('o', ['A', 'B'], 1), { A: 1 })).toBe(false);
  });
});

const input = (name: string, priceCents: number, tag = '') => ({ name, tag, set: 'Delta', number: '1', language: 'EN', condition: 'EX' as const, priceCents, floorCents: null, quantity: 1, note: '' });

describe('samat kortit', () => {
  it('ryhmittelee tarjoukset, joissa on täsmälleen samat kortit järjestyksestä riippumatta', () => {
    const g = sameCardGroups([offer('o1', ['A', 'B'], 1), offer('o2', ['B', 'A'], 2), offer('o3', ['A', 'B', 'C'], 3), offer('o4', ['C'], 4), offer('o5', ['C'], 5)]);
    expect(g.get('o1')).toBe(g.get('o2'));
    expect(g.get('o4')).toBe(g.get('o5'));
    expect(g.get('o1')).not.toBe(g.get('o4'));
    expect(g.has('o3')).toBe(false);
  });
});

describe('muut tarjoukset', () => {
  it('ottaa samat kortit ja saman kokoelman avoimet tarjoukset, ei itseä eikä suljettuja', () => {
    const me = offer('me', ['A', 'B'], 1);
    const all = [
      me,
      offer('same', ['B', 'A'], 2),
      offer('colPart', ['D', 'X'], 3),
      offer('outside', ['X'], 4),
      offer('closed', ['C'], 5, { status: 'rejected' }),
    ];
    expect(relatedOffers(me, all, [col]).map((o) => o.id)).toEqual(['same', 'colPart']);
    // Ilman kokoelmaa vain täsmälleen samat kortit.
    const x1 = offer('x1', ['X'], 1);
    expect(relatedOffers(x1, [x1, offer('x2', ['X'], 2), offer('x3', ['X', 'A'], 3)], [col]).map((o) => o.id)).toEqual(['x2']);
  });
});

describe('tarjoukset tietokannassa', () => {
  it('tallennus valinnasta, hyväksyntä myy ja peru palauttaa tarjouksen avoimeksi', async () => {
    const a = await addCard(input('Ditto', 4000, 'a'));
    const b = await addCard(input('Ditto', 3000, 'b'));
    const o1 = await saveOffer({ label: ' T1 ', buyer: ' Pekka ', note: '', amountCents: 6000, selection: { [a.id]: 1, [b.id]: 1 } });
    const o2 = await saveOffer({ buyer: 'Liisa', note: '', amountCents: 3500, selection: { [a.id]: 1 } });
    expect(o1).toMatchObject({ label: 'T1', buyer: 'Pekka', status: 'open', items: [{ cardId: a.id, name: 'Ditto', tag: 'a', quantity: 1 }, { cardId: b.id, tag: 'b' }] });

    await setSelection({ [a.id]: 1, [b.id]: 1 });
    const sale = await acceptOffer(o1.id);
    expect(sale).toMatchObject({ actualCents: 6000, estimateCents: 7000 });
    expect((await db.cards.get(a.id))!.quantity).toBe(0);
    expect(await db.offers.get(o1.id)).toMatchObject({ status: 'accepted', saleId: sale.id });
    expect(await getSelection()).toEqual({});
    // Toinen tarjous koskee myytyä korttia: sitä ei voi enää hyväksyä.
    await expect(acceptOffer(o2.id)).rejects.toThrow(/Varasto ei riitä/);

    await undoLastSale();
    expect((await db.cards.get(a.id))!.quantity).toBe(1);
    const back = (await db.offers.get(o1.id))!;
    expect(back.status).toBe('open');
    expect(back.saleId).toBeUndefined();
  });
  it('hylkäys, palautus ja lataus valintaan', async () => {
    const a = await addCard(input('Ditto', 4000));
    const o = await saveOffer({ buyer: '', note: '', amountCents: 100, selection: { [a.id]: 1 } });
    await rejectOffer(o.id);
    await expect(acceptOffer(o.id)).rejects.toThrow(/ei ole avoin/);
    await reopenOffer(o.id);
    expect((await db.offers.get(o.id))!.status).toBe('open');
    await setSelection({});
    expect(await loadOfferToSelection(o.id)).toEqual({ missing: 0 });
    expect(await getSelection()).toEqual({ [a.id]: 1 });
  });
  it('tyhjästä valinnasta ei voi tallentaa tarjousta', async () => {
    await expect(saveOffer({ buyer: '', note: '', amountCents: 100, selection: {} })).rejects.toThrow(/tyhjä/);
  });
});
