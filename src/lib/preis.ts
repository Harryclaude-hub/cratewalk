/* Preise der Moebel (0040): in Cent gespeichert, als Euro gezeigt. */

/** 89900 -> "899,00" (ohne Waehrungszeichen, Komma wie in Oesterreich). */
export function euroText(cent: number): string {
  const e = Math.floor(cent / 100)
  const c = String(cent % 100).padStart(2, '0')
  return `${e.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${c}`
}


/** Eingabe in Euro ("1,50", "1.50", "2", "1.234,50 €") als Cent. Leer: null
 *  (kein Preis). Unsinn oder negativ: NaN. */
export function centAusText(s: string): number | null {
  const t = s.replace(/[\s€]/g, '')
  if (!t) return null
  const n = Number(t.replace(/\.(?=\d{3}(?:\D|$))/g, '').replace(',', '.'))
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : Number.NaN
}

/** Cent als Feldtext, leer ohne Preis. */
export function preisFeld(cent: number | null | undefined): string {
  return cent == null ? '' : euroText(cent)
}
