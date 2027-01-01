import { useEffect, useMemo, useState } from 'react';
import { CardName, Sheet, useToast } from '../components/ui';
import { countsOf, currentCounts, exportAll, importAll, type Backup, type Counts } from '../lib/backup';
import { applyCsvImport, FIELD_LABELS, LINK_FIELDS, MARKET_FIELDS, PC_FIELDS, planCollections, planCsvImport, priceChange, sortByPriceChange, type DuplicateAction, type FieldChange, type ImportPlan, type PlanRow } from '../lib/csv';
import { dateStamp, saveFile } from '../lib/files';
import { formatEuro, formatEuroSigned } from '../lib/money';
import { formatPercent } from '../lib/calc';
import { marketSummary, pcPrices, priceVsMedian } from '../lib/market';
import { setMeta } from '../lib/ops';
import type { Card, Collection } from '../lib/types';

function fmtValue(field: FieldChange['field'], v: unknown): string {
  if (field === 'priceCents' || field === 'floorCents') return v === null ? '–' : formatEuro(v as number);
  if (v === '' || v === null || v === undefined) return '–';
  return String(v);
}

function describe(f: PlanRow['fields']): string {
  if (!f) return '';
  return [f.tag && `tunniste ${f.tag}`, f.set, f.number && `#${f.number}`, f.language, f.condition, f.priceCents !== undefined && formatEuro(f.priceCents), f.quantity !== undefined && `${f.quantity} kpl`]
    .filter(Boolean)
    .join(' · ');
}

const GROUPED = new Set<string>([...MARKET_FIELDS, ...LINK_FIELDS, ...PC_FIELDS]);

/** Markkinahinnan ja linkkien muutos yhtenä rivinä. */
function MarketChange(props: { row: PlanRow }) {
  const r = props.row;
  const changed = new Set(r.changes?.map((c) => c.field));
  const marketChanged = MARKET_FIELDS.some((f) => changed.has(f));
  const linksChanged = LINK_FIELDS.some((f) => changed.has(f));
  const pcChanged = PC_FIELDS.some((f) => changed.has(f));
  if (!r.existing || (!marketChanged && !linksChanged && !pcChanged)) return null;
  const merged = { ...r.existing, ...r.fields };
  const summary = marketSummary(merged);
  const vs = priceVsMedian(merged.priceCents, merged.marketMedianCents);
  const links = [merged.cardmarketUrl && 'Cardmarket', merged.pricechartingUrl && 'PriceCharting'].filter(Boolean);
  return (
    <>
      {marketChanged && (
        <span className="card-sub">
          Markkinahinta: <strong>{summary || 'poistetaan'}</strong>
        </span>
      )}
      {marketChanged && vs && <span className="card-sub">Hinta-arviosi {formatEuro(merged.priceCents)} on {vs.text}</span>}
      {pcChanged && (
        <span className="card-sub">
          PriceCharting:{' '}
          <strong>
            {pcPrices(merged)
              .map(([l, v]) => `${l} ${formatEuro(v)}`)
              .join(' · ') || 'poistetaan'}
          </strong>
        </span>
      )}
      {linksChanged && <span className="card-sub">Linkit: {links.length ? links.join(', ') : 'poistetaan'}</span>}
    </>
  );
}

// ---------- CSV-tuonti (tiedosto tai liitetty teksti) ----------

export function CsvImportSheet(props: { cards: Card[]; collections: Collection[]; initialText?: string; onClose: () => void }) {
  const collectionNames = new Set(props.collections.map((c) => c.name.trim().toLocaleLowerCase('fi')));
  const [text, setText] = useState(props.initialText ?? '');
  const [plan, setPlan] = useState<ImportPlan | null>(() => (props.initialText ? planCsvImport(props.initialText, props.cards) : null));
  const [excluded, setExcluded] = useState<Set<number>>(new Set());
  const [dupActions, setDupActions] = useState<Map<number, DuplicateAction>>(new Map());
  const toast = useToast();

  /** Valitse tai poista kerralla kaikki osion rivit. */
  const setAll = (lines: number[], include: boolean) =>
    setExcluded((s) => {
      const n = new Set(s);
      for (const l of lines) {
        if (include) n.delete(l);
        else n.add(l);
      }
      return n;
    });

  const toggle = (line: number) =>
    setExcluded((s) => {
      const n = new Set(s);
      if (n.has(line)) n.delete(line);
      else n.add(line);
      return n;
    });

  const importable = useMemo(() => {
    if (!plan) return 0;
    return plan.rows.filter((r) => {
      if (excluded.has(r.line)) return false;
      if (r.collection && r.kind !== 'error') return true;
      if (r.kind === 'new' || r.kind === 'update') return true;
      if (r.kind === 'duplicate') return (dupActions.get(r.line) ?? 'skip') !== 'skip';
      return false;
    }).length;
  }, [plan, excluded, dupActions]);

  if (!plan) {
    return (
      <Sheet
        title="Liitä CSV-teksti"
        onClose={props.onClose}
        tall
        footer={
          <button type="button" className="btn btn-primary btn-block" disabled={!text.trim()} onClick={() => setPlan(planCsvImport(text, props.cards))}>
            Esikatsele
          </button>
        }
      >
        <p className="muted small">
          Ensimmäinen rivi on otsikko, esim. <code>nimi;setti;numero;kieli;kunto;hinta;alaraja;kpl;muistiinpano</code>. Rivit, joilla on olemassa olevan kortin id, päivittävät sen.
        </p>
        <textarea className="paste-area" value={text} onChange={(e) => setText(e.target.value)} placeholder="Liitä tähän" autoFocus spellCheck={false} />
      </Sheet>
    );
  }

  const byKind = (k: PlanRow['kind']) => plan.rows.filter((r) => r.kind === k);
  const c = plan.counts;

  return (
    <Sheet
      title="Tuonnin esikatselu"
      onClose={props.onClose}
      tall
      footer={
        <div className="btn-row">
          {props.initialText === undefined && (
            <button type="button" className="btn btn-secondary" onClick={() => setPlan(null)}>
              Takaisin
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary btn-grow"
            disabled={importable === 0 || plan.headerErrors.length > 0}
            onClick={async () => {
              const r = await applyCsvImport(plan, { excluded, duplicateActions: dupActions });
              const parts = [
                r.added && `${r.added} lisätty`,
                r.updated && `${r.updated} päivitetty`,
                r.increased && `${r.increased} määrää kasvatettu`,
                r.collectionsCreated && `${r.collectionsCreated} kokoelma luotu`,
                r.collectionsUpdated && `${r.collectionsUpdated} kokoelma täydennetty`,
              ].filter(Boolean);
              toast(`Tuonti valmis: ${parts.join(', ') || 'ei muutoksia'}`);
              props.onClose();
            }}
          >
            Tuo {importable} riviä
          </button>
        </div>
      }
    >
      {plan.headerErrors.length > 0 ? (
        <div className="warn-box">
          {plan.headerErrors.map((e) => (
            <p key={e}>{e}</p>
          ))}
        </div>
      ) : (
        <>
          <div className="chips">
            {c.new > 0 && <span className="chip chip-new">{c.new} {c.new === 1 ? 'uusi' : 'uutta'}</span>}
            {c.update > 0 && <span className="chip chip-update">{c.update} päivittyy</span>}
            {c.duplicate > 0 && <span className="chip chip-warn">{c.duplicate === 1 ? '1 mahdollinen tupla' : `${c.duplicate} mahdollista tuplaa`}</span>}
            {c.error > 0 && <span className="chip chip-error">{c.error === 1 ? '1 virheellinen' : `${c.error} virheellistä`}</span>}
            {c.unchanged > 0 && <span className="chip">{c.unchanged} ennallaan</span>}
          </div>
          {plan.unknownColumns.length > 0 && <p className="muted small">Ohitetut sarakkeet: {plan.unknownColumns.join(', ')}</p>}
          {planCollections(plan, excluded).map((k) => (
            <p key={k.name} className="match-box">
              Kokoelma <strong>{k.name}</strong>: {k.rows} korttia, {k.pieces} kpl. {collectionNames.has(k.name.toLocaleLowerCase('fi')) ? 'Täydennetään olemassa olevaa kokoelmaa.' : 'Luodaan uusi kokoelma.'}
            </p>
          ))}

          {c.error > 0 && (
            <section className="imp-section">
              <h3>Virheelliset rivit (ei tuoda)</h3>
              <ul className="imp-list">
                {byKind('error').map((r) => (
                  <li key={r.line} className="imp-row imp-error">
                    <span className="imp-line">Rivi {r.line}</span>
                    <span className="card-name">{r.fields?.name || r.existing?.name || '(nimetön)'}</span>
                    <span className="field-error">{r.errors.join(' · ')}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {c.duplicate > 0 && (
            <section className="imp-section">
              <h3>Mahdolliset tuplat</h3>
              <p className="muted small">Sama nimi, setti, numero, kieli, kunto ja tunniste on jo sovelluksessa.</p>
              <ul className="imp-list">
                {byKind('duplicate').map((r) => {
                  const a = dupActions.get(r.line) ?? 'skip';
                  const set = (v: DuplicateAction) => setDupActions((m) => new Map(m).set(r.line, v));
                  return (
                    <li key={r.line} className="imp-row">
                      <span className="imp-line">Rivi {r.line}</span>
                      <span className="card-name">{r.fields?.name}</span>
                      <span className="card-sub">{describe(r.fields)}</span>
                      <span className="card-sub">Sovelluksessa nyt {r.existing?.quantity} kpl</span>
                      <div className="segmented small">
                        {(
                          [
                            ['skip', 'Ohita'],
                            ['increase', `Lisää määrään (+${r.fields?.quantity})`],
                            ['add', 'Uutena'],
                          ] as const
                        ).map(([v, label]) => (
                          <button type="button" key={v} className={a === v ? 'on' : ''} aria-pressed={a === v} onClick={() => set(v)}>
                            {label}
                          </button>
                        ))}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {c.update > 0 && (
            <section className="imp-section">
              <SectionHead
                title="Päivittyvät kortit"
                rows={byKind('update')}
                excluded={excluded}
                onAll={setAll}
                hint={byKind('update').some((r) => priceChange(r)) ? 'Suurin hinnanmuutos ensin.' : undefined}
              />
              <ul className="imp-list">
                {sortByPriceChange(byKind('update')).map((r) => {
                  const pc = priceChange(r);
                  return (
                    <li key={r.line} className={`imp-row${excluded.has(r.line) ? ' off' : ''}`}>
                      <label className="imp-check">
                        <input type="checkbox" checked={!excluded.has(r.line)} onChange={() => toggle(r.line)} />
                        {r.existing && <CardName card={r.existing} />}
                      </label>
                      <span className="card-sub">{describe(r.existing && { ...r.existing, tag: '' })}</span>
                      {pc && (
                        <span className={`price-change ${pc.diffCents < 0 ? 'neg' : 'pos'}`}>
                          {formatEuro(pc.fromCents)} → <strong>{formatEuro(pc.toCents)}</strong> ({formatEuroSigned(pc.diffCents)}
                          {pc.percent !== null && `, ${formatPercent(pc.percent)}`})
                        </span>
                      )}
                      <MarketChange row={r} />
                      {r.changes!
                        .filter((ch) => ch.field !== 'priceCents' && !GROUPED.has(ch.field))
                        .map((ch) => (
                          <span key={ch.field} className="card-sub">
                            {FIELD_LABELS[ch.field]}: {fmtValue(ch.field, ch.from)} → <strong>{fmtValue(ch.field, ch.to)}</strong>
                          </span>
                        ))}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {c.new > 0 && (
            <section className="imp-section">
              <SectionHead title="Uudet kortit" rows={byKind('new')} excluded={excluded} onAll={setAll} />
              <ul className="imp-list">
                {byKind('new').map((r) => (
                  <li key={r.line} className={`imp-row${excluded.has(r.line) ? ' off' : ''}`}>
                    <label className="imp-check">
                      <input type="checkbox" checked={!excluded.has(r.line)} onChange={() => toggle(r.line)} />
                      <span className="card-name">{r.fields?.name}</span>
                    </label>
                    <span className="card-sub">{describe(r.fields)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </Sheet>
  );
}

function SectionHead(props: { title: string; rows: PlanRow[]; excluded: Set<number>; onAll: (lines: number[], include: boolean) => void; hint?: string }) {
  const lines = props.rows.map((r) => r.line);
  const chosen = lines.filter((l) => !props.excluded.has(l)).length;
  return (
    <div className="imp-head">
      <h3>
        {props.title} <span className="muted">({chosen}/{lines.length} valittu)</span>
      </h3>
      {props.hint && <p className="muted small">{props.hint}</p>}
      <div className="btn-row">
        <button type="button" className="btn btn-secondary btn-grow" disabled={chosen === lines.length} onClick={() => props.onAll(lines, true)}>
          Valitse kaikki
        </button>
        <button type="button" className="btn btn-secondary btn-grow" disabled={chosen === 0} onClick={() => props.onAll(lines, false)}>
          Ei mitään
        </button>
      </div>
    </div>
  );
}

// ---------- JSON-varmuuskopion palautus ----------

function CountsTable(props: { now: Counts; incoming: Counts }) {
  const rows: [string, keyof Counts][] = [
    ['Kortteja', 'cards'],
    ['Kappaleita', 'pieces'],
    ['Kokoelmia', 'collections'],
    ['Myyntejä', 'sales'],
    ['Tarjouksia', 'offers'],
  ];
  return (
    <table className="counts">
      <thead>
        <tr>
          <th />
          <th>Nyt</th>
          <th>Tiedostossa</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, k]) => (
          <tr key={k}>
            <th>{label}</th>
            <td>{props.now[k]}</td>
            <td className={props.now[k] !== props.incoming[k] ? 'changed' : ''}>{props.incoming[k]}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function BackupImportSheet(props: { backup: Backup; onClose: () => void }) {
  const [now, setNow] = useState<Counts | null>(null);
  const toast = useToast();
  useEffect(() => {
    currentCounts().then(setNow);
  }, []);
  const incoming = countsOf(props.backup);
  const date = new Date(props.backup.exportedAt);

  return (
    <Sheet
      title="Palauta varmuuskopio"
      onClose={props.onClose}
      footer={
        <div className="btn-col">
          <button
            type="button"
            className="btn btn-secondary btn-block"
            onClick={async () => {
              const data = await exportAll();
              if (await saveFile(`messumyynti-varmuuskopio-${dateStamp()}.json`, JSON.stringify(data, null, 1), 'application/json')) {
                await setMeta('lastBackupAt', Date.now());
              }
            }}
          >
            Vie ensin nykyinen data talteen
          </button>
          <button
            type="button"
            className="btn btn-danger btn-block"
            onClick={async () => {
              await importAll(props.backup);
              toast('Varmuuskopio palautettu');
              props.onClose();
            }}
          >
            Korvaa kaikki data
          </button>
        </div>
      }
    >
      <p>
        Varmuuskopio on tehty <strong>{isNaN(date.getTime()) ? 'tuntemattomana päivänä' : date.toLocaleString('fi-FI')}</strong>.
      </p>
      <p className="warn-box">Kaikki nykyiset kortit, kokoelmat, myynnit ja valinta korvautuvat tiedoston sisällöllä. Tätä ei voi kumota.</p>
      {now && <CountsTable now={now} incoming={incoming} />}
    </Sheet>
  );
}
