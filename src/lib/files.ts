/** Päiväys tiedostonimeen: 2026-12-29. */
export function dateStamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * Tallenna tai jaa tiedosto. Puhelimessa avataan jakovalikko (Tallenna tiedostoihin, AirDrop…),
 * muuten tiedosto ladataan. Palauttaa false, jos käyttäjä perui jaon.
 */
export async function saveFile(filename: string, content: string, mime: string): Promise<boolean> {
  const blob = new Blob([content], { type: mime });
  const file = new File([blob], filename, { type: mime });
  const touch = window.matchMedia('(pointer: coarse)').matches;
  if (touch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename });
      return true;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return false;
      // Muu virhe: kokeillaan latausta.
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}

export function readTextFile(file: File): Promise<string> {
  return file.text();
}
