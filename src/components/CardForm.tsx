import { Fragment, useMemo, useRef, useState } from 'react';
import { addCard, deleteCard, updateCard } from '../lib/ops';
import { cardKey, nextTag } from '../lib/calc';
import { formatIsoDate, hasMarket, marketRange, pcPrices, priceVsMedian, safeUrl } from '../lib/market';
import { formatEuro } from '../lib/money';
import { centsToInput, parseEuro } from '../lib/money';
import { CONDITIONS, type Card, type CardInput, type Condition } from '../lib/types';
import { ConfirmButton, MoneyInput, Sheet, useToast } from './ui';


interface Draft {
  tag: string;
  name: string;
  set: string;
  number: string;
  language: string;
  condition: Condition;
  price: string;
  floor: string;
  quantity: number;
  note: string;
}

function toDraft(c?: Card, keep?: Pick<Draft, 'set' | 'language' | 'condition' | 'tag'>): Draft {
  return {
    tag: c?.tag ?? keep?.tag ?? '',
    name: c?.name ?? '',
    set: c?.set ?? keep?.set ?? '',
    number: c?.number ?? '',
    // Kieli on aina EN; muokatessa säilytetään kortin oma arvo.
    language: c?.language ?? 'EN',
    condition: c?.condition ?? keep?.condition ?? 'NM',
    price: c ? centsToInput(c.priceCents) : '',
    floor: c ? centsToInput(c.floorCents) : '',
    quantity: c?.quantity ?? 1,
    note: c?.note ?? '',
  };
}

export function CardForm(props: { card?: Card; allCards: Card[]; onClose: () => void }) {
  const editing = !!props.card;
  const [d, setD] = useState<Draft>(() => toDraft(props.card));
  const [tried, setTried] = useState(false);
  const [added, setAdded] = useState(0);
  const nameRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  const sets = useMemo(() => [...new Set(props.allCards.map((c) => c.set).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fi')), [props.allCards]);

  const priceCents = parseEuro(d.price);
  const floorCents = d.floor.trim() === '' ? null : parseEuro(d.floor);
  const errors = {
    name: d.name.trim() === '' ? 'Nimi puuttuu' : '',
    price: priceCents === null ? (d.price.trim() === '' ? 'Hinta-arvio puuttuu' : 'Virheellinen summa') : '',
    floor: d.floor.trim() !== '' && floorCents === null ? 'Virheellinen summa' : '',
  };
  // Saman kortin (nimi, setti, numero, kieli, kunto) muut kappaleet ja niiden tunnisteet.
  const siblings = props.allCards.filter((c) => c.id !== props.card?.id && d.name.trim() !== '' && cardKey({ ...c, tag: '' }) === cardKey({ ...d, tag: '' }));
  const siblingTags = [...new Set(siblings.map((c) => c.tag).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fi', { numeric: true }));
  const tagTaken = d.tag.trim() !== '' && siblings.some((c) => (c.tag ?? '').trim().toLocaleLowerCase('fi') === d.tag.trim().toLocaleLowerCase('fi'));
  const valid = !errors.name && !errors.price && !errors.floor;
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((p) => ({ ...p, [k]: v }));

  async function save(next: boolean) {
    setTried(true);
    if (!valid) return;
    const input: CardInput = {
      tag: d.tag,
      name: d.name,
      set: d.set,
      number: d.number,
      language: d.language,
      condition: d.condition,
      priceCents: priceCents!,
      floorCents,
      quantity: d.quantity,
      note: d.note,
    };
    if (editing) {
      await updateCard(props.card!.id, input);
      toast(`Tallennettu: ${input.name.trim()}`);
      props.onClose();
    } else {
      await addCard(input);
      if (next) {
        toast(`Lisätty: ${input.name.trim()}`);
        setAdded((n) => n + 1);
        // Tunniste jatkuu sarjassa (a → b, 1 → 2), jotta seuraavan kappaleen voi tallentaa heti.
        setD(toDraft(undefined, { set: d.set, language: d.language, condition: d.condition, tag: nextTag(d.tag) }));
        setTried(false);
        nameRef.current?.focus();
      } else {
        toast(`Lisätty: ${input.name.trim()}`);
        props.onClose();
      }
    }
  }

  return (
    <Sheet
      title={editing ? 'Muokkaa korttia' : added ? `Lisää kortti (${added} lisätty)` : 'Lisää kortti'}
      onClose={props.onClose}
      tall
      footer={
        <div className="btn-row">
          {editing ? (
            <button type="button" className="btn btn-primary btn-block" onClick={() => save(false)}>
              Tallenna
            </button>
          ) : (
            <>
              <button type="button" className="btn btn-secondary" onClick={() => save(false)}>
                Tallenna
              </button>
              <button type="button" className="btn btn-primary btn-grow" onClick={() => save(true)}>
                Tallenna ja lisää seuraava
              </button>
            </>
          )}
        </div>
      }
    >
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          save(!editing);
        }}
      >
        <div className="field">
          <label htmlFor="f-name">Nimi</label>
          <input id="f-name" ref={nameRef} value={d.name} onChange={(e) => set('name', e.target.value)} autoFocus={!editing} autoComplete="off" enterKeyHint="next" aria-invalid={tried && !!errors.name} />
          {tried && errors.name && <p className="field-error">{errors.name}</p>}
        </div>
        {editing ? (
          <p className="card-set-line">
            <span className="label">Setti</span> {d.set || '–'}
          </p>
        ) : (
          <div className="field">
            <label htmlFor="f-set">Setti</label>
            <input id="f-set" list="dl-sets" value={d.set} onChange={(e) => set('set', e.target.value)} autoComplete="off" />
            <datalist id="dl-sets">
              {sets.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </div>
        )}
        <div className="field-row">
          <div className="field grow">
            <label htmlFor="f-num">Numero</label>
            <input id="f-num" value={d.number} onChange={(e) => set('number', e.target.value)} autoComplete="off" />
          </div>
          <div className="field w-tag">
            <label htmlFor="f-tag">Oma tunniste</label>
            <input id="f-tag" value={d.tag} onChange={(e) => set('tag', e.target.value)} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={12} placeholder="esim. a" />
          </div>
        </div>
        {tagTaken ? (
          <p className="field-hint warn">Tunniste "{d.tag.trim()}" on jo toisella samanlaisella kortilla.</p>
        ) : (
          siblings.length > 0 && (
            <p className="field-hint">
              Samanlaisia kortteja on jo {siblings.length} kpl{siblingTags.length > 0 ? `, tunnisteet: ${siblingTags.join(', ')}` : ', ei tunnisteita'}.
            </p>
          )
        )}
        <div className="field">
          <span className="label">Kunto</span>
          <div className="segmented" role="radiogroup" aria-label="Kunto">
            {CONDITIONS.map((c) => (
              <button type="button" key={c} role="radio" aria-checked={d.condition === c} className={d.condition === c ? 'on' : ''} onClick={() => set('condition', c)}>
                {c}
              </button>
            ))}
          </div>
        </div>
        <div className="field-row">
          <div className="grow">
            <MoneyInput id="f-price" label="Hinta-arvio" value={d.price} onChange={(v) => set('price', v)} />
            {tried && errors.price && d.price.trim() === '' && <p className="field-error">{errors.price}</p>}
          </div>
          <div className="grow">
            <MoneyInput id="f-floor" label="Alaraja (valinnainen)" value={d.floor} onChange={(v) => set('floor', v)} placeholder="–" />
          </div>
        </div>
        {floorCents !== null && priceCents !== null && floorCents > priceCents && <p className="field-hint warn">Alaraja on suurempi kuin hinta-arvio.</p>}
        {props.card && <MarketBox card={props.card} condition={d.condition} priceCents={priceCents} onUsePrice={(v) => set('price', centsToInput(v))} />}
        <div className="field">
          <label htmlFor="f-note">Muistiinpano</label>
          <textarea id="f-note" rows={6} value={d.note} onChange={(e) => set('note', e.target.value)} />
        </div>
        <button type="submit" hidden />
        {editing && (
          <div className="danger-zone">
            <p className="card-id" title="Kortin pysyvä id. Ei muutu koskaan.">
              ID {props.card!.id}
            </p>
            <ConfirmButton
              label="Poista kortti"
              confirmLabel="Vahvista poisto"
              onConfirm={async () => {
                await deleteCard(props.card!.id);
                toast(`Poistettu: ${props.card!.name}`);
                props.onClose();
              }}
            />
          </div>
        )}
      </form>
    </Sheet>
  );
}

/** Markkinahinta ja linkit hintapalveluihin (tuotu CSV:llä). */
/**
 * Kortin hintatiedot: Cardmarketin tarjoukset (haarukka, mediaani, keskiarvo) ja PriceChartingin
 * hinnat (raw, PSA 5/9/10). Ne säilyvät kortilla, vaikka hinta-arviota muokataan itse.
 */
function MarketBox(props: { card: Card; condition: Condition; priceCents: number | null; onUsePrice: (cents: number) => void }) {
  const c = props.card;
  const cm = safeUrl(c.cardmarketUrl);
  const pc = safeUrl(c.pricechartingUrl);
  const pcRows = pcPrices(c);
  if (!hasMarket(c) && pcRows.length === 0 && !cm && !pc) return null;
  const vs = props.priceCents !== null ? priceVsMedian(props.priceCents, c.marketMedianCents) : null;
  const otherCondition = c.marketCondition && c.marketCondition !== props.condition;
  const useButtons = (
    [
      ['mediaania', c.marketMedianCents],
      ['keskiarvoa', c.marketMeanCents],
    ] as const
  ).filter(([, v]) => v != null && v !== props.priceCents);
  return (
    <section className="market-box" aria-label="Hintatiedot">
      <span className="label">Hintatiedot</span>
      {hasMarket(c) && (
        <div className="market-part">
          <div className="market-head">
            <span className="market-src">Cardmarket</span>
            <span className="muted small">
              {[c.marketCondition, c.marketCount != null && `${c.marketCount} tarjousta`, formatIsoDate(c.marketDate)].filter(Boolean).join(' · ')}
            </span>
          </div>
          <dl className="price-table">
            <dt>Vaihteluväli</dt>
            <dd>{marketRange(c)}</dd>
            {c.marketMedianCents != null && (
              <>
                <dt>Mediaani</dt>
                <dd>{formatEuro(c.marketMedianCents)}</dd>
              </>
            )}
            {c.marketMeanCents != null && (
              <>
                <dt>Keskiarvo</dt>
                <dd>{formatEuro(c.marketMeanCents)}</dd>
              </>
            )}
          </dl>
          {vs && <p className="muted small">Hinta-arviosi on {vs.text}.</p>}
          {otherCondition && <p className="field-hint warn">Markkinahinta on haettu kunnolle {c.marketCondition}, kortin kunto on nyt {props.condition}.</p>}
          {useButtons.length > 0 && (
            <div className="btn-row">
              {useButtons.map(([word, v]) => (
                <button key={word} type="button" className="btn btn-secondary btn-grow small-btn" onClick={() => props.onUsePrice(v!)}>
                  Käytä {word} ({formatEuro(v!)})
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {pcRows.length > 0 && (
        <div className="market-part">
          <div className="market-head">
            <span className="market-src">PriceCharting</span>
            <span className="muted small">{formatIsoDate(c.marketDate)}</span>
          </div>
          <dl className="price-table">
            {pcRows.map(([label, v]) => (
              <Fragment key={label}>
                <dt>{label}</dt>
                <dd>{formatEuro(v)}</dd>
              </Fragment>
            ))}
          </dl>
        </div>
      )}
      {(cm || pc) && (
        <div className="btn-row">
          {cm && (
            <a className="btn btn-secondary btn-grow market-link" href={cm} target="_blank" rel="noopener noreferrer">
              Cardmarket ↗
            </a>
          )}
          {pc && (
            <a className="btn btn-secondary btn-grow market-link" href={pc} target="_blank" rel="noopener noreferrer">
              PriceCharting ↗
            </a>
          )}
        </div>
      )}
    </section>
  );
}
