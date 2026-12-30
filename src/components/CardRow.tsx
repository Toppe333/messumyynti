import type { ReactNode } from 'react';
import { formatEuro } from '../lib/money';
import type { Card } from '../lib/types';
import { CardName } from './ui';

/** Korttirivi: napautus valitsee, ✎ avaa muokkauksen. Käytössä Kortit-sivulla ja kokoelmassa. */
export function CardRow(props: { card: Card; selected: boolean; onToggle: () => void; onEdit: () => void; extra?: ReactNode; qty?: number }) {
  const c = props.card;
  const soldOut = c.quantity <= 0;
  return (
    <li className={`card-row${props.selected ? ' selected' : ''}${soldOut ? ' sold-out' : ''}`}>
      <button type="button" className="card-main" aria-pressed={props.selected} onClick={props.onToggle}>
        <span className="check" aria-hidden>
          {props.selected ? '✓' : ''}
        </span>
        <span className="card-text">
          <CardName card={c} />
          <span className="card-sub">{[c.set, c.number && `#${c.number}`, c.condition].filter(Boolean).join(' · ')}</span>
          {props.extra}
        </span>
        <span className="card-right">
          <span className="card-price">{formatEuro(c.priceCents)}</span>
          {soldOut ? <span className="card-qty">Loppu</span> : props.qty !== undefined && props.qty > 1 && <span className="card-qty">× {props.qty}</span>}
        </span>
      </button>
      <button type="button" className="card-edit" onClick={props.onEdit} aria-label={`Muokkaa: ${c.name}${c.tag ? ` [${c.tag}]` : ''}`}>
        ✎
      </button>
    </li>
  );
}
