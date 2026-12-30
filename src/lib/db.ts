import Dexie, { type EntityTable } from 'dexie';
import type { Card, Collection, MetaRow, Offer, Sale } from './types';

export class MessuDB extends Dexie {
  cards!: EntityTable<Card, 'id'>;
  collections!: EntityTable<Collection, 'id'>;
  sales!: EntityTable<Sale, 'id'>;
  meta!: EntityTable<MetaRow, 'key'>;
  offers!: EntityTable<Offer, 'id'>;

  constructor(name = 'messumyynti') {
    super(name);
    this.version(1).stores({
      cards: 'id, name, set, createdAt',
      collections: 'id, name',
      sales: 'id, time',
      meta: 'key',
    });
    // Versio 2: tarjoukset. Vanha data säilyy sellaisenaan.
    this.version(2).stores({
      offers: 'id, createdAt, status',
    });
  }
}

export let db = new MessuDB();

/** Testejä varten: vaihda tietokanta tuoreeseen. */
export function useFreshDb(name: string): MessuDB {
  db = new MessuDB(name);
  return db;
}

export const newId = (): string => crypto.randomUUID();

/** Pyydä selainta olemaan poistamatta dataa tilan loppuessa. */
export async function requestPersistence(): Promise<boolean | null> {
  if (!navigator.storage?.persist) return null;
  if (await navigator.storage.persisted()) return true;
  return navigator.storage.persist();
}
