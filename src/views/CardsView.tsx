import { useMemo, useState } from 'react';
import { CardForm } from '../components/CardForm';
import { CardName, Sheet, useToast } from '../components/ui';
import { searchCards } from '../lib/calc';
import { formatEuro } from '../lib/money';
import { selectMany, toggleSelected } from '../lib/ops';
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
        (!f.language || c.language === f.language) &&
        (f.conditions.length === 0 || f.conditions.includes(c.condition)) &&
        (f.showSoldOut || c.quantity > 0),
    );
    return sortCards(list, f.sort);
  }, [props.cards, query, filters, collection]);

  const selectableVisible = visible.filter((c) => c.quantity > 0 && props.selection[c.id] === undefined);
  const nFilters = activeFilterCount(effFilters);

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
        <button type="button" className="btn-link" disabled={selectableVisible.length === 0} onClick={() => selectMany(visible.map((c) => c.id))}>
          Valitse kaikki näkyvät{selectableVisible.length > 0 ? ` (${selectableVisible.length})` : ''}
        </button>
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
          {visible.map((c) => {
            const sel = props.selection[c.id];
            const soldOut = c.quantity <= 0;
            return (
              <li key={c.id} className={`card-row${sel !== undefined ? ' selected' : ''}${soldOut ? ' sold-out' : ''}`}>
                <button
                  type="button"
                  className="card-main"
                  aria-pressed={sel !== undefined}
                  onClick={() => {
                    if (soldOut && sel === undefined) toast('Kortti on loppu varastosta.');
                    else toggleSelected(c.id);
                  }}
                >
                  <span className="check" aria-hidden>
                    {sel !== undefined ? '✓' : ''}
                  </span>
                  <span className="card-text">
                    <CardName card={c} />
                    <span className="card-sub">{[c.set, c.number && `#${c.number}`, c.language, c.condition].filter(Boolean).join(' · ')}</span>
                  </span>
                  <span className="card-right">
                    <span className="card-price">{formatEuro(c.priceCents)}</span>
                    <span className="card-qty">{soldOut ? 'Loppu' : sel !== undefined ? `${sel}/${c.quantity} valittu` : `${c.quantity} kpl`}</span>
                  </span>
                </button>
                <button type="button" className="card-edit" onClick={() => setEditing(c)} aria-label={`Muokkaa: ${c.name}${c.tag ? ` [${c.tag}]` : ''}`}>
                  ✎
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <button type="button" className="fab" onClick={() => setEditing('new')} aria-label="Lisää kortti">
        +
      </button>
      {form}
      {showFilters && <FilterSheet cards={props.cards} collections={props.collections} filters={effFilters} onChange={setFilters} onClose={() => setShowFilters(false)} />}
    </>
  );
}

function FilterSheet(props: { cards: Card[]; collections: Collection[]; filters: Filters; onChange: (f: Filters) => void; onClose: () => void }) {
  const f = props.filters;
  const sets = [...new Set(props.cards.map((c) => c.set).filter(Boolean))].sort(collator.compare);
  const langs = [...new Set(props.cards.map((c) => c.language).filter(Boolean))].sort(collator.compare);
  const up = (p: Partial<Filters>) => props.onChange({ ...f, ...p });
  return (
    <Sheet
      title="Suodatus ja järjestys"
      onClose={props.onClose}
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
        <div className="field">
          <label htmlFor="flt-sort">Järjestys</label>
          <select id="flt-sort" value={f.sort} onChange={(e) => up({ sort: e.target.value as SortKey })}>
            {(Object.keys(SORT_LABELS) as SortKey[]).map((k) => (
              <option key={k} value={k}>
                {SORT_LABELS[k]}
              </option>
            ))}
          </select>
        </div>
        {props.collections.length > 0 && (
          <div className="field">
            <label htmlFor="flt-col">Kokoelma</label>
            <select id="flt-col" value={f.collection} onChange={(e) => up({ collection: e.target.value })}>
              <option value="">Kaikki kortit</option>
              {[...props.collections]
                .sort((a, b) => collator.compare(a.name, b.name))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.items.length})
                  </option>
                ))}
            </select>
          </div>
        )}
        <div className="field">
          <label htmlFor="flt-set">Setti</label>
          <select id="flt-set" value={f.set} onChange={(e) => up({ set: e.target.value })}>
            <option value="">Kaikki setit</option>
            {sets.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="flt-lang">Kieli</label>
          <select id="flt-lang" value={f.language} onChange={(e) => up({ language: e.target.value })}>
            <option value="">Kaikki kielet</option>
            {langs.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>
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
