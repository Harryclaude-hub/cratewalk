import type { LucideIcon } from 'lucide-react'
import { Warehouse } from 'lucide-react'
import { lagerZugangSetzen, type LagerRolle, type ProjectWithStats } from './api'
import type { MemberRole } from './types'

/* Aufgaben (E113): was eine Person in ihren Bundeslaendern tun darf.
 *
 * Heute gibt es eine Art, das Lager. Eine neue Art (zum Beispiel ein
 * Fahrdienst) bekommt hier einen Eintrag in ARTEN mit Symbol, Namen und
 * Zugangsschalter, dazu ihre eigene Tabelle mit Zeilenregeln in der
 * Datenbank. Startseite und Admin lesen nur diese Liste und zeigen die neue
 * Art von selbst, ohne Umbau. */

export type AufgabenArt = 'lager'

export interface Aufgabe {
  art: AufgabenArt
  id: string
  blId: string
  name: string
  notiz: string | null
  /** Wohin ein Tipp fuehrt. */
  ziel: string
  rolle: MemberRole
}

export interface ArtBeschreibung {
  icon: LucideIcon
  /** Woerterbuch-Schluessel fuer den Namen der Art (Mehrzahl). */
  titel: string
  /** Admin: Zugang einer Person zu einer Aufgabe dieser Art setzen. */
  zugangSetzen: (userId: string, id: string, rolle: LagerRolle) => Promise<void>
}

export const ARTEN: Record<AufgabenArt, ArtBeschreibung> = {
  lager: { icon: Warehouse, titel: 'aufgaben.art_lager', zugangSetzen: lagerZugangSetzen },
}

export function aufgabenAusLagern(lager: ProjectWithStats[]): Aufgabe[] {
  return lager.map((l) => ({
    art: 'lager',
    id: l.project.id,
    blId: l.project.bl_projekt_id,
    name: l.project.name,
    notiz: l.project.note,
    ziel: `/app/p/${l.project.id}`,
    rolle: l.role,
  }))
}

/** Aufgaben nach Bundesland, in der Reihenfolge der Bundeslaender. */
export function nachBundesland<B extends { id: string }>(bl: B[], aufgaben: Aufgabe[]): { bl: B; aufgaben: Aufgabe[] }[] {
  return bl.map((b) => ({ bl: b, aufgaben: aufgaben.filter((a) => a.blId === b.id) }))
}
