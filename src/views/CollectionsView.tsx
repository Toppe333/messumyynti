import { useState } from 'react';
import { CardName, ConfirmButton, MoneyInput, Sheet, useToast } from '../components/ui';
import { collectionShortages, collectionValue } from '../lib/calc';
import { centsToInput, formatEuro, parseEuro } from '../lib/money';
import { addCollectionToSelection, deleteCollection, updateCollection } from '../lib/ops';
import type { Card, Collection, Offer } from '../lib/types';
import { cardShares, offersForCollection } from '../lib/offers';
import { BasisToggle, OfferExplainer, OfferRow, OfferSheet, OffersListSheet, useOfferBasis } from './Offers';

const korttia = (n: number) => (n === 1 ? '1 kortti' : `${n} korttia`);

export function CollectionsView(props: { collections: Collection[]; offers: Offer[]; cardsById: Map<string, Card> }) {
  const [open, setOpen] = useState<Collection | null>(null);
  const [offerId, setOfferId] = useState<string | null>(null);
  const [showOffers, setShowOffers] = useState(false);
  const openOffer = props.offers.find((o) => o.id === offerId);
  const openCount = props.offers.filter((o) => o.status === 'open').length;
  const toast = useToast();
  const sorted = [...props.collections].sort((a, b) => a.name.localeCompare(b.name, 'fi'));

  async function addToSelection(c: Collection) {
    await addCollectionToSelection(c.id);
    const short = collectionShortages(c, props.cardsById);
    toast(short.length ? `Lisätty valintaan: ${c.name}. ${korttia(short.length)} ei riitä varastossa.` : `Lisätty valintaan: ${c.name}`);
  }

  const offersButton = props.offers.length > 0 && (
    <button type="button" className="offers-entry" onClick={() => setShowOffers(true)}>
      <span className="card-name">Tarjoukset</span>
      <span className="card-sub">
        {openCount === 1 ? '1 avoin' : `${openCount} avointa`} · {props.offers.length} yhteensä
      </span>
      <span aria-hidden>›</span>
    </button>
  );

  // Avoin tarjous näytetään kokoelman tai tarjouslistan päällä; sulkeminen palaa edelliseen.
  const offerSheet = openOffer && <OfferSheet key={openOffer.id} offer={openOffer} cardsById={props.cardsById} onClose={() => setOfferId(null)} />;
  const listSheet = showOffers && !openOffer && (
    <OffersListSheet offers={props.offers} cardsById={props.cardsById} onOpen={(o) => setOfferId(o.id)} onClose={() => setShowOffers(false)} />
  );

  if (sorted.length === 0) {
    return (
      <>
      {offersButton}
      {offerSheet}
      {listSheet}
      <div className="empty">
        <div className="empty-icon" aria-hidden>
          📦
        </div>
        <h2>Ei kokoelmia</h2>
        <p>Valitse kortit listasta, avaa alapalkki ja valitse ”Tallenna kokoelmaksi”.</p>
      </div>
      </>
    );
  }

  return (
    <>
      <h1 className="view-title">Kokoelmat</h1>
      {offersButton}
      <ul className="col-list">
        {sorted.map((c) => {
          const value = collectionValue(c, props.cardsById);
          const short = collectionShortages(c, props.cardsById);
          const pieces = c.items.reduce((s, i) => s + i.quantity, 0);
          const ids = new Set(c.items.map((i) => i.cardId));
          const nOffers = props.offers.filter((o) => o.status === 'open' && o.items.some((i) => ids.has(i.cardId))).length;
          return (
            <li key={c.id} className="col-row">
              <button type="button" className="col-main" onClick={() => setOpen(c)}>
                <span className="card-name">{c.name}</span>
                <span className="card-sub">
                  {pieces} kpl · arvo {formatEuro(value)}
                  {c.bundlePriceCents !== null && ` · paketti ${formatEuro(c.bundlePriceCents)}`}
                </span>
                {nOffers > 0 && <span className="card-sub offer-count">{nOffers === 1 ? '1 avoin tarjous' : `${nOffers} avointa tarjousta`}</span>}
                {short.length > 0 && <span className="tag-warn">⚠ {korttia(short.length)} ei riitä varastossa</span>}
              </button>
              <button type="button" className="btn btn-primary col-add" onClick={() => addToSelection(c)}>
                Valintaan
              </button>
            </li>
          );
        })}
      </ul>
      {open && !openOffer && (
        <CollectionSheet
          collection={props.collections.find((c) => c.id === open.id) ?? open}
          offers={props.offers}
          cardsById={props.cardsById}
          onAdd={addToSelection}
          onOpenOffer={(o) => setOfferId(o.id)}
          onClose={() => setOpen(null)}
        />
      )}
      {offerSheet}
      {listSheet}
    </>
  );
}

function CollectionSheet(props: {
  collection: Collection;
  offers: Offer[];
  cardsById: Map<string, Card>;
  onAdd: (c: Collection) => void;
  onOpenOffer: (o: Offer) => void;
  onClose: () => void;
}) {
  const c = props.collection;
  const [basis, setBasis] = useOfferBasis();
  const [showClosed, setShowClosed] = useState(false);
  const evs = offersForCollection(c, props.offers, props.cardsById, basis);
  const openEvs = evs.filter((e) => e.offer.status === 'open');
  const closedEvs = evs.filter((e) => e.offer.status !== 'open');
  // "Paras suhde" vain tarjouksille, jotka ovat kokonaan kokoelman sisällä.
  const insideOpen = openEvs.filter((e) => e.relation === 'inside' && e.ratioPercent !== null);
  const bestId = insideOpen.length > 1 ? insideOpen[0].offer.id : null;
  const shares = cardShares(c, props.cardsById, basis);
  const [name, setName] = useState(c.name);
  const [bundle, setBundle] = useState(centsToInput(c.bundlePriceCents));
  const toast = useToast();
  const short = new Map(collectionShortages(c, props.cardsById).map((s) => [s.cardId, s]));
  const bundleCents = bundle.trim() === '' ? null : parseEuro(bundle);
  const dirty = name.trim() !== c.name || bundleCents !== c.bundlePriceCents;
  const valid = name.trim() !== '' && (bundle.trim() === '' || bundleCents !== null);

  return (
    <Sheet
      title={c.name}
      onClose={props.onClose}
      tall
      footer={
        <div className="btn-col">
          <button
            type="button"
            className="btn btn-primary btn-block"
            onClick={() => {
              props.onAdd(c);
              props.onClose();
            }}
          >
            Lisää valintaan
          </button>
          {dirty && (
            <button
              type="button"
              className="btn btn-secondary btn-block"
              disabled={!valid}
              onClick={async () => {
                await updateCollection(c.id, { name: name.trim(), bundlePriceCents: bundleCents });
                toast('Kokoelma tallennettu');
              }}
            >
              Tallenna muutokset
            </button>
          )}
        </div>
      }
    >
      <div className="form">
        <div className="field">
          <label htmlFor="cs-name">Nimi</label>
          <input id="cs-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
        </div>
        <MoneyInput id="cs-bundle" label="Pakettihinta (valinnainen)" value={bundle} onChange={setBundle} placeholder="–" hint={`Korttien arvo nyt ${formatEuro(collectionValue(c, props.cardsById))}`} />
      </div>
      <ul className="sel-list">
        {c.items.map((it) => {
          const card = props.cardsById.get(it.cardId);
          const s = short.get(it.cardId);
          return (
            <li key={it.cardId} className="sel-row">
              <div className="sel-text">
                {card ? <CardName card={card} /> : <span className="card-name">(poistettu kortti)</span>}
                {card && (
                  <span className="card-sub">
                    {[card.set, card.number && `#${card.number}`, card.condition].filter(Boolean).join(' · ')} · {formatEuro(card.priceCents)}
                    {shares.get(it.cardId) != null && ` · ${shares.get(it.cardId)} % kokoelmasta`}
                  </span>
                )}
                {s && <span className="tag-warn">{s.deleted ? 'Kortti on poistettu' : `Varastossa ${s.have}, kokoelmassa ${s.need}`}</span>}
              </div>
              <span className="qty-pill">× {it.quantity}</span>
            </li>
          );
        })}
      </ul>
      <section className="offers-section">
        <h3 className="list-head">Tarjoukset ({evs.length})</h3>
        {evs.length === 0 ? (
          <p className="muted small">Ei tarjouksia näille korteille. Valitse kortit, kirjoita ostajan tarjous valintaan ja paina ”Tallenna tarjous muistiin”.</p>
        ) : (
          <>
            <BasisToggle basis={basis} onChange={setBasis} />
            <OfferExplainer basis={basis} inCollection />
            <ul className="offer-list">
              {openEvs.map((e) => (
                <OfferRow key={e.offer.id} ev={e} col={e} best={e.offer.id === bestId} basis={basis} cardsById={props.cardsById} onOpen={() => props.onOpenOffer(e.offer)} />
              ))}
            </ul>
            {closedEvs.length > 0 && (
              <>
                <button type="button" className="btn-link" onClick={() => setShowClosed((v) => !v)}>
                  {showClosed ? 'Piilota' : 'Näytä'} hyväksytyt ja hylätyt ({closedEvs.length})
                </button>
                {showClosed && (
                  <ul className="offer-list">
                    {closedEvs.map((e) => (
                      <OfferRow key={e.offer.id} ev={e} col={e} basis={basis} cardsById={props.cardsById} onOpen={() => props.onOpenOffer(e.offer)} />
                    ))}
                  </ul>
                )}
              </>
            )}
          </>
        )}
      </section>
      <div className="danger-zone">
        <ConfirmButton
          label="Poista kokoelma"
          confirmLabel="Vahvista poisto"
          onConfirm={async () => {
            await deleteCollection(c.id);
            toast(`Kokoelma poistettu: ${c.name}`);
            props.onClose();
          }}
        />
        <p className="muted small">Kokoelman poisto ei poista kortteja.</p>
      </div>
    </Sheet>
  );
}
