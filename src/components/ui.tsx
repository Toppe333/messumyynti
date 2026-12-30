import { createPortal } from 'react-dom';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { parseEuro } from '../lib/money';

// ---------- Paneeli (modaali, nousee alhaalta) ----------

const CLOSE_DISTANCE = 90;

export function Sheet(props: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; tall?: boolean }) {
  const { onClose } = props;
  const sheetRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Sulku pyyhkäisemällä alas: otsikosta aina, sisällöstä silloin kun se on vieritetty ylös asti.
  useEffect(() => {
    const sheet = sheetRef.current;
    const body = bodyRef.current;
    if (!sheet || !body) return;
    let drag: { y0: number; t0: number; dy: number; active: boolean } | null = null;
    const reset = () => {
      sheet.style.transition = 'transform 0.18s ease-out';
      sheet.style.transform = '';
    };
    const start = (e: TouchEvent) => {
      const t = e.target as HTMLElement;
      if (e.touches.length !== 1 || t.closest('input, textarea, select')) return;
      if (body.contains(t) && body.scrollTop > 0) return;
      drag = { y0: e.touches[0].clientY, t0: Date.now(), dy: 0, active: false };
    };
    const move = (e: TouchEvent) => {
      if (!drag) return;
      const dy = e.touches[0].clientY - drag.y0;
      if (!drag.active) {
        if (dy < 0 || (body.contains(e.target as Node) && body.scrollTop > 0)) {
          drag = null;
          return;
        }
        if (dy < 8) return;
        drag.active = true;
      }
      drag.dy = Math.max(0, dy);
      e.preventDefault();
      sheet.style.transition = 'none';
      sheet.style.transform = `translateY(${drag.dy}px)`;
    };
    const end = () => {
      if (!drag) return;
      const d = drag;
      drag = null;
      if (!d.active) return;
      const fast = d.dy > 40 && Date.now() - d.t0 < 250;
      if (d.dy > CLOSE_DISTANCE || fast) {
        sheet.style.transition = 'transform 0.15s ease-in';
        sheet.style.transform = 'translateY(100%)';
        setTimeout(() => closeRef.current(), 140);
      } else reset();
    };
    sheet.addEventListener('touchstart', start, { passive: true });
    sheet.addEventListener('touchmove', move, { passive: false });
    sheet.addEventListener('touchend', end);
    sheet.addEventListener('touchcancel', end);
    return () => {
      sheet.removeEventListener('touchstart', start);
      sheet.removeEventListener('touchmove', move);
      sheet.removeEventListener('touchend', end);
      sheet.removeEventListener('touchcancel', end);
    };
  }, []);

  return createPortal(
    <div className="sheet-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={sheetRef} className={`sheet${props.tall ? ' sheet-tall' : ''}`} role="dialog" aria-modal="true" aria-label={props.title}>
        <div className="sheet-handle" aria-hidden />
        <header className="sheet-head">
          <h2>{props.title}</h2>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Sulje">
            ✕
          </button>
        </header>
        <div ref={bodyRef} className="sheet-body">
          {props.children}
        </div>
        {props.footer && <footer className="sheet-foot">{props.footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}

// ---------- Rahakenttä ----------

export function MoneyInput(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  large?: boolean;
  autoFocus?: boolean;
  hint?: string;
  id?: string;
}) {
  const invalid = props.value.trim() !== '' && parseEuro(props.value) === null;
  const id = props.id ?? `m-${props.label}`;
  return (
    <div className={`field${props.large ? ' field-large' : ''}`}>
      <label htmlFor={id}>{props.label}</label>
      <div className="money-wrap">
        <input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          enterKeyHint="done"
          placeholder={props.placeholder ?? '0,00'}
          value={props.value}
          autoFocus={props.autoFocus}
          aria-invalid={invalid}
          onChange={(e) => props.onChange(e.target.value)}
        />
        <span className="money-suffix">€</span>
      </div>
      {invalid ? <p className="field-error">Anna summa muodossa 12,50 tai 12.50</p> : props.hint && <p className="field-hint">{props.hint}</p>}
    </div>
  );
}

// ---------- Määrän säädin ----------

export function Stepper(props: { value: number; min?: number; max?: number; onChange: (v: number) => void; label: string }) {
  const min = props.min ?? 0;
  const max = props.max ?? 9999;
  return (
    <div className="stepper" role="group" aria-label={props.label}>
      <button type="button" className="btn-step" onClick={() => props.onChange(Math.max(min, props.value - 1))} disabled={props.value <= min} aria-label="Vähennä">
        −
      </button>
      <span className="stepper-value" aria-live="polite">
        {props.value}
      </span>
      <button type="button" className="btn-step" onClick={() => props.onChange(Math.min(max, props.value + 1))} disabled={props.value >= max} aria-label="Lisää">
        +
      </button>
    </div>
  );
}

// ---------- Kaksivaiheinen vahvistus ----------

export function ConfirmButton(props: { label: string; confirmLabel: string; onConfirm: () => void; className?: string; disabled?: boolean; ariaLabel?: string }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button
      type="button"
      disabled={props.disabled}
      className={`${props.className ?? 'btn btn-danger-outline'}${armed ? ' armed' : ''}`}
      aria-label={armed ? undefined : props.ariaLabel}
      onClick={() => {
        if (armed) {
          setArmed(false);
          props.onConfirm();
        } else setArmed(true);
      }}
    >
      {armed ? props.confirmLabel : props.label}
    </button>
  );
}

// ---------- Ilmoitukset (toast) ----------

interface ToastData {
  id: number;
  message: string;
  action?: { label: string; run: () => void };
  duration: number;
  tone?: 'error';
}

type ShowToast = (message: string, opts?: { action?: ToastData['action']; duration?: number; tone?: 'error' }) => void;

const ToastCtx = createContext<ShowToast>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastData | null>(null);
  const seq = useRef(0);
  const show = useCallback<ShowToast>((message, opts) => {
    setToast({ id: ++seq.current, message, action: opts?.action, duration: opts?.duration ?? (opts?.action ? 8000 : 3000), tone: opts?.tone });
  }, []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast((cur) => (cur?.id === toast.id ? null : cur)), toast.duration);
    return () => clearTimeout(t);
  }, [toast]);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      <div className="toast-region" aria-live="polite">
        {toast && (
          <div className={`toast${toast.tone === 'error' ? ' toast-error' : ''}`} key={toast.id}>
            <span>{toast.message}</span>
            {toast.action && (
              <button
                type="button"
                className="toast-action"
                onClick={() => {
                  toast.action!.run();
                  setToast(null);
                }}
              >
                {toast.action.label}
              </button>
            )}
          </div>
        )}
      </div>
    </ToastCtx.Provider>
  );
}

/** Oma tunniste tekstinä nimen perässä, esim. "Ditto (Charmander) [a]". */
export function TagText(props: { tag?: string }) {
  if (!props.tag) return null;
  return <span className="tag-text"> [{props.tag}]</span>;
}

/** Kortin nimi ja tunniste. */
export function CardName(props: { card: { name: string; tag?: string } }) {
  return (
    <span className="card-name">
      {props.card.name}
      <TagText tag={props.card.tag} />
    </span>
  );
}

/** Kumoa-painikkeen näkyvyys poiston jälkeen. */
export const UNDO_MS = 1500;
