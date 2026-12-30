import { useState } from 'react';
import { ConfirmButton, MoneyInput, Sheet, TagText, useToast } from '../components/ui';
import { centsToInput, formatEuro, parseEuro } from '../lib/money';
import { cardShares, cardValue, evaluateOffer, offersForCollection, relatedOffers, sameCardGroups, sortOffers, type CollectionOfferEval, type OfferEval, type ValueBasis } from '../lib/offers';
import { acceptOffer, deleteOffer, loadOfferToSelection, rejectOffer, reopenOffer, SaleError, undoLastSale, updateOffer } from '../lib/ops';
import type { Card, Collection, Offer } from '../lib/types';
import { loadOfferBasis, saveOfferBasis } from '../prefs';

export function useOfferBasis(): [ValueBasis, (b: ValueBasis) => void] {
  const [basis, setBasis] = useState<ValueBasis>(loadOfferBasis);
  return [
    basis,
    (b) => {
      saveOfferBasis(b);
      setBasis(b);
    },
  ];
}

export function BasisToggle(props: { basis: ValueBasis; onChange: (b: ValueBasis) => void }) {
  return (
    <div className="field">
      <span className="label">Vertaa tarjouksia</span>
      <div className="segmented small" role="radiogroup" aria-label="Vertailun pohja">
        {(
          [
            ['estimate', 'Omaan hinta-arvioon'],
            ['median', 'Markkinamediaaniin'],
          ] as const
        ).map(([k, l]) => (
          <button type="button" key={k} role="radio" aria-checked={props.basis === k} className={props.basis === k ? 'on' : ''} onClick={() => props.onChange(k)}>
            {l}
          </button>
        ))}
      </div>
      {props.basis === 'median' && <p className="muted small">Korteille, joilta mediaani puuttuu, käytetään omaa hinta-arviota.</p>}
    </div>
  );
}

const basisWord = (b: ValueBasis) => (b === 'median' ? 'markkinamediaanista' : 'hinta-arviosta');

const STATUS_LABEL: Record<Offer['status'], string> = { open: 'Avoin', accepted: 'Hyväksytty', rejected: 'Hylätty' };

function dateText(t: number) {
  return new Date(t).toLocaleDateString('fi-FI', { day: 'numeric', month: 'numeric' });
}

/** Samoja kortteja koskevien tarjousten värit (kierrätetään, jos ryhmiä on enemmän). */
const SAME_COLORS = 4;

/**
 * Tarjousrivi listassa: tiedot vasemmalla, luvut oikealla (vertailuprosentti isona,
 * alla tarjous ja suluissa korttien arvo). Kortit ja kokoelmatiedot avautuvat erikseen.
 */
export function OfferRow(props: {
  ev: OfferEval & { offer: Offer };
  col?: CollectionOfferEval;
  same?: number;
  basis: ValueBasis;
  cardsById: Map<string, Card>;
  onOpen: () => void;
}) {
  const [open, setOpen] = useState(false);
  const { ev, col } = props;
  const o = ev.offer;
  const nCards = o.items.reduce((s, i) => s + i.quantity, 0);
  const same = props.same !== undefined ? ` same same-${props.same % SAME_COLORS}` : '';
  return (
    <li className={`offer-row offer-${o.status}${same}`}>
      <button type="button" className="offer-main" onClick={props.onOpen}>
        <span className="offer-info">
          <span className="offer-who">
            {o.label && <span className="offer-label">{o.label}</span>}
            <span className="card-name">{o.buyer || 'Ostaja ei tiedossa'}</span>
          </span>
          <span className="offer-chips">
            {o.status !== 'open' && <span className={`chip chip-status-${o.status}`}>{STATUS_LABEL[o.status]}</span>}
            {col?.relation === 'partial' && <span className="chip chip-partial">Myös muita kortteja</span>}
          </span>
        </span>
        <span className="offer-nums">
          <span className="offer-ratio">{ev.ratioPercent !== null ? `${ev.ratioPercent} %` : '–'}</span>
          <span className="offer-money">
            {formatEuro(o.amountCents)} <span className="muted">({formatEuro(ev.valueCents)})</span>
          </span>
        </span>
      </button>
      {ev.ratioPercent === null && <span className="tag-warn offer-warn">Kortteja on poistettu, vertailua ei voi laskea</span>}
      {o.status === 'open' && ev.unavailable.length > 0 && <span className="tag-warn offer-warn">⚠ Ei enää varastossa: {ev.unavailable.join(', ')}</span>}
      <button type="button" className="offer-toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span>{nCards === 1 ? '1 kortti' : `${nCards} korttia`}</span>
        <span aria-hidden>{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <div className="offer-details">
          <ul className="share-list">
            {o.items.map((it) => {
              const c = props.cardsById.get(it.cardId);
              return (
                <li key={it.cardId}>
                  <span>
                    {c?.name ?? it.name}
                    <TagText tag={c ? c.tag : (it.tag ?? '')} />
                    {it.quantity > 1 && ` × ${it.quantity}`}
                    {!c && ' (poistettu)'}
                  </span>
                  <span>{c ? formatEuro(cardValue(c, props.basis) * it.quantity) : '–'}</span>
                </li>
              );
            })}
          </ul>
          {col && col.sharePercent !== null && col.outcomeCents !== null && (
            <p className="muted small">
              Kortit ovat {col.sharePercent} % kokoelman arvosta ({formatEuro(col.collectionValueCents)}).{' '}
              {col.remaining.length === 0 ? 'Koko kokoelma.' : `Jos loput myydään arviolla: yhteensä ${formatEuro(col.outcomeCents)}.`}
            </p>
          )}
          {col?.relation === 'partial' && <p className="muted small">Kokoelman ulkopuolelta: {col.outside.join(', ')}</p>}
          {o.note && <p className="muted small">Muistiinpano: {o.note}</p>}
        </div>
      )}
    </li>
  );
}

/** Lyhyt ohje listan yläpuolella; tarkempi selitys taitettuna. */
function OfferListHead(props: { basis: ValueBasis; inCollection?: boolean; hasSame: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="offer-list-head">
      <p className="muted small">
        Isompi prosentti on parempi tarjous. Oikealla tarjous ja suluissa korttien {props.basis === 'median' ? 'markkinamediaani' : 'hinta-arvio'}.
        {props.hasSame && ' Samalla värillä merkityt tarjoukset koskevat täsmälleen samoja kortteja.'}{' '}
        <button type="button" className="btn-link inline" onClick={() => setOpen((v) => !v)}>
          {open ? 'Piilota selitys' : 'Miten lasketaan?'}
        </button>
      </p>
      {open && <OfferExplainer basis={props.basis} inCollection={props.inCollection} />}
    </div>
  );
}

/** Selitys vertailuluvuista. */
export function OfferExplainer(props: { basis: ValueBasis; inCollection?: boolean }) {
  return (
    <p className="muted small offer-explainer">
      Prosentti kertoo, paljonko ostaja tarjoaa suhteessa tarjoamiensa korttien {props.basis === 'median' ? 'markkinamediaaniin' : 'hinta-arvioon'}: 80 € tarjous
      korteista, joiden arvo on 90 €, on 89 %. Mitä suurempi prosentti, sitä parempi tarjous.
      {props.inCollection && ' "Yhteensä" on tarjous plus kokoelmaan jäävien korttien arvo, eli paljonko koko kokoelmasta saisi, jos loput myydään myöhemmin arviohintaan.'}
    </p>
  );
}

/** Kaikki tarjoukset. */
export function OffersListSheet(props: { offers: Offer[]; cardsById: Map<string, Card>; onOpen: (o: Offer) => void; onClose: () => void }) {
  const [basis, setBasis] = useOfferBasis();
  const [showClosed, setShowClosed] = useState(false);
  const evs = sortOffers(props.offers.map((offer) => ({ ...evaluateOffer(offer, props.cardsById, basis), offer })));
  const open = evs.filter((e) => e.offer.status === 'open');
  const closed = evs.filter((e) => e.offer.status !== 'open');
  const same = sameCardGroups(open.map((e) => e.offer));
  return (
    <Sheet title="Tarjoukset" onClose={props.onClose} tall>
      {props.offers.length === 0 ? (
        <p className="empty small">Ei tarjouksia. Valitse kortit, kirjoita ostajan tarjous ja paina ”Tallenna tarjous muistiin”.</p>
      ) : (
        <>
          <BasisToggle basis={basis} onChange={setBasis} />
          <OfferListHead basis={basis} hasSame={same.size > 0} />
          <h3 className="list-head">Avoimet ({open.length})</h3>
          {open.length === 0 ? (
            <p className="muted small">Ei avoimia tarjouksia.</p>
          ) : (
            <ul className="offer-list">
              {open.map((e) => (
                <OfferRow key={e.offer.id} ev={e} same={same.get(e.offer.id)} basis={basis} cardsById={props.cardsById} onOpen={() => props.onOpen(e.offer)} />
              ))}
            </ul>
          )}
          {closed.length > 0 && (
            <>
              <button type="button" className="btn-link" onClick={() => setShowClosed((v) => !v)}>
                {showClosed ? 'Piilota' : 'Näytä'} hyväksytyt ja hylätyt ({closed.length})
              </button>
              {showClosed && (
                <ul className="offer-list">
                  {closed.map((e) => (
                    <OfferRow key={e.offer.id} ev={e} basis={basis} cardsById={props.cardsById} onOpen={() => props.onOpen(e.offer)} />
                  ))}
                </ul>
              )}
            </>
          )}
        </>
      )}
    </Sheet>
  );
}

/** Yksittäinen tarjous: tiedot, muokkaus ja päätös. */
export function OfferSheet(props: {
  offer: Offer;
  offers: Offer[];
  collections: Collection[];
  cardsById: Map<string, Card>;
  onOpenOffer: (o: Offer) => void;
  onClose: () => void;
}) {
  const o = props.offer;
  const [basis] = useOfferBasis();
  const [buyer, setBuyer] = useState(o.buyer);
  const [labelText, setLabelText] = useState(o.label ?? '');
  const [amount, setAmount] = useState(centsToInput(o.amountCents));
  const [note, setNote] = useState(o.note);
  const toast = useToast();
  const ev = evaluateOffer(o, props.cardsById, basis);
  const amountCents = parseEuro(amount);
  const dirty = labelText.trim() !== (o.label ?? '') || buyer.trim() !== o.buyer || note.trim() !== o.note || amountCents !== o.amountCents;
  const canAccept = o.status === 'open' && ev.unavailable.length === 0 && ev.deleted.length === 0 && !dirty;

  async function accept() {
    try {
      const sale = await acceptOffer(o.id);
      props.onClose();
      toast(`Myyty ${formatEuro(sale.actualCents)}${o.buyer ? `: ${o.buyer}` : ''}`, {
        action: {
          label: 'Peru',
          run: async () => {
            const r = await undoLastSale();
            if (r) toast('Myynti peruttu, tarjous on taas avoin');
          },
        },
      });
    } catch (e) {
      toast(e instanceof SaleError ? e.message : 'Myynnin kirjaus epäonnistui', { tone: 'error' });
    }
  }

  return (
    <Sheet
      title="Tarjous"
      onClose={props.onClose}
      tall
      footer={
        <div className="btn-col">
          {dirty ? (
            <button
              type="button"
              className="btn btn-primary btn-block"
              disabled={amountCents === null}
              onClick={async () => {
                await updateOffer(o.id, { label: labelText, buyer, note, amountCents: amountCents! });
                toast('Tarjous tallennettu');
              }}
            >
              Tallenna muutokset
            </button>
          ) : (
            o.status === 'open' && (
              <button type="button" className="btn btn-primary btn-block" disabled={!canAccept} onClick={accept}>
                Hyväksy ja myy {formatEuro(o.amountCents)}
              </button>
            )
          )}
          <div className="btn-row">
            {o.status === 'open' && (
              <button
                type="button"
                className="btn btn-secondary btn-grow"
                onClick={async () => {
                  await rejectOffer(o.id);
                  toast('Tarjous hylätty', { action: { label: 'Kumoa', run: () => reopenOffer(o.id) } });
                }}
              >
                Hylkää
              </button>
            )}
            {o.status === 'rejected' && (
              <button type="button" className="btn btn-secondary btn-grow" onClick={() => reopenOffer(o.id)}>
                Palauta avoimeksi
              </button>
            )}
            {o.status !== 'accepted' && (
              <button
                type="button"
                className="btn btn-secondary btn-grow"
                onClick={async () => {
                  const r = await loadOfferToSelection(o.id);
                  toast(r.missing ? `Kortit valintaan. ${r.missing} korttia puuttuu varastosta.` : 'Tarjouksen kortit ovat nyt valintana');
                  props.onClose();
                }}
              >
                Kortit valintaan
              </button>
            )}
          </div>
        </div>
      }
    >
      <div className="form">
        <div className="field-row">
          <div className="field w-label">
            <label htmlFor="of-label">Nimi</label>
            <input id="of-label" value={labelText} onChange={(e) => setLabelText(e.target.value)} autoComplete="off" placeholder="esim. T1" maxLength={20} />
          </div>
          <div className="field grow">
            <label htmlFor="of-buyer">Ostaja</label>
            <input id="of-buyer" value={buyer} onChange={(e) => setBuyer(e.target.value)} autoComplete="off" placeholder="esim. Pekka, pöytä 12" />
          </div>
        </div>
      </div>
      <div className="summary">
        <span className="summary-label">{STATUS_LABEL[o.status]} tarjous</span>
        <span className="summary-value">{formatEuro(o.amountCents)}</span>
      </div>
      {ev.ratioPercent !== null && (
        <p className="offer-metric">
          <strong>{ev.ratioPercent} %</strong> korttien {basisWord(basis)} ({formatEuro(ev.valueCents)})
        </p>
      )}
      {o.status === 'accepted' && <p className="muted small">Hyväksytty ja kirjattu myynniksi{o.decidedAt ? ` ${dateText(o.decidedAt)}` : ''}. Myynnin voi perua Myynnit-välilehdeltä.</p>}
      {o.status === 'open' && ev.unavailable.length > 0 && <p className="warn-box">Ei enää varastossa: {ev.unavailable.join(', ')}. Tarjousta ei voi hyväksyä.</p>}
      {ev.deleted.length > 0 && <p className="warn-box">Poistettuja kortteja: {ev.deleted.join(', ')}.</p>}

      <ul className="sel-list">
        {o.items.map((it) => {
          const c = props.cardsById.get(it.cardId);
          const v = c ? (basis === 'median' && c.marketMedianCents != null ? c.marketMedianCents : c.priceCents) : null;
          return (
            <li key={it.cardId} className="sel-row">
              <div className="sel-text">
                <span className="card-name">
                  {c?.name ?? it.name}
                  <TagText tag={c ? c.tag : it.tag} />
                </span>
                <span className="card-sub">
                  {c ? [c.set, c.number && `#${c.number}`, c.condition].filter(Boolean).join(' · ') : 'poistettu kortti'}
                  {v !== null && ` · ${formatEuro(v)}`}
                </span>
              </div>
              {it.quantity > 1 && <span className="qty-pill">× {it.quantity}</span>}
            </li>
          );
        })}
      </ul>

      <div className="form">
        {o.status !== 'accepted' && <MoneyInput id="of-amount" label="Tarjottu summa" value={amount} onChange={setAmount} />}
        <div className="field">
          <label htmlFor="of-note">Muistiinpano</label>
          <textarea id="of-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </div>
      <RelatedOffers offer={o} offers={props.offers} collections={props.collections} cardsById={props.cardsById} basis={basis} onOpen={props.onOpenOffer} />
      <div className="danger-zone">
        <ConfirmButton
          label="Poista tarjous"
          confirmLabel="Vahvista poisto"
          onConfirm={async () => {
            await deleteOffer(o.id);
            toast('Tarjous poistettu');
            props.onClose();
          }}
        />
        {o.status === 'accepted' && <p className="muted small">Tarjouksen poisto ei poista myyntiä.</p>}
      </div>
    </Sheet>
  );
}

/** Tarjousikkunan vertailulista: samat kortit ja saman kokoelman muut avoimet tarjoukset. */
function RelatedOffers(props: { offer: Offer; offers: Offer[]; collections: Collection[]; cardsById: Map<string, Card>; basis: ValueBasis; onOpen: (o: Offer) => void }) {
  const related = relatedOffers(props.offer, props.offers, props.collections);
  const evs = sortOffers(related.map((offer) => ({ ...evaluateOffer(offer, props.cardsById, props.basis), offer })));
  const same = sameCardGroups([props.offer, ...related]);
  const mine = same.get(props.offer.id);
  return (
    <section>
      <h3 className="list-head">Muut tarjoukset ({evs.length})</h3>
      {evs.length === 0 ? (
        <p className="muted small">Ei muita avoimia tarjouksia samoista korteista tai samasta kokoelmasta.</p>
      ) : (
        <>
          <p className="muted small offer-related-hint">
            {mine !== undefined && <span className={`same-dot same-${mine % SAME_COLORS}`} aria-hidden />}
            {mine !== undefined
              ? 'Tällä värillä: täsmälleen samat kortit kuin tässä tarjouksessa. Muut koskevat samaa kokoelmaa.'
              : 'Ei tarjouksia täsmälleen samoista korteista; nämä koskevat samaa kokoelmaa.'}
          </p>
          <ul className="offer-list">
            {evs.map((e) => (
              <OfferRow
                key={e.offer.id}
                ev={e}
                same={mine !== undefined && same.get(e.offer.id) === mine ? mine : undefined}
                basis={props.basis}
                cardsById={props.cardsById}
                onOpen={() => props.onOpen(e.offer)}
              />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** Yhden kokoelman tarjoukset vertailtuna: avoimet parhaasta alkaen, sitten suljetut. */
export function CollectionOffers(props: {
  collection: Collection;
  offers: Offer[];
  cardsById: Map<string, Card>;
  basis: ValueBasis;
  setBasis: (b: ValueBasis) => void;
  onOpenOffer: (o: Offer) => void;
}) {
  const [showClosed, setShowClosed] = useState(false);
  const { basis } = props;
  const evs = offersForCollection(props.collection, props.offers, props.cardsById, basis);
  const openEvs = evs.filter((e) => e.offer.status === 'open');
  const closedEvs = evs.filter((e) => e.offer.status !== 'open');
  const same = sameCardGroups(openEvs.map((e) => e.offer));
  return (
    <>
      <h3 className="list-head">Tarjoukset ({evs.length})</h3>
      {evs.length === 0 ? (
        <p className="muted small">Ei tarjouksia näille korteille. Valitse kortit, kirjoita ostajan tarjous valintaan ja paina ”Tallenna tarjous muistiin”.</p>
      ) : (
        <>
          <BasisToggle basis={basis} onChange={props.setBasis} />
          <OfferListHead basis={basis} inCollection hasSame={same.size > 0} />
          <ul className="offer-list">
            {openEvs.map((e) => (
              <OfferRow key={e.offer.id} ev={e} col={e} same={same.get(e.offer.id)} basis={basis} cardsById={props.cardsById} onOpen={() => props.onOpenOffer(e.offer)} />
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
    </>
  );
}

interface Group {
  collection: Collection;
  evs: CollectionOfferEval[];
  open: CollectionOfferEval[];
  best: CollectionOfferEval | undefined;
}

/** Tarjoukset-välilehti: ensin kokoelmittain koottuna, sitten yhden kokoelman vertailu. */
export function OffersView(props: { collections: Collection[]; offers: Offer[]; cardsById: Map<string, Card> }) {
  const [basis, setBasis] = useOfferBasis();
  const [groupId, setGroupId] = useState<string | null>(null);
  const [offerId, setOfferId] = useState<string | null>(null);
  const [showOther, setShowOther] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const groups: Group[] = props.collections
    .map((collection) => {
      const evs = offersForCollection(collection, props.offers, props.cardsById, basis);
      const open = evs.filter((e) => e.offer.status === 'open');
      const best = open.find((e) => e.relation === 'inside' && e.ratioPercent !== null);
      return { collection, evs, open, best };
    })
    .filter((g) => g.evs.length > 0)
    .sort((a, b) => b.open.length - a.open.length || a.collection.name.localeCompare(b.collection.name, 'fi'));

  const inSomeCollection = new Set(props.collections.flatMap((c) => c.items.map((i) => i.cardId)));
  const other = props.offers.filter((o) => !o.items.some((i) => inSomeCollection.has(i.cardId)));
  const otherOpen = other.filter((o) => o.status === 'open').length;

  const group = groups.find((g) => g.collection.id === groupId);
  const offer = props.offers.find((o) => o.id === offerId);

  return (
    <>
      <h1 className="view-title">Tarjoukset</h1>
      <BasisToggle basis={basis} onChange={setBasis} />
      {groups.length === 0 && other.length === 0 && <p className="empty small">Ei tarjouksia.</p>}
      <ul className="offer-groups">
        {groups.map((g) => (
          <li key={g.collection.id}>
            <button type="button" className={`offer-group${g.open.length === 0 ? ' closed' : ''}`} onClick={() => setGroupId(g.collection.id)}>
              <span className="offer-group-head">
                <span className="card-name">{g.collection.name}</span>
                <span className="offer-group-count">{g.open.length === 1 ? '1 avoin' : `${g.open.length} avointa`}</span>
              </span>
              {g.best ? (
                <span className="card-sub">
                  Paras suhde: {[g.best.offer.label, g.best.offer.buyer].filter(Boolean).join(' · ') || 'tarjous'} {formatEuro(g.best.offer.amountCents)} ={' '}
                  <strong>{g.best.ratioPercent} %</strong> {basisWord(basis)}
                </span>
              ) : (
                <span className="card-sub">{g.open.length ? 'Avoimet tarjoukset sisältävät myös muita kortteja' : 'Ei avoimia tarjouksia'}</span>
              )}
              <span className="card-sub">
                Kokoelman arvo {formatEuro(g.evs[0].collectionValueCents)} · tarjouksia yhteensä {g.evs.length}
              </span>
            </button>
          </li>
        ))}
        {other.length > 0 && (
          <li>
            <button type="button" className={`offer-group${otherOpen === 0 ? ' closed' : ''}`} onClick={() => setShowOther(true)}>
              <span className="offer-group-head">
                <span className="card-name">Muut tarjoukset</span>
                <span className="offer-group-count">{otherOpen === 1 ? '1 avoin' : `${otherOpen} avointa`}</span>
              </span>
              <span className="card-sub">Kortit eivät kuulu mihinkään kokoelmaan</span>
            </button>
          </li>
        )}
      </ul>
      {props.offers.length > 0 && (
        <button type="button" className="btn btn-secondary btn-block" onClick={() => setShowAll(true)}>
          Kaikki tarjoukset listana ({props.offers.length})
        </button>
      )}

      {offer ? (
        <OfferSheet
          key={offer.id}
          offer={offer}
          offers={props.offers}
          collections={props.collections}
          cardsById={props.cardsById}
          onOpenOffer={(x) => setOfferId(x.id)}
          onClose={() => setOfferId(null)}
        />
      ) : group ? (
        <Sheet title={`${group.collection.name}: tarjoukset`} onClose={() => setGroupId(null)} tall>
          <CollectionOffers collection={group.collection} offers={props.offers} cardsById={props.cardsById} basis={basis} setBasis={setBasis} onOpenOffer={(o) => setOfferId(o.id)} />
          <CardShares collection={group.collection} cardsById={props.cardsById} basis={basis} />
        </Sheet>
      ) : showOther ? (
        <OffersListSheet offers={other} cardsById={props.cardsById} onOpen={(o) => setOfferId(o.id)} onClose={() => setShowOther(false)} />
      ) : (
        showAll && <OffersListSheet offers={props.offers} cardsById={props.cardsById} onOpen={(o) => setOfferId(o.id)} onClose={() => setShowAll(false)} />
      )}
    </>
  );
}

/** Kokoelman korttien arvot ja osuudet: vertailun pohja näkyviin. */
function CardShares(props: { collection: Collection; cardsById: Map<string, Card>; basis: ValueBasis }) {
  const [open, setOpen] = useState(false);
  const shares = cardShares(props.collection, props.cardsById, props.basis);
  return (
    <section>
      <button type="button" className="btn-link" onClick={() => setOpen((v) => !v)}>
        {open ? 'Piilota' : 'Näytä'} korttien arvot ja osuudet kokoelmasta
      </button>
      {open && (
        <ul className="share-list">
          {props.collection.items.map((it) => {
            const c = props.cardsById.get(it.cardId);
            if (!c) return null;
            return (
              <li key={it.cardId}>
                <span>
                  {c.name}
                  <TagText tag={c.tag} />
                  {it.quantity > 1 && ` × ${it.quantity}`}
                </span>
                <span>
                  {formatEuro(cardValue(c, props.basis) * it.quantity)} · {shares.get(it.cardId) ?? '–'} %
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
