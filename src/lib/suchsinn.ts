import { fuzzyAbfrage, fuzzyFilter, locker, normalisieren, woerter, type FuzzyIndex } from './fuzzy.ts'

/* Die Suche versteht, worum es geht (E113), rein im Browser.
 *
 *  * Zustandswoerter filtern statt zu suchen: "knapp", "wenig", "fast leer"
 *    zeigen, was knapp ist; "leer", "aufgebraucht" was leer ist; "stifte
 *    knapp" sucht Stifte und zeigt nur die knappen.
 *  * "ausgeliehen", "unterwegs", "nicht zurueck" meint offene Ausleihen.
 *  * Oberbegriffe: "Suessigkeiten" findet Gummibaerli und Schokolade, auch
 *    wenn das Wort selbst nirgends steht. Die Liste ist bewusst kurz; sie
 *    greift nur, wenn der Begriff selbst wenig findet.
 * Tippfehler verzeiht schon fuzzy.ts; diese Woerter werden darum locker
 * verglichen ("knap", "ausgelien"). */

export type ZustandsWunsch = 'knapp' | 'leer' | null

export interface Absicht {
  /** Was nach dem Abziehen der Zustandswoerter zu suchen bleibt. */
  rest: string
  zustand: ZustandsWunsch
  ausgeliehen: boolean
}

const KNAPP = ['knapp', 'wenig', 'nachkaufen', 'nachfuellen', 'mindestmenge', 'fast leer', 'zu wenig', 'bald leer']
const LEER = ['leer', 'aufgebraucht', 'ausverkauft', 'nichts mehr', 'keine mehr']
const AUS = ['ausgeliehen', 'verliehen', 'unterwegs', 'nicht zurueck', 'zurueckbringen', 'ueberfaellig', 'ausleihen']

/** Oberbegriff und was dazu gehoert, so geschrieben, wie man es tippt. */
const VERWANDT_TEXT: Record<string, string[]> = {
  Süßigkeiten: ['Gummibär', 'Schoko', 'Bonbon', 'Lutscher', 'Kekse', 'Chips'],
  Naschereien: ['Gummibär', 'Schoko', 'Bonbon', 'Lutscher', 'Kekse', 'Chips'],
  Snacks: ['Chips', 'Kekse', 'Riegel', 'Gummibär', 'Nüsse', 'Salzstangen'],
  Getränke: ['Wasser', 'Saft', 'Cola', 'Limo', 'Tee', 'Kaffee', 'Eistee'],
  Trinken: ['Wasser', 'Saft', 'Cola', 'Limo', 'Tee', 'Kaffee', 'Eistee', 'Getränk'],
  Essen: ['Nudeln', 'Reis', 'Brot', 'Konserve', 'Snack', 'Kekse', 'Mehl'],
  Stifte: ['Kuli', 'Bleistift', 'Filzstift', 'Marker', 'Buntstift', 'Textmarker'],
  Schreibzeug: ['Kuli', 'Bleistift', 'Filzstift', 'Marker', 'Stift', 'Block'],
  Papier: ['Block', 'Heft', 'Karton', 'Zettel', 'Kopierpapier', 'Plakat'],
  Basteln: ['Schere', 'Kleber', 'Klebstoff', 'Tonpapier', 'Farbe', 'Pinsel', 'Glitzer'],
  Bücher: ['Buch', 'Heft'],
  Geschirr: ['Becher', 'Teller', 'Besteck', 'Gabel', 'Löffel', 'Servietten', 'Tasse'],
  Putzen: ['Schwamm', 'Putzmittel', 'Müllsack', 'Besen', 'Tuch', 'Handschuhe'],
  Sport: ['Ball', 'Fußball', 'Netz', 'Leibchen', 'Hütchen', 'Pfeife'],
  Technik: ['Kabel', 'Lautsprecher', 'Mikrofon', 'Beamer', 'Verlängerung', 'Akku', 'Batterie'],
}
const VERWANDT = new Map(Object.entries(VERWANDT_TEXT).map(([k, v]) => [locker(normalisieren(k)), v]))

/** Ein eingegebenes Wort meint dieses Listenwort: gleich oder mit Tippfehler
 *  (erst ab fuenf Buchstaben, damit "aus" nicht "ausgeliehen" heisst). */
function meint(eingabe: string, wort: string): boolean {
  if (locker(eingabe) === locker(wort)) return true
  return eingabe.length >= 5 && fuzzyFilter([wort], eingabe, (x) => [x]).length > 0
}

function enthaelt(text: string, liste: string[]): string | null {
  const t = ` ${normalisieren(text)} `
  for (const w of liste) {
    if (t.includes(` ${w} `)) return w
  }
  const eingabe = woerter(text)
  for (const w of liste) {
    if (!w.includes(' ') && eingabe.some((e) => meint(e, w))) return w
  }
  return null
}

function ohne(text: string, wort: string): string {
  const n = normalisieren(text)
  if (` ${n} `.includes(` ${wort} `)) return ` ${n} `.replace(` ${wort} `, ' ').replace(/\s+/g, ' ').trim()
  return woerter(n)
    .filter((w) => !meint(w, wort))
    .join(' ')
}

/** Zieht Zustandswoerter aus der Eingabe und sagt, was gemeint ist. */
export function verstehen(text: string): Absicht {
  let rest = normalisieren(text)
  let zustand: ZustandsWunsch = null
  let ausgeliehen = false
  const aus = enthaelt(rest, AUS)
  if (aus) {
    ausgeliehen = true
    rest = ohne(rest, aus)
  }
  const knapp = enthaelt(rest, KNAPP)
  if (knapp) {
    zustand = 'knapp'
    rest = ohne(rest, knapp)
  } else {
    const leer = enthaelt(rest, LEER)
    if (leer) {
      zustand = 'leer'
      rest = ohne(rest, leer)
    }
  }
  return { rest, zustand, ausgeliehen }
}

/** Was zu einem Oberbegriff gehoert (leer, wenn er unbekannt ist). */
export function verwandte(rest: string): string[] {
  const w = woerter(rest).map(locker)
  if (w.length !== 1) return []
  for (const [k, v] of VERWANDT) {
    if (k === w[0] || (w[0].length >= 4 && k.startsWith(w[0]))) return v
  }
  return []
}

/** Suchen mit Verstand: erst der Begriff (tolerant), dann, wenn er wenig
 *  findet, seine Verwandten; zuletzt der Zustandsfilter. zustandVon sagt,
 *  in welchem Zustand ein Eintrag ist. */
export function sinnvollSuchen<T>(
  index: FuzzyIndex<T>,
  text: string,
  zustandVon: (item: T) => string,
): { treffer: T[]; absicht: Absicht } {
  const absicht = verstehen(text)
  const gesehen = new Set<T>()
  const treffer: T[] = []
  const dazu = (liste: T[]) => {
    for (const x of liste) {
      if (!gesehen.has(x)) {
        gesehen.add(x)
        treffer.push(x)
      }
    }
  }
  dazu(fuzzyAbfrage(index, absicht.rest).map((x) => x.item))
  if (absicht.rest && treffer.length < 3) {
    for (const v of verwandte(absicht.rest)) dazu(fuzzyAbfrage(index, v).map((x) => x.item))
  }
  const gefiltert = absicht.zustand ? treffer.filter((x) => zustandVon(x) === absicht.zustand) : treffer
  return { treffer: gefiltert, absicht }
}
