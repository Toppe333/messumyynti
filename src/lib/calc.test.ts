import { describe, expect, it } from 'vitest';
import {
  collectionShortages,
  collectionValue,
  compareOffer,
  countPieces,
  floorSummary,
  formatPercent,
  matchesSearch,
  nextTag,
  searchCards,
  mergeCollectionIntoSelection,
  selectionLines,
  selectionMatchesCollection,
  totalEstimate,
} from './calc';
import { card } from '../test/fixtures';
import type { Collection } from './types';

const a = card({ id: 'a', name: 'Ditto', priceCents: 4000, floorCents: 3000, quantity: 3 });
const b = card({ id: 'b', name: 'Pikachu', priceCents: 2550, floorCents: null, quantity: 1 });
const c = card({ id: 'c', name: 'Mew', priceCents: 1999, floorCents: 1500, quantity: 2 });
const byId = new Map([a, b, c].map((x) => [x.id, x]));

describe('summat', () => {
  it('laskee valinnan arvion kappalemäärillä', () => {
    const lines = selectionLines({ a: 2, b: 1 }, byId);
    expect(totalEstimate(lines)).toBe(2 * 4000 + 2550);
    expect(countPieces(lines)).toBe(3);
  });
  it('ohittaa poistetut kortit', () => {
    const lines = selectionLines({ a: 1, gone: 5 }, byId);
    expect(lines).toHaveLength(1);
    expect(totalEstimate(lines)).toBe(4000);
  });
  it('tyhjä valinta = 0', () => {
    expect(totalEstimate(selectionLines({}, byId))).toBe(0);
  });
});

describe('alarajat', () => {
  it('täydellinen kun kaikilla on alaraja', () => {
    const s = floorSummary(selectionLines({ a: 2, c: 1 }, byId));
    expect(s).toEqual({ totalCents: 2 * 3000 + 1500, complete: true, missingLines: 0, coveredLines: 2 });
  });
  it('vajaa kun yhdeltä puuttuu', () => {
    const s = floorSummary(selectionLines({ a: 1, b: 1 }, byId));
    expect(s.complete).toBe(false);
    expect(s.missingLines).toBe(1);
    expect(s.totalCents).toBe(3000);
  });
});

describe('tarjousvertailu', () => {
  it('esimerkki: arvio 120 €, tarjous 100 € → −20 €, −17 %', () => {
    expect(compareOffer(12000, 10000)).toEqual({ diffCents: -2000, percent: -17 });
    expect(formatPercent(-17)).toBe('−17 %');
  });
  it('yli arvion', () => {
    expect(compareOffer(10000, 11000)).toEqual({ diffCents: 1000, percent: 10 });
    expect(formatPercent(10)).toBe('+10 %');
  });
  it('sama', () => {
    expect(compareOffer(5000, 5000)).toEqual({ diffCents: 0, percent: 0 });
  });
  it('pyöristää puolikkaat symmetrisesti', () => {
    expect(compareOffer(200, 195).percent).toBe(-3); // −2,5 %
    expect(compareOffer(200, 205).percent).toBe(3);
  });
  it('arvio 0 → ei prosenttia', () => {
    expect(compareOffer(0, 500)).toEqual({ diffCents: 500, percent: null });
  });
});

describe('kokoelmat', () => {
  const col: Collection = {
    id: 'k',
    name: 'Ditto-kokoelma',
    items: [
      { cardId: 'a', quantity: 2 },
      { cardId: 'b', quantity: 1 },
    ],
    bundlePriceCents: 9000,
    createdAt: 1,
  };
  it('täsmällinen vastaavuus', () => {
    expect(selectionMatchesCollection({ a: 2, b: 1 }, col)).toBe(true);
    expect(selectionMatchesCollection({ a: 1, b: 1 }, col)).toBe(false);
    expect(selectionMatchesCollection({ a: 2 }, col)).toBe(false);
    expect(selectionMatchesCollection({ a: 2, b: 1, c: 1 }, col)).toBe(false);
  });
  it('yhteisarvo', () => {
    expect(collectionValue(col, byId)).toBe(2 * 4000 + 2550);
  });
  it('puutteet', () => {
    const low = new Map(byId);
    low.set('a', { ...a, quantity: 1 });
    low.delete('b');
    const s = collectionShortages(col, low);
    expect(s.map((x) => [x.cardId, x.need, x.have, x.deleted])).toEqual([
      ['a', 2, 1, false],
      ['b', 1, 0, true],
    ]);
    expect(collectionShortages(col, byId)).toEqual([]);
  });
  it('lisäys valintaan: vähintään kokoelman määrä, enintään varasto, ei tuplaa', () => {
    expect(mergeCollectionIntoSelection({ c: 1 }, col, byId)).toEqual({ a: 2, b: 1, c: 1 });
    expect(mergeCollectionIntoSelection({ a: 3 }, col, byId)).toEqual({ a: 3, b: 1 });
    const merged = mergeCollectionIntoSelection({}, col, byId);
    expect(mergeCollectionIntoSelection(merged, col, byId)).toEqual(merged);
    const low = new Map(byId);
    low.set('a', { ...a, quantity: 1 });
    expect(mergeCollectionIntoSelection({}, col, low)).toEqual({ a: 1, b: 1 });
  });
});

describe('haku', () => {
  const x = card({ name: 'Pokémon Center Ditto', set: 'Fossil', number: '18' });
  it('osuu nimeen, settiin ja numeroon', () => {
    expect(matchesSearch(x, 'ditto')).toBe(true);
    expect(matchesSearch(x, 'fossil 18')).toBe(true);
    expect(matchesSearch(x, '#18')).toBe(true);
    expect(matchesSearch(x, 'pokemon')).toBe(true);
    expect(matchesSearch(x, 'mew')).toBe(false);
  });
});

describe('oma tunniste', () => {
  const ca = card({ name: 'Ditto (Charmander)', tag: 'a', number: '61' });
  const cb = card({ name: 'Ditto (Charmander)', tag: 'b', number: '61' });
  const pa = card({ name: 'Ditto (Pikachu)', tag: 'a', number: '63' });
  const abra = card({ name: 'Abra', tag: '' });
  const all = [ca, cb, pa, abra];
  it('pelkkä tunniste näyttää vain sen tunnisteen kortit', () => {
    expect(searchCards(all, 'a')).toEqual([ca, pa]);
    expect(searchCards(all, 'B')).toEqual([cb]);
  });
  it('nimi + tunniste rajaa yhteen korttiin', () => {
    expect(searchCards(all, 'charmander a')).toEqual([ca]);
  });
  it('muu haku toimii kuten ennen', () => {
    expect(searchCards(all, 'ab')).toEqual([abra]);
    expect(searchCards(all, '')).toEqual(all);
  });
  it('seuraava tunniste', () => {
    expect(nextTag('a')).toBe('b');
    expect(nextTag('C')).toBe('D');
    expect(nextTag('9')).toBe('10');
    expect(nextTag('09')).toBe('10');
    expect(nextTag('z')).toBe('');
    expect(nextTag('')).toBe('');
    expect(nextTag('x1')).toBe('');
  });
});
