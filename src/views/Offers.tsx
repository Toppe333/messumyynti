import { useState } from 'react';
import { ConfirmButton, MoneyInput, Sheet, TagText, useToast } from '../components/ui';
import { centsToInput, formatEuro, parseEuro } from '../lib/money';
import { evaluateOffer, sortOffers, type CollectionOfferEval, type OfferEval, type ValueBasis } from '../lib/offers';
import { acceptOffer, deleteOffer, loadOfferToSelection, rejectOffer, reopenOffer, SaleError, undoLastSale, updateOffer } from '../lib/ops';
import type { Card, Offer, OfferItem } from '../lib/types';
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

/** Tarjouksen kortit lyhyesti: "Ditto [a] [b] [c] · Charizard". */
export function OfferCards(props: { items: OfferItem[]; cardsById: Map<string, Card> }) {
  const groups = new Map<string, { tags: string[]; untagged: number }>();
  for (const it of props.items) {
    const c = props.cardsById.get(it.cardId);
    const name = c?.name ?? it.name;
    const tag = c ? c.tag : it.tag;
    const g = groups.get(name) ?? { tags: [], untagged: 0 };
    if (tag) g.tags.push(tag);
    else g.untagged += it.quantity;
    groups.set(name, g);
  }
  return (
    <span className="card-name offer-cards">
      {[...groups].map(([name, g], i) => (
        <span key={name}>
          {i > 0 && ' · '}
          {name}
          {g.tags.length > 0 && (
            <span className="tag-text">
              {' '}
              {g.tags
                .sort((a, b) => a.localeCompare(b, 'fi', { numeric: true }))
                .map((t) => `[${t}]`)
                .join(' ')}
            </span>
          )}
          {g.untagged > 1 && ` × ${g.untagged}`}
        </span>
      ))}
    </span>
  );
}

const STATUS_LABEL: Record<Offer['status'], string> = { open: 'Avoin', accepted: 'Hyväksytty', rejected: 'Hylätty' };

function dateText(t: number) {
  return new Date(t).toLocaleDateString('fi-FI', { day: 'numeric', month: 'numeric' });
}

/** Tarjousrivi listassa. Kokoelman sisällä näytetään myös osuus kokoelmasta ja kokonaistulos. */
export function OfferRow(props: { ev: OfferEval & { offer: Offer }; col?: CollectionOfferEval; best?: boolean; basis: ValueBasis; cardsById: Map<string, Card>; onOpen: () => void }) {
  const { ev } = props;
  const o = ev.offer;
  const col = props.col;
  return (
    <li className={`offer-row offer-${o.status}`}>
      <button type="button" className="offer-main" onClick={props.onOpen}>
        <span className="offer-top">
          <span>
            {o.label && <span className="offer-label">{o.label}</span>}
            <OfferCards items={o.items} cardsById={props.cardsById} />
          </span>
          <span className="offer-amount">{formatEuro(o.amountCents)}</span>
        </span>
        <span className="card-sub">
          {[o.buyer || 'Ostaja ei tiedossa', dateText(o.createdAt)].join(' · ')}
          {o.status !== 'open' && <span className={`chip chip-status-${o.status}`}>{STATUS_LABEL[o.status]}</span>}
          {props.best && <span className="chip chip-best">Paras suhde</span>}
        </span>
        {ev.ratioPercent !== null ? (
          <span className="offer-metric">
            <strong>{ev.ratioPercent} %</strong> korttien {basisWord(props.basis)} ({formatEuro(ev.valueCents)})
          </span>
        ) : (
          <span className="tag-warn">Kortteja on poistettu, vertailua ei voi laskea</span>
        )}
        {col && col.sharePercent !== null && col.outcomeCents !== null && (
          <span className="card-sub">
            Kortit ovat {col.sharePercent} % kokoelman arvosta ({formatEuro(col.collectionValueCents)}).{' '}
            {col.remaining.length === 0
              ? 'Koko kokoelma.'
              : `Jos loput myydään arviolla: yhteensä ${formatEuro(col.outcomeCents)}.`}
          </span>
        )}
        {col && col.relation === 'partial' && <span className="card-sub">Sisältää muita kortteja: {col.outside.join(', ')}</span>}
        {o.status === 'open' && ev.unavailable.length > 0 && <span className="tag-warn">⚠ Ei enää varastossa: {ev.unavailable.join(', ')}</span>}
      </button>
    </li>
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
  return (
    <Sheet title="Tarjoukset" onClose={props.onClose} tall>
      {props.offers.length === 0 ? (
        <p className="empty small">Ei tarjouksia. Valitse kortit, kirjoita ostajan tarjous ja paina ”Tallenna tarjous muistiin”.</p>
      ) : (
        <>
          <BasisToggle basis={basis} onChange={setBasis} />
          <OfferExplainer basis={basis} />
          <h3 className="list-head">Avoimet ({open.length})</h3>
          {open.length === 0 ? (
            <p className="muted small">Ei avoimia tarjouksia.</p>
          ) : (
            <ul className="offer-list">
              {open.map((e) => (
                <OfferRow key={e.offer.id} ev={e} basis={basis} cardsById={props.cardsById} onOpen={() => props.onOpen(e.offer)} />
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
export function OfferSheet(props: { offer: Offer; cardsById: Map<string, Card>; onClose: () => void }) {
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
      title={[o.label, o.buyer].filter(Boolean).length ? `Tarjous: ${[o.label, o.buyer].filter(Boolean).join(' · ')}` : 'Tarjous'}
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
        {o.status !== 'accepted' && <MoneyInput id="of-amount" label="Tarjottu summa" value={amount} onChange={setAmount} />}
        <div className="field">
          <label htmlFor="of-note">Muistiinpano</label>
          <textarea id="of-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </div>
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
