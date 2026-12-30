import { useState } from 'react';
import { CardName, MoneyInput, Sheet, Stepper, useToast } from '../components/ui';
import {
  compareOffer,
  floorSummary,
  formatPercent,
  selectionMatchesCollection,
  totalEstimate,
  countPieces,
  type SelectionLine,
  displayName,
} from '../lib/calc';
import { formatEuro, formatEuroSigned, parseEuro, centsToInput } from '../lib/money';
import { clearSelection, recordSale, saveCollection, saveOffer, setSelectedQuantity, setSelection, undoLastSale, SaleError } from '../lib/ops';
import { offerMatchesSelection } from '../lib/offers';
import type { Collection, Offer, Selection } from '../lib/types';

function Diff(props: { label: string; reference: number; offer: number }) {
  const c = compareOffer(props.reference, props.offer);
  const tone = c.diffCents < 0 ? 'neg' : c.diffCents > 0 ? 'pos' : 'zero';
  return (
    <div className={`diff diff-${tone}`}>
      <span className="diff-label">
        {props.label} {formatEuro(props.reference)}
      </span>
      <span className="diff-value">
        {formatEuroSigned(c.diffCents)}
        {c.percent !== null && <span className="diff-pct"> · {formatPercent(c.percent)}</span>}
      </span>
    </div>
  );
}

type Mode = 'main' | 'sell' | 'save' | 'offer';

export function SelectionSheet(props: {
  lines: SelectionLine[];
  selection: Selection;
  collections: Collection[];
  offers: Offer[];
  offer: string;
  setOffer: (v: string) => void;
  onClose: () => void;
}) {
  // Alarajat ovat tämän komponentin tilaa: ne piiloutuvat aina, kun näkymä suljetaan.
  const [showFloors, setShowFloors] = useState(false);
  const [mode, setMode] = useState<Mode>('main');
  const [actual, setActual] = useState('');
  const [colName, setColName] = useState('');
  const [colBundle, setColBundle] = useState('');
  const [buyer, setBuyer] = useState('');
  const [offerLabel, setOfferLabel] = useState('');
  const [offerNote, setOfferNote] = useState('');
  const [offerAmount, setOfferAmount] = useState('');
  const toast = useToast();

  const { lines } = props;
  const estimate = totalEstimate(lines);
  const pieces = countPieces(lines);
  const offerCents = parseEuro(props.offer);
  const floors = floorSummary(lines);
  const match = props.collections.find((c) => selectionMatchesCollection(props.selection, c));
  const overStock = lines.filter((l) => l.quantity > l.card.quantity);
  const sameOffers = props.offers.filter((o) => o.status === 'open' && offerMatchesSelection(o, props.selection));

  async function clear() {
    const prev = await clearSelection();
    props.setOffer('');
    props.onClose();
    toast('Valinta tyhjennetty', { action: { label: 'Kumoa', run: () => setSelection(prev) } });
  }

  async function sell() {
    const cents = parseEuro(actual);
    if (cents === null) return;
    try {
      const sale = await recordSale(cents);
      props.setOffer('');
      props.onClose();
      toast(`Myyty ${formatEuro(sale.actualCents)}`, {
        action: {
          label: 'Peru',
          run: async () => {
            const r = await undoLastSale();
            if (r) toast(r.missing.length ? `Myynti peruttu. Poistettuja kortteja ei palautettu: ${r.missing.join(', ')}` : 'Myynti peruttu, varasto palautettu');
          },
        },
      });
    } catch (e) {
      toast(e instanceof SaleError ? e.message : 'Myynnin kirjaus epäonnistui', { tone: 'error' });
    }
  }

  async function saveCol() {
    const bundle = colBundle.trim() === '' ? null : parseEuro(colBundle);
    if (!colName.trim() || (colBundle.trim() !== '' && bundle === null)) return;
    await saveCollection(colName, props.selection, bundle);
    toast(`Kokoelma tallennettu: ${colName.trim()}`);
    setMode('main');
    setColName('');
    setColBundle('');
  }

  if (mode === 'sell') {
    const cents = parseEuro(actual);
    return (
      <Sheet
        title="Merkitse myydyksi"
        onClose={props.onClose}
        footer={
          <div className="btn-row">
            <button type="button" className="btn btn-secondary" onClick={() => setMode('main')}>
              Takaisin
            </button>
            <button type="button" className="btn btn-primary btn-grow" disabled={cents === null || overStock.length > 0} onClick={sell}>
              Kirjaa myynti {cents !== null && formatEuro(cents)}
            </button>
          </div>
        }
      >
        <p className="muted">
          {pieces} kpl · arvio {formatEuro(estimate)}
        </p>
        <MoneyInput label="Toteutunut hinta" value={actual} onChange={setActual} large autoFocus />
        {cents !== null && <Diff label="Arvio" reference={estimate} offer={cents} />}
        {overStock.length > 0 && <p className="warn-box">Varasto ei riitä: {overStock.map((l) => displayName(l.card)).join(', ')}. Korjaa määrät ensin.</p>}
        <p className="muted small">Kirjaus vähentää varastoa ja tyhjentää valinnan. Viimeisimmän myynnin voi perua.</p>
      </Sheet>
    );
  }

  if (mode === 'offer') {
    const cents = parseEuro(offerAmount);
    return (
      <Sheet
        title="Tallenna tarjous"
        onClose={props.onClose}
        footer={
          <div className="btn-row">
            <button type="button" className="btn btn-secondary" onClick={() => setMode('main')}>
              Takaisin
            </button>
            <button
              type="button"
              className="btn btn-primary btn-grow"
              disabled={cents === null}
              onClick={async () => {
                try {
                  await saveOffer({ label: offerLabel, buyer, note: offerNote, amountCents: cents!, selection: props.selection });
                  toast(`Tarjous tallennettu: ${[offerLabel.trim(), formatEuro(cents!), buyer.trim()].filter(Boolean).join(', ')}`);
                  props.setOffer('');
                  setBuyer('');
                  setOfferLabel('');
                  setOfferNote('');
                  setMode('main');
                } catch (e) {
                  toast(e instanceof SaleError ? e.message : 'Tallennus epäonnistui', { tone: 'error' });
                }
              }}
            >
              Tallenna tarjous
            </button>
          </div>
        }
      >
        <div className="form">
          <div className="field-row">
            <div className="field w-label">
              <label htmlFor="so-label">Nimi</label>
              <input id="so-label" value={offerLabel} onChange={(e) => setOfferLabel(e.target.value)} placeholder="esim. T1" maxLength={20} autoFocus autoComplete="off" />
            </div>
            <div className="field grow">
              <label htmlFor="so-buyer">Ostaja</label>
              <input id="so-buyer" value={buyer} onChange={(e) => setBuyer(e.target.value)} placeholder="esim. Pekka, pöytä 12" autoComplete="off" />
            </div>
          </div>
          <p className="muted small">Molemmat ovat valinnaisia.</p>
          <MoneyInput id="so-amount" label="Tarjottu summa" value={offerAmount} onChange={setOfferAmount} hint={`Korttien arvio ${formatEuro(estimate)}`} />
          {cents !== null && <Diff label="Arvio" reference={estimate} offer={cents} />}
          <div className="field">
            <label htmlFor="so-note">Muistiinpano (valinnainen)</label>
            <textarea id="so-note" rows={2} value={offerNote} onChange={(e) => setOfferNote(e.target.value)} placeholder="esim. palaa iltapäivällä" />
          </div>
          <p className="muted small">
            {lines.length === 1 ? '1 kortti' : `${lines.length} korttia`}, {pieces} kpl. Tarjouksen löydät Kokoelmat-välilehdeltä. Valinta säilyy, joten voit kirjata saman korttijoukon toisen ostajan tarjouksen.
          </p>
        </div>
      </Sheet>
    );
  }

  if (mode === 'save') {
    const bundleInvalid = colBundle.trim() !== '' && parseEuro(colBundle) === null;
    return (
      <Sheet
        title="Tallenna kokoelmaksi"
        onClose={props.onClose}
        footer={
          <div className="btn-row">
            <button type="button" className="btn btn-secondary" onClick={() => setMode('main')}>
              Takaisin
            </button>
            <button type="button" className="btn btn-primary btn-grow" disabled={!colName.trim() || bundleInvalid} onClick={saveCol}>
              Tallenna kokoelma
            </button>
          </div>
        }
      >
        <div className="form">
          <div className="field">
            <label htmlFor="col-name">Kokoelman nimi</label>
            <input id="col-name" value={colName} onChange={(e) => setColName(e.target.value)} placeholder="esim. Ditto-kokoelma" autoFocus autoComplete="off" />
          </div>
          <MoneyInput id="col-bundle" label="Pakettihinta (valinnainen)" value={colBundle} onChange={setColBundle} placeholder="–" hint={`Korttien arvo yhteensä ${formatEuro(estimate)}`} />
          <p className="muted small">
            {lines.length} eri korttia, {pieces} kpl.
          </p>
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet
      title={`Valinta · ${pieces} kpl`}
      onClose={props.onClose}
      tall
      footer={
        <div className="btn-col">
          <button
            type="button"
            className="btn btn-primary btn-block"
            disabled={lines.length === 0}
            onClick={() => {
              setActual(offerCents !== null ? centsToInput(offerCents) : centsToInput(estimate));
              setMode('sell');
            }}
          >
            Merkitse myydyksi
          </button>
          <div className="btn-row">
            <button type="button" className="btn btn-secondary btn-grow" disabled={lines.length === 0} onClick={() => setMode('save')}>
              Tallenna kokoelmaksi
            </button>
            <button type="button" className="btn btn-danger-outline btn-grow" disabled={lines.length === 0} onClick={clear}>
              Tyhjennä valinta
            </button>
          </div>
        </div>
      }
    >
      {lines.length === 0 ? (
        <p className="empty small">Valinta on tyhjä. Napauta kortteja listassa lisätäksesi niitä.</p>
      ) : (
        <>
          <div className="summary">
            <span className="summary-label">Arvio yhteensä</span>
            <span className="summary-value">{formatEuro(estimate)}</span>
          </div>

          <MoneyInput label="Ostajan tarjous" value={props.offer} onChange={props.setOffer} large />
          {offerCents !== null && <Diff label="Arvio" reference={estimate} offer={offerCents} />}
          <button
            type="button"
            className="btn btn-secondary btn-block"
            onClick={() => {
              setOfferAmount(offerCents !== null ? centsToInput(offerCents) : '');
              setMode('offer');
            }}
          >
            Tallenna tarjous muistiin
          </button>
          {sameOffers.length > 0 && (
            <p className="muted small">
              Samoille korteille tallennettu: {sameOffers.map((o) => `${[o.label, o.buyer].filter(Boolean).join(' ') || 'tarjous'} ${formatEuro(o.amountCents)}`).join(', ')}
            </p>
          )}

          {match && (
            <div className="match-box">
              <div>
                Vastaa kokoelmaa <strong>{match.name}</strong>
              </div>
              {match.bundlePriceCents !== null && (
                <>
                  <div className="match-bundle">Pakettihinta {formatEuro(match.bundlePriceCents)}</div>
                  {offerCents !== null && <Diff label="Pakettihinta" reference={match.bundlePriceCents} offer={offerCents} />}
                </>
              )}
            </div>
          )}

          <div className="floor-box">
            {!showFloors ? (
              <button type="button" className="btn btn-secondary btn-block" onClick={() => setShowFloors(true)}>
                Näytä alarajat
              </button>
            ) : (
              <>
                {floors.complete ? (
                  <>
                    <div className="summary summary-floor">
                      <span className="summary-label">Alarajat yhteensä</span>
                      <span className="summary-value">{formatEuro(floors.totalCents)}</span>
                    </div>
                    {offerCents !== null && <Diff label="Alaraja" reference={floors.totalCents} offer={offerCents} />}
                  </>
                ) : (
                  <p className="warn-box">
                    Alaraja puuttuu {floors.missingLines}/{lines.length} kortilta, joten koko valinnan alarajaa ei voi laskea.
                    {floors.coveredLines > 0 && (
                      <>
                        {' '}
                        Tiedossa olevat alarajat ({floors.coveredLines === 1 ? '1 kortti' : `${floors.coveredLines} korttia`}): {formatEuro(floors.totalCents)}.
                      </>
                    )}
                  </p>
                )}
                <button type="button" className="btn btn-secondary btn-block" onClick={() => setShowFloors(false)}>
                  Piilota alarajat
                </button>
              </>
            )}
          </div>

          <ul className="sel-list">
            {lines.map((l) => (
              <li key={l.card.id} className="sel-row">
                <div className="sel-text">
                  <CardName card={l.card} />
                  <span className="card-sub">
                    {[l.card.set, l.card.number && `#${l.card.number}`, l.card.condition].filter(Boolean).join(' · ')}
                  </span>
                  <span className="card-sub">
                    {formatEuro(l.card.priceCents)}
                    {l.quantity > 1 && ` × ${l.quantity} = ${formatEuro(l.card.priceCents * l.quantity)}`}
                    {showFloors && ` · alaraja ${l.card.floorCents === null ? 'puuttuu' : formatEuro(l.card.floorCents)}`}
                  </span>
                  {l.quantity > l.card.quantity && <span className="field-error">Varastossa vain {l.card.quantity}</span>}
                </div>
                {l.card.quantity > 1 || l.quantity > 1 ? (
                  <Stepper label={`Määrä: ${l.card.name}`} value={l.quantity} min={0} max={l.card.quantity} onChange={(v) => setSelectedQuantity(l.card.id, v)} />
                ) : (
                  <button type="button" className="btn-icon" aria-label={`Poista valinnasta: ${l.card.name}`} onClick={() => setSelectedQuantity(l.card.id, 0)}>
                    ✕
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </Sheet>
  );
}

export function SelectionBar(props: { lines: SelectionLine[]; onOpen: () => void }) {
  const pieces = countPieces(props.lines);
  const total = totalEstimate(props.lines);
  return (
    <button type="button" className={`sel-bar${pieces ? '' : ' sel-bar-none'}`} onClick={props.onOpen} aria-label="Avaa valinta ja tarjousvertailu">
      <span className="sel-bar-count">{pieces ? `${pieces} valittu` : 'Ei valintaa'}</span>
      <span className="sel-bar-total">{formatEuro(total)}</span>
      <span className="sel-bar-open" aria-hidden>
        ⌃
      </span>
    </button>
  );
}

