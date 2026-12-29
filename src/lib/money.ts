/**
 * Rahasummat käsitellään sentteinä kokonaislukuina.
 * Syötteessä kelpaa pilkku tai piste desimaalierottimena: "12", "12,5", "12.50".
 * Tuhaterottimia ei hyväksytä, koska "1.250" olisi monitulkintainen.
 */
export function parseEuro(input: string): number | null {
  const s = input.replace(/[\s €]/g, '');
  if (s === '') return null;
  const m = /^(\d+)(?:[.,](\d{0,2}))?$/.exec(s) ?? /^()[.,](\d{1,2})$/.exec(s);
  if (!m) return null;
  const euros = m[1] === '' ? 0 : Number(m[1]);
  const dec = (m[2] ?? '').padEnd(2, '0');
  const cents = euros * 100 + Number(dec);
  return Number.isSafeInteger(cents) ? cents : null;
}

/** "120 €" tai "12,50 €". Desimaalit näytetään vain, jos niitä on. */
export function formatEuro(cents: number): string {
  const neg = cents < 0;
  const abs = Math.abs(cents);
  const euros = Math.floor(abs / 100);
  const rest = abs % 100;
  const eurosStr = euros.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const body = rest === 0 ? eurosStr : `${eurosStr},${rest.toString().padStart(2, '0')}`;
  return `${neg ? '−' : ''}${body} €`;
}

/** Etumerkillinen summa: "+5 €", "−20 €", "0 €". */
export function formatEuroSigned(cents: number): string {
  if (cents > 0) return `+${formatEuro(cents)}`;
  return formatEuro(cents);
}

/** Muokkauskenttään: 1250 → "12,50", 1200 → "12". */
export function centsToInput(cents: number | null): string {
  if (cents === null) return '';
  const euros = Math.floor(cents / 100);
  const rest = cents % 100;
  return rest === 0 ? `${euros}` : `${euros},${rest.toString().padStart(2, '0')}`;
}

/** CSV-vientiin aina kaksi desimaalia: 1200 → "12,00". */
export function centsToCsv(cents: number | null): string {
  if (cents === null) return '';
  const euros = Math.floor(cents / 100);
  return `${euros},${(cents % 100).toString().padStart(2, '0')}`;
}
