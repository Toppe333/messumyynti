import { useState } from 'react';
import { CardName, ConfirmButton, MoneyInput, Sheet, useToast } from '../components/ui';
import { collectionShortages, collectionValue } from '../lib/calc';
import { centsToInput, formatEuro, parseEuro } from '../lib/money';
import { addCollectionToSelection, deleteCollection, updateCollection } from '../lib/ops';
import type { Card, Collection } from '../lib/types';

const korttia = (n: number) => (n === 1 ? '1 kortti' : `${n} korttia`);

export function CollectionsView(props: { collections: Collection[]; cardsById: Map<string, Card> }) {
  const [open, setOpen] = useState<Collection | null>(null);
  const toast = useToast();
  const sorted = [...props.collections].sort((a, b) => a.name.localeCompare(b.name, 'fi'));

  async function addToSelection(c: Collection) {
    await addCollectionToSelection(c.id);
    const short = collectionShortages(c, props.cardsById);
    toast(short.length ? `Lisätty valintaan: ${c.name}. ${korttia(short.length)} ei riitä varastossa.` : `Lisätty valintaan: ${c.name}`);
  }

  if (sorted.length === 0) {
    return (
      <div className="empty">
        <div className="empty-icon" aria-hidden>
          📦
        </div>
        <h2>Ei kokoelmia</h2>
        <p>Valitse kortit listasta, avaa alapalkki ja valitse ”Tallenna kokoelmaksi”.</p>
      </div>
    );
  }

  return (
    <>
      <h1 className="view-title">Kokoelmat</h1>
      <ul className="col-list">
        {sorted.map((c) => {
          const value = collectionValue(c, props.cardsById);
          const short = collectionShortages(c, props.cardsById);
          const pieces = c.items.reduce((s, i) => s + i.quantity, 0);
          return (
            <li key={c.id} className="col-row">
              <button type="button" className="col-main" onClick={() => setOpen(c)}>
                <span className="card-name">{c.name}</span>
                <span className="card-sub">
                  {pieces} kpl · arvo {formatEuro(value)}
                  {c.bundlePriceCents !== null && ` · paketti ${formatEuro(c.bundlePriceCents)}`}
                </span>
                {short.length > 0 && <span className="tag-warn">⚠ {korttia(short.length)} ei riitä varastossa</span>}
              </button>
              <button type="button" className="btn btn-primary col-add" onClick={() => addToSelection(c)}>
                Valintaan
              </button>
            </li>
          );
        })}
      </ul>
      {open && (
        <CollectionSheet
          collection={props.collections.find((c) => c.id === open.id) ?? open}
          cardsById={props.cardsById}
          onAdd={addToSelection}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}

function CollectionSheet(props: { collection: Collection; cardsById: Map<string, Card>; onAdd: (c: Collection) => void; onClose: () => void }) {
  const c = props.collection;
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
                  </span>
                )}
                {s && <span className="tag-warn">{s.deleted ? 'Kortti on poistettu' : `Varastossa ${s.have}, kokoelmassa ${s.need}`}</span>}
              </div>
              <span className="qty-pill">× {it.quantity}</span>
            </li>
          );
        })}
      </ul>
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
