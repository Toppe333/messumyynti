import type { Card } from '../lib/types';

let n = 0;
export function card(over: Partial<Card> = {}): Card {
  n++;
  return {
    id: `c${n}`,
    tag: '',
    name: `Kortti ${n}`,
    set: 'Base Set',
    number: String(n),
    language: 'EN',
    condition: 'NM',
    priceCents: 1000,
    floorCents: null,
    quantity: 1,
    note: '',
    createdAt: 1,
    updatedAt: 1,
    ...over,
  };
}
