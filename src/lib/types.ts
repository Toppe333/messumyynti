/** Kuntoluokat huonoimmasta parhaaseen (näytetään vasemmalta oikealle). */
export const CONDITIONS = ['PO', 'PL', 'LP', 'GD', 'EX', 'NM'] as const;
export type Condition = (typeof CONDITIONS)[number];

/** Rahasummat ovat aina sentteinä kokonaislukuina. */
export interface Card {
  id: string;
  /** Oma tunniste, esim. kortin tarran kirjain "a". Erottaa samanlaiset kortit toisistaan. */
  tag: string;
  name: string;
  set: string;
  number: string;
  language: string;
  condition: Condition;
  priceCents: number;
  floorCents: number | null;
  quantity: number;
  note: string;
  createdAt: number;
  updatedAt: number;
  // Markkinahinta (Clauden haku Cardmarketista, tuodaan CSV:llä). Puuttuu korteilta, joille sitä ei ole haettu.
  /** Kunto, jolle markkinahinta haettiin. */
  marketCondition?: string;
  marketLowCents?: number | null;
  marketHighCents?: number | null;
  marketMeanCents?: number | null;
  marketMedianCents?: number | null;
  /** Montako tarjousta laskennassa oli (poikkeavat poistettu). */
  marketCount?: number | null;
  /** Hakupäivä muodossa VVVV-KK-PP. */
  marketDate?: string;
  cardmarketUrl?: string;
  pricechartingUrl?: string;
  // PriceChartingin hinnat euroina (muunnettu dollareista hakupäivän kurssilla).
  /** Greidaamaton (raw / ungraded). */
  pcRawCents?: number | null;
  pcPsa5Cents?: number | null;
  pcPsa9Cents?: number | null;
  pcPsa10Cents?: number | null;
}

export interface CollectionItem {
  cardId: string;
  quantity: number;
}

export interface Collection {
  id: string;
  name: string;
  items: CollectionItem[];
  bundlePriceCents: number | null;
  createdAt: number;
}

export interface SaleItem {
  cardId: string;
  name: string;
  /** Oma tunniste myyntihetkellä (puuttuu vanhoista myynneistä). */
  tag?: string;
  quantity: number;
  priceCents: number;
}

export interface Sale {
  id: string;
  time: number;
  items: SaleItem[];
  estimateCents: number;
  actualCents: number;
}

export type OfferStatus = 'open' | 'accepted' | 'rejected';

export interface OfferItem {
  cardId: string;
  quantity: number;
  /** Nimi ja tunniste tallennushetkellä, jotta tarjous on luettava, vaikka kortti poistettaisiin. */
  name: string;
  tag?: string;
}

/** Ostajan tarjous joukosta kortteja. */
export interface Offer {
  id: string;
  createdAt: number;
  /** Tarjouksen oma nimi tai tunniste, esim. "T1" tai "Pekan iso". Puuttuu vanhoista tarjouksista. */
  label?: string;
  /** Ostajan nimi tai kuvaus, esim. "Pekka, pöytä 12". */
  buyer: string;
  note: string;
  items: OfferItem[];
  amountCents: number;
  status: OfferStatus;
  /** Hyväksytyn tarjouksen myynti. */
  saleId?: string;
  decidedAt?: number;
}

/** Valinta: kortin id → valittu kappalemäärä. */
export type Selection = Record<string, number>;

export interface MetaRow {
  key: string;
  value: unknown;
}

export type CardInput = Omit<Card, 'id' | 'createdAt' | 'updatedAt' | 'tag'> & { tag?: string };
