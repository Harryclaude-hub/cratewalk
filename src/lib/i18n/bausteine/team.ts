import type { Woerterbuch } from '../woerter'

/* Seite Lager einstellen. Die Schluessel heissen noch team.*. */
export const team: Woerterbuch = {
  // ---------------------------------------------------------------- Verlassen
  'team.verlassen_knopf': { de: 'Dieses Lager verlassen' },
  'team.verlassen_hinweis': { de: 'Das Lager bleibt bestehen, du bist nur nicht mehr dabei. Was du eingetragen hast, bleibt drin.' },
  'team.verlassen_besitzer': {
    de: 'Du bist der einzige Besitzer. Verlassen geht erst, wenn jemand anders auch Besitzer ist.',
  },
  'team.verlassen_titel': { de: 'Lager verlassen' },
  'team.verlassen_bestaetigen': { de: 'Verlassen' },
  'team.verlassen_text': { de: 'Du siehst "{name}" danach nicht mehr. Ein Admin kann dich wieder eintragen.' },
  'team.verlassen_ok': { de: 'Lager verlassen' },

  // ------------------------------------------- Grunddaten
  'team.einstellen_titel': { de: 'Lager einstellen' },
  'team.grunddaten': { de: 'Grunddaten' },
  'team.speichert_beim_verlassen': {
    de: 'Änderungen werden gespeichert, sobald du das Feld verlässt.',
  },
  'team.nur_lesen': {
    de: 'Du kannst hier nur lesen. Zum Ändern brauchst du die Rolle Bearbeiter.',
  },
  'team.umzug_name': { de: 'Name des Lagers' },
  'team.vermerk': { de: 'Vermerk' },
  'team.vermerk_hinweis': {
    de: 'Steht auf der Übersicht unter dem Namen.',
  },
  'team.adresse': { de: 'Adresse' },
  'team.zeitstempel': {
    de: 'Angelegt am {angelegt}. Zuletzt geändert {geaendert}.',
  },
  'team.gespeichert': { de: 'Gespeichert' },

  // -------------------------------------- Gefahrenbereich
  'team.gefahr_titel': { de: 'Gefahrenbereich' },
  'team.umzug_loeschen': { de: 'Lager löschen' },
  'team.umzug_loeschen_hinweis': { de: 'Löscht Bestand, Kisten, Bereiche, Fotos und alle Zugänge. Das lässt sich nicht rückgängig machen.' },
  'team.loeschen_titel': { de: 'Lager endgültig löschen' },
  'team.loeschen_text': { de: 'Alles in diesem Lager wird gelöscht: Bestand, Kisten, Bereiche, Fotos und Zugänge. Tippe zur Sicherheit den Namen ein.' },
  'team.loeschen_name_hinweis': {
    de: 'Muss Zeichen für Zeichen stimmen.',
  },
  'team.loeschen_ja': { de: 'Ja, löschen' },
  'team.geloescht': { de: 'Lager gelöscht' },
}
