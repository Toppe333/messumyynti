import { describe, expect, it } from 'vitest';
import { marketRange, marketStats, parseDate, priceVsMedian, safeUrl } from './market';

describe('markkinahinnan tilastot', () => {
  it('poistaa selvät poikkeamat ja laskee haarukan, keskiarvon ja mediaanin', () => {
    // 14, 15, 15, 16, 17, 18 ja yksi pyyntö 95 €
    const s = marketStats([1500, 1400, 1700, 9500, 1500, 1600, 1800])!;
    expect(s.removed).toEqual([9500]);
    expect(s).toMatchObject({ lowCents: 1400, highCents: 1800, count: 6, medianCents: 1550, meanCents: 1583 });
  });
  it('poistaa myös poikkeavan halvan', () => {
    const s = marketStats([100, 2000, 2100, 2200, 2300, 2400])!;
    expect(s.removed).toEqual([100]);
    expect(s.lowCents).toBe(2000);
  });
  it('alle neljästä hinnasta ei poisteta mitään', () => {
    const s = marketStats([1000, 1200, 9000])!;
    expect(s.removed).toEqual([]);
    expect(s).toMatchObject({ lowCents: 1000, highCents: 9000, medianCents: 1200, meanCents: 3733, count: 3 });
  });
  it('tyhjä lista', () => {
    expect(marketStats([])).toBeNull();
    expect(marketStats([0, -5])).toBeNull();
  });
});

describe('apufunktiot', () => {
  it('päivämäärät', () => {
    expect(parseDate('30.12.2026')).toBe('2026-12-30');
    expect(parseDate('2026-1-5')).toBe('2026-01-05');
    expect(parseDate('31.2.2026')).toBeNull();
    expect(parseDate('eilen')).toBeNull();
  });
  it('vain http(s)-linkit kelpaavat', () => {
    expect(safeUrl('https://www.cardmarket.com/en/Pokemon')).toBe('https://www.cardmarket.com/en/Pokemon');
    expect(safeUrl('javascript:alert(1)')).toBeNull();
    expect(safeUrl('www.cardmarket.com')).toBeNull();
    expect(safeUrl('')).toBeNull();
  });
  it('haarukka ja ero mediaaniin', () => {
    expect(marketRange({ marketLowCents: 1400, marketHighCents: 1800 })).toBe('14–18 €');
    expect(marketRange({ marketLowCents: 1600, marketHighCents: 1600 })).toBe('16 €');
    expect(priceVsMedian(1400, 1600)!.text).toBe('−2\u00a0€ (−13 %) mediaanista');
    expect(priceVsMedian(1600, 1600)!.text).toBe('sama kuin mediaani');
    expect(priceVsMedian(1600, null)).toBeNull();
  });
});
