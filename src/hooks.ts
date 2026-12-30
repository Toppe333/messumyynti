import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo } from 'react';
import { db } from './lib/db';
import type { Card, Collection, Offer, Sale, Selection } from './lib/types';

export function useCards(): Card[] | undefined {
  return useLiveQuery(() => db.cards.toArray(), []);
}

export function useCardsById(cards: Card[] | undefined): Map<string, Card> {
  return useMemo(() => new Map((cards ?? []).map((c) => [c.id, c])), [cards]);
}

export function useSelection(): Selection | undefined {
  return useLiveQuery(async () => ((await db.meta.get('selection'))?.value as Selection) ?? {}, []);
}

export function useCollections(): Collection[] | undefined {
  return useLiveQuery(() => db.collections.toArray(), []);
}

export function useSales(): Sale[] | undefined {
  return useLiveQuery(() => db.sales.orderBy('time').reverse().toArray(), []);
}

export function useOffers(): Offer[] | undefined {
  return useLiveQuery(() => db.offers.orderBy('createdAt').reverse().toArray(), []);
}

export function useMetaValue<T>(key: string): T | undefined | null {
  return useLiveQuery(async () => ((await db.meta.get(key))?.value as T) ?? null, [key]);
}
