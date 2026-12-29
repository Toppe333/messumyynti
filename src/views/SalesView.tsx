import { ConfirmButton, useToast } from '../components/ui';
import { displayName } from '../lib/calc';
import { dayTotals, sameLocalDay, undoLastSale } from '../lib/ops';
import { formatEuro } from '../lib/money';
import type { Sale } from '../lib/types';

const timeFmt = new Intl.DateTimeFormat('fi-FI', { hour: '2-digit', minute: '2-digit' });
const dayFmt = new Intl.DateTimeFormat('fi-FI', { weekday: 'short', day: 'numeric', month: 'numeric', year: 'numeric' });

export function SalesView(props: { sales: Sale[] }) {
  const toast = useToast();
  const now = Date.now();
  const today = dayTotals(props.sales, now);

  const groups: { day: number; sales: Sale[] }[] = [];
  for (const s of props.sales) {
    const g = groups[groups.length - 1];
    if (g && sameLocalDay(g.day, s.time)) g.sales.push(s);
    else groups.push({ day: s.time, sales: [s] });
  }

  return (
    <>
      <h1 className="view-title">Myynnit</h1>
      <div className="today">
        <span className="summary-label">Tänään</span>
        <span className="today-total">{formatEuro(today.actualCents)}</span>
        <span className="muted">
          {today.count} {today.count === 1 ? 'myynti' : 'myyntiä'}
          {today.count > 0 && ` · arvio ${formatEuro(today.estimateCents)}`}
        </span>
      </div>
      {props.sales.length > 0 && (
        <ConfirmButton
          className="btn btn-secondary btn-block"
          label={`Peru viimeisin myynti (${formatEuro(props.sales[0].actualCents)})`}
          confirmLabel="Vahvista: peru ja palauta varasto"
          onConfirm={async () => {
            const r = await undoLastSale();
            if (!r) return;
            toast(r.missing.length ? `Myynti peruttu. Poistettuja kortteja ei palautettu: ${r.missing.join(', ')}` : 'Myynti peruttu, varasto palautettu');
          }}
        />
      )}
      {props.sales.length === 0 ? (
        <div className="empty small">
          <p>Ei myyntejä vielä. Valitse kortit, avaa alapalkki ja valitse ”Merkitse myydyksi”.</p>
        </div>
      ) : (
        groups.map((g) => {
          const t = dayTotals(g.sales, g.day);
          return (
            <section key={g.day} className="sale-day">
              <h2 className="day-head">
                <span>{dayFmt.format(g.day)}</span>
                <span>{formatEuro(t.actualCents)}</span>
              </h2>
              <ul className="sale-list">
                {g.sales.map((s) => (
                  <li key={s.id} className="sale-row">
                    <div className="sale-top">
                      <span className="sale-time">{timeFmt.format(s.time)}</span>
                      <span className="sale-actual">{formatEuro(s.actualCents)}</span>
                    </div>
                    <div className="card-sub">{s.items.map((i) => (i.quantity > 1 ? `${i.quantity}× ${displayName(i)}` : displayName(i))).join(', ')}</div>
                    <div className="card-sub">
                      Arvio {formatEuro(s.estimateCents)}
                      {s.estimateCents > 0 && s.actualCents !== s.estimateCents && ` · ${s.actualCents > s.estimateCents ? '+' : '−'}${formatEuro(Math.abs(s.actualCents - s.estimateCents))}`}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          );
        })
      )}
    </>
  );
}
