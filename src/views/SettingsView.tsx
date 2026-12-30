import { useEffect, useRef, useState } from 'react';
import { useToast } from '../components/ui';
import { exportAll, parseBackup, type Backup } from '../lib/backup';
import { cardsToCsv } from '../lib/csv';
import { db, requestPersistence } from '../lib/db';
import { dateStamp, readTextFile, saveFile } from '../lib/files';
import { setMeta } from '../lib/ops';
import { useMetaValue } from '../hooks';
import { applyTheme, loadTheme, type Theme } from '../prefs';
import { BackupImportSheet, CsvImportSheet } from './ImportSheets';
import type { Card, Collection } from '../lib/types';

const DAY = 24 * 60 * 60 * 1000;

function backupAge(ts: number | null | undefined): string {
  if (!ts) return 'Varmuuskopiota ei ole vielä tehty.';
  const days = Math.floor((Date.now() - ts) / DAY);
  const when = new Date(ts).toLocaleString('fi-FI', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  if (days === 0) return `Viimeisin varmuuskopio tänään (${when}).`;
  if (days === 1) return `Viimeisin varmuuskopio eilen (${when}).`;
  return `Viimeisin varmuuskopio ${days} päivää sitten (${when}).`;
}

export function SettingsView(props: { cards: Card[]; collections: Collection[] }) {
  const [theme, setTheme] = useState<Theme>(loadTheme);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [csvText, setCsvText] = useState<string | null>(null);
  const [paste, setPaste] = useState(false);
  const [backup, setBackup] = useState<Backup | null>(null);
  const lastBackup = useMetaValue<number>('lastBackupAt');
  const jsonInput = useRef<HTMLInputElement>(null);
  const csvInput = useRef<HTMLInputElement>(null);
  const toast = useToast();

  useEffect(() => {
    navigator.storage?.persisted?.().then(setPersisted);
  }, []);

  const old = !lastBackup || Date.now() - lastBackup > 7 * DAY;

  return (
    <>
      <h1 className="view-title">Asetukset</h1>

      <section className="panel">
        <h2>Varmuuskopio</h2>
        <p className={old && props.cards.length > 0 ? 'warn-box' : 'muted'}>{backupAge(lastBackup)}</p>
        <p className="muted small">Data on vain tällä laitteella. Vie varmuuskopio säännöllisesti ja tallenna se esim. iCloud Driveen.</p>
        <button
          type="button"
          className="btn btn-primary btn-block"
          onClick={async () => {
            const data = await exportAll();
            if (await saveFile(`messumyynti-varmuuskopio-${dateStamp()}.json`, JSON.stringify(data, null, 1), 'application/json')) {
              await setMeta('lastBackupAt', Date.now());
              toast('Varmuuskopio tehty');
            }
          }}
        >
          Vie kaikki data (JSON)
        </button>
        <button type="button" className="btn btn-secondary btn-block" onClick={() => jsonInput.current?.click()}>
          Palauta varmuuskopio (JSON)
        </button>
        <input
          ref={jsonInput}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            const r = parseBackup(await readTextFile(f));
            if (r.ok) setBackup(r.backup);
            else toast(r.errors.join(' · '), { tone: 'error', duration: 8000 });
          }}
        />
      </section>

      <section className="panel">
        <h2>Kortit taulukkona (CSV)</h2>
        <p className="muted small">Excel-yhteensopiva: puolipiste-erotin. Rivi, jolla on kortin id, päivittää kortin; rivi ilman id:tä lisätään uutena.</p>
        <button
          type="button"
          className="btn btn-secondary btn-block"
          disabled={props.cards.length === 0}
          onClick={async () => {
            const cards = await db.cards.orderBy('name').toArray();
            await saveFile(`messumyynti-kortit-${dateStamp()}.csv`, cardsToCsv(cards), 'text/csv;charset=utf-8');
          }}
        >
          Vie kortit (CSV)
        </button>
        <button type="button" className="btn btn-secondary btn-block" onClick={() => csvInput.current?.click()}>
          Tuo CSV-tiedosto
        </button>
        <button type="button" className="btn btn-secondary btn-block" onClick={() => setPaste(true)}>
          Liitä CSV-teksti
        </button>
        <input
          ref={csvInput}
          type="file"
          accept=".csv,.txt,text/csv,text/plain"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) setCsvText(await readTextFile(f));
          }}
        />
      </section>

      <section className="panel">
        <h2>Ulkoasu</h2>
        <div className="segmented" role="radiogroup" aria-label="Teema">
          {(
            [
              ['system', 'Järjestelmä'],
              ['light', 'Vaalea'],
              ['dark', 'Tumma'],
            ] as const
          ).map(([v, l]) => (
            <button
              type="button"
              key={v}
              role="radio"
              aria-checked={theme === v}
              className={theme === v ? 'on' : ''}
              onClick={() => {
                setTheme(v);
                applyTheme(v);
              }}
            >
              {l}
            </button>
          ))}
        </div>
      </section>

      <section className="panel">
        <h2>Tallennus</h2>
        <p className="muted">
          Pysyvä tallennus:{' '}
          {persisted === null ? 'ei tiedossa' : persisted ? 'käytössä – selain ei poista dataa tilan loppuessa.' : 'ei myönnetty.'}
        </p>
        {persisted === false && (
          <button type="button" className="btn btn-secondary btn-block" onClick={async () => setPersisted(await requestPersistence())}>
            Pyydä pysyvää tallennusta
          </button>
        )}
        <p className="muted small">iPhonessa kotinäytöltä avattu sovellus ja Safari ovat eri tallennustiloja. Käytä aina kotinäytön sovellusta.</p>
        <p className="muted small">Messumyynti {__APP_VERSION__}</p>
        <p className="muted small">Päivitetty {buildTimeText()}</p>
      </section>

      {(csvText !== null || paste) && (
        <CsvImportSheet
          cards={props.cards}
          collections={props.collections}
          initialText={csvText ?? undefined}
          onClose={() => {
            setCsvText(null);
            setPaste(false);
          }}
        />
      )}
      {backup && <BackupImportSheet backup={backup} onClose={() => setBackup(null)} />}
    </>
  );
}

/** Koontihetki paikallisessa ajassa, esim. "30.12.2026 klo 14.32". */
function buildTimeText(): string {
  const d = new Date(__BUILD_TIME__);
  if (Number.isNaN(d.getTime())) return '–';
  const date = d.toLocaleDateString('fi-FI', { day: 'numeric', month: 'numeric', year: 'numeric' });
  const time = d.toLocaleTimeString('fi-FI', { hour: '2-digit', minute: '2-digit' });
  return `${date} klo ${time}`;
}
