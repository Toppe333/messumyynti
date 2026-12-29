import { describe, expect, it } from 'vitest';
import { centsToCsv, centsToInput, formatEuro, parseEuro } from './money';

describe('parseEuro', () => {
  it('hyväksyy pilkun ja pisteen', () => {
    expect(parseEuro('12,50')).toBe(1250);
    expect(parseEuro('12.50')).toBe(1250);
    expect(parseEuro('12,5')).toBe(1250);
    expect(parseEuro('12.5')).toBe(1250);
    expect(parseEuro('12')).toBe(1200);
    expect(parseEuro('12,')).toBe(1200);
    expect(parseEuro(',5')).toBe(50);
    expect(parseEuro('0')).toBe(0);
  });
  it('ohittaa välilyönnit ja euromerkin', () => {
    expect(parseEuro(' 120 € ')).toBe(12000);
    expect(parseEuro('1 250,00')).toBe(125000);
  });
  it('hylkää virheelliset', () => {
    expect(parseEuro('')).toBeNull();
    expect(parseEuro('abc')).toBeNull();
    expect(parseEuro('12,345')).toBeNull();
    expect(parseEuro('-5')).toBeNull();
    expect(parseEuro('1.250,00')).toBeNull();
    expect(parseEuro('1,2,3')).toBeNull();
  });
  it('ei tee liukulukuvirheitä', () => {
    expect(parseEuro('0,29')).toBe(29);
    expect(parseEuro('1,15')).toBe(115);
    expect(parseEuro('19.99')).toBe(1999);
  });
});

describe('muotoilu', () => {
  it('formatEuro', () => {
    expect(formatEuro(12000)).toBe('120 €');
    expect(formatEuro(1250)).toBe('12,50 €');
    expect(formatEuro(5)).toBe('0,05 €');
    expect(formatEuro(123456789)).toBe('1 234 567,89 €');
    expect(formatEuro(-2000)).toBe('−20 €');
  });
  it('centsToInput ja centsToCsv', () => {
    expect(centsToInput(1250)).toBe('12,50');
    expect(centsToInput(1200)).toBe('12');
    expect(centsToInput(null)).toBe('');
    expect(centsToCsv(1200)).toBe('12,00');
    expect(centsToCsv(5)).toBe('0,05');
    expect(centsToCsv(null)).toBe('');
  });
});
