import { useMemo, useState } from 'react';
import { CardForm } from '../components/CardForm';
import { CardRow } from '../components/CardRow';
import { ConfirmButton, Sheet, UNDO_MS, useToast } from '../components/ui';
import { searchCards } from '../lib/calc';
import { clearSelection, selectMany, setSelection, toggleSelected } from '../lib/ops';
import { CONDITIONS, type Card, type Collection, type Selection } from '../lib/types';
import { activeFilterCount, DEFAULT_FILTERS, loadFilters, saveFilters, SORT_LABELS, type Filters, type SortKey } from '../prefs';

const collator = new Intl.Collator('fi', { numeric: true, sensitivity: 'base' });

const byTag = (a: Card, b: Card) => collator.compare(a.tag ?? '', b.tag ?? '');

function sortCards(cards: Card[], key: SortKey): Card[] {
  const arr = [...cards];
  switch (key) {
    case 'name':
      return arr.sort((a, b) => collator.compare(a.name, b.name) || collator.compare(a.set, b.set) || collator.compare(a.number, b.number) || byTag(a, b));
    case 'setnum':
      return arr.sort((a, b) => collator.compare(a.set, b.set) || collator.compare(a.number, b.number) || collator.compare(a.name, b.name) || byTag(a, b));
    case 'priceDesc':
      return arr.sort((a, b) => b.priceCents - a.priceCents || collator.compare(a.name, b.name));
    case 'priceAsc':
      return arr.sort((a, b) => a.priceCents - b.priceCents || collator.compare(a.name, b.name));
    case 'newest':
      return arr.sort((a, b) => b.createdAt - a.createdAt);
  }
}

export function CardsView(props: { cards: Card[]; collections: Collection[]; selection: Selection; onImport: () => void }) {
  const [query, setQuery] = useState('');
  const [filters, setFiltersState] = useState<Filters>(loadFilters);
  const [showFilters, setShowFilters] = useState(false);
  const [editing, setEditing] = useState<Card | 'new' | null>(null);
  const toast = useToast();

  const setFilters = (f: Filters) => {
    setFiltersState(f);
    saveFilters(f);
  };

  // Poistettu kokoelma ei enää suodata.
  const collection = props.collections.find((c) => c.id === filters.collection);
  const effFilters = collection ? filters : { ...filters, collection: '' };

  const visible = useMemo(() => {
    const f = filters;
    const inCollection = collection ? new Set(collection.items.map((i) => i.cardId)) : null;
    const list = searchCards(props.cards, query).filter(
      (c) =>
        (!inCollection || inCollection.has(c.id)) &&
        (!f.set || c.set === f.set) &&
        (f.conditions.length === 0 || f.conditions.includes(c.condition)) &&
        (f.showSoldOut || c.quantity > 0),
    );
    return sortCards(list, f.sort);
  }, [props.cards, query, filters, collection]);

  const selectableVisible = visible.filter((c) => c.quantity > 0 && props.selection[c.id] === undefined);
  const nFilters = activeFilterCount(effFilters);
  const nSelected = Object.keys(props.selection).length;

  async function clearAll() {
    const prev = await clearSelection();
    toast('Valinnat tyhjennetty', { action: { label: 'Kumoa', run: () => setSelection(prev) }, duration: UNDO_MS });
  }

  const form = editing && <CardForm key="card-form" card={editing === 'new' ? undefined : editing} allCards={props.cards} onClose={() => setEditing(null)} />;

  if (props.cards.length === 0) {
    return (
      <>
        <div className="empty">
          <div className="empty-icon" aria-hidden>
            🗂️
          </div>
          <h2>Ei vielä kortteja</h2>
          <p>Lisää ensimmäinen myytävä kortti. Voit myös tuoda kortit CSV-tiedostosta tai liittämällä tekstin.</p>
          <button type="button" className="btn btn-primary btn-block" onClick={() => setEditing('new')}>
            + Lisää ensimmäinen kortti
          </button>
          <button type="button" className="btn btn-secondary btn-block" onClick={props.onImport}>
            Tuo kortteja
          </button>
        </div>
        {form}
      </>
    );
  }

  return (
    <>
      <div className="toolbar">
        <div className="search">
          <input type="search" placeholder="Hae: nimi, numero, tunniste" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Haku" enterKeyHint="search" />
          {query && (
            <button type="button" className="search-clear" onClick={() => setQuery('')} aria-label="Tyhjennä haku">
              ✕
            </button>
          )}
        </div>
        <button type="button" className={`btn-icon btn-filter${nFilters ? ' on' : ''}`} onClick={() => setShowFilters(true)} aria-label="Suodatus ja järjestys">
          ⇅{nFilters > 0 && <span className="badge">{nFilters}</span>}
        </button>
      </div>
      {collection && (
        <div className="filter-note">
          <span>
            Kokoelma: <strong>{collection.name}</strong>
          </span>
          <button type="button" className="btn-link" onClick={() => setFilters({ ...filters, collection: '' })}>
            Näytä kaikki
          </button>
        </div>
      )}
      <div className="list-meta">
        <span>
          {visible.length === props.cards.length ? (visible.length === 1 ? '1 kortti' : `${visible.length} korttia`) : `${visible.length} / ${props.cards.length} korttia`}
        </span>
      </div>
      <div className="list-actions">
        <button type="button" className="btn btn-secondary" disabled={selectableVisible.length === 0} onClick={() => selectMany(visible.map((c) => c.id))}>
          Valitse kaikki{selectableVisible.length > 0 ? ` (${selectableVisible.length})` : ''}
        </button>
        {nSelected > 0 && <ConfirmButton className="btn btn-danger-outline" label={`Tyhjennä (${nSelected})`} confirmLabel="Vahvista tyhjennys" onConfirm={clearAll} />}
      </div>

      {visible.length === 0 ? (
        <div className="empty small">
          <p>Ei hakua vastaavia kortteja.</p>
          {(query || nFilters > 0) && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setQuery('');
                setFilters({ ...DEFAULT_FILTERS, sort: filters.sort });
              }}
            >
              Tyhjennä haku ja suodattimet
            </button>
          )}
        </div>
      ) : (
        <ul className="card-list">
          {visible.map((c) => (
            <CardRow
              key={c.id}
              card={c}
              selected={props.selection[c.id] !== undefined}
              qty={props.selection[c.id]}
              onToggle={() => {
                if (c.quantity <= 0 && props.selection[c.id] === undefined) toast('Kortti on loppu varastosta.');
                else toggleSelected(c.id);
              }}
              onEdit={() => setEditing(c)}
            />
          ))}
        </ul>
      )}
      {nSelected === 0 && (
        <button type="button" className="fab" onClick={() => setEditing('new')} aria-label="Lisää kortti">
          +
        </button>
      )}
      {form}
      {showFilters && <FilterSheet cards={props.cards} collections={props.collections} filters={effFilters} onChange={setFilters} onClose={() => setShowFilters(false)} />}
    </>
  );
}

/** Valinta napeilla. Korvaa alasvetovalikon, joka iPhonen kotinäyttösovelluksessa aukesi vasta toisella napautuksella. */
function ChipPick<T extends string>(props: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="field">
      <span className="label">{props.label}</span>
      <div className="chip-pick" role="radiogroup" aria-label={props.label}>
        {props.options.map(([v, l]) => (
          <button type="button" key={v} role="radio" aria-checked={props.value === v} className={props.value === v ? 'on' : ''} onClick={() => props.onChange(v)}>
            {l}
          </button>
        ))}
      </div>
    </div>
  );
}

function FilterSheet(props: { cards: Card[]; collections: Collection[]; filters: Filters; onChange: (f: Filters) => void; onClose: () => void }) {
  const f = props.filters;
  const sets = [...new Set(props.cards.map((c) => c.set).filter(Boolean))].sort(collator.compare);
  const cols = [...props.collections].sort((a, b) => collator.compare(a.name, b.name));
  const up = (p: Partial<Filters>) => props.onChange({ ...f, ...p });
  return (
    <Sheet
      title="Suodatus ja järjestys"
      onClose={props.onClose}
      tall
      footer={
        <div className="btn-row">
          <button type="button" className="btn btn-secondary" onClick={() => props.onChange({ ...DEFAULT_FILTERS, sort: f.sort })}>
            Tyhjennä suodattimet
          </button>
          <button type="button" className="btn btn-primary btn-grow" onClick={props.onClose}>
            Valmis
          </button>
        </div>
      }
    >
      <div className="form">
        <ChipPick label="Järjestys" value={f.sort} options={(Object.keys(SORT_LABELS) as SortKey[]).map((k) => [k, SORT_LABELS[k]])} onChange={(v) => up({ sort: v })} />
        {cols.length > 0 && (
          <ChipPick
            label="Kokoelma"
            value={f.collection}
            options={[['', 'Kaikki kortit'], ...cols.map((c): [string, string] => [c.id, `${c.name} (${c.items.length})`])]}
            onChange={(v) => up({ collection: v })}
          />
        )}
        {sets.length > 1 && <ChipPick label="Setti" value={f.set} options={[['', 'Kaikki setit'], ...sets.map((x): [string, string] => [x, x])]} onChange={(v) => up({ set: v })} />}
        <div className="field">
          <span className="label">Kunto</span>
          <div className="segmented">
            {CONDITIONS.map((c) => {
              const on = f.conditions.includes(c);
              return (
                <button type="button" key={c} aria-pressed={on} className={on ? 'on' : ''} onClick={() => up({ conditions: on ? f.conditions.filter((x) => x !== c) : [...f.conditions, c] })}>
                  {c}
                </button>
              );
            })}
          </div>
        </div>
        <label className="switch-row">
          <input type="checkbox" checked={f.showSoldOut} onChange={(e) => up({ showSoldOut: e.target.checked })} />
          <span>Näytä loppuneet kortit</span>
        </label>
      </div>
    </Sheet>
  );
}
