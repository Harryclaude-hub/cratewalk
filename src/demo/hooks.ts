/* The trigger layer of the demo database: what Postgres triggers and check constraints do in the real
 * schema, written as plain functions. Registered once at start (see client.ts). */
import { platzFehler, zuPunkten } from '../lib/geometrie'
import {
  find,
  hooks,
  insertRow,
  isMember,
  nowIso,
  raise,
  raiseHint,
  relations,
  rows,
  state,
  uniques,
  updateRow,
  deleteRow,
  type Row,
} from './memdb'

/* ------------------------------------------------------------ box sizes */

export interface Masse {
  l: number
  b: number
  h: number
}

/** Outer size of a box: own size of the project, else the standard size step (1 to 10). */
export function kisteMasse(i: Row): Masse {
  const e = i.eigene_groesse_id ? find('eigene_groessen', i.eigene_groesse_id) : undefined
  const g = rows('kisten_groessen').find((x) => x.stufe === i.size)
  return {
    l: e?.laenge_cm ?? g?.laenge_cm ?? 60,
    b: e?.breite_cm ?? g?.breite_cm ?? 40,
    h: e?.hoehe_cm ?? i.eigene_hoehe_cm ?? g?.hoehe_cm ?? 40,
  }
}

/** The size step (1 to 10) that fits a volume in litres. */
export function groesseStufe(l: number, b: number, h: number): number {
  const liter = (l * b * h) / 1000
  const hit = rows('kisten_groessen')
    .filter((g) => g.bis_liter != null && liter < Number(g.bis_liter))
    .map((g) => g.stufe as number)
  return hit.length ? Math.min(...hit) : 10
}

export const buildCode = (prefix: string, size: number, seq: number): string =>
  `${prefix.toUpperCase()}-${size}-${String(seq).padStart(3, '0')}`

function nextSeq(project: string, prefix: string): number {
  const c = rows('item_counters').find((x) => x.project_id === project && x.prefix === prefix)
  if (c) {
    c.last_seq += 1
    return c.last_seq
  }
  rows('item_counters').push({ project_id: project, prefix, last_seq: 1 })
  return 1
}

/* ------------------------------------------------------- floor plan geometry */

function geoKiste(i: Row) {
  const m = kisteMasse(i)
  return {
    id: i.id as string,
    code: i.code as string,
    platz_raum_id: (i.platz_raum_id ?? null) as string | null,
    platz_x: Number(i.platz_x),
    platz_y: Number(i.platz_y),
    platz_drehung: (i.platz_drehung === 90 ? 90 : 0) as 0 | 90,
    unterlage_art: (i.unterlage_art ?? 'boden') as 'boden' | 'kiste' | 'objekt' | 'fach',
    unterlage_item_id: (i.unterlage_item_id ?? null) as string | null,
    unterlage_objekt_id: (i.unterlage_objekt_id ?? null) as string | null,
    fach_ebene: (i.fach_ebene ?? null) as number | null,
    fach_spalte: (i.fach_spalte ?? null) as number | null,
    laenge_cm: m.l,
    breite_cm: m.b,
    hoehe_cm: m.h,
  }
}

export function geoDaten(projectId: string, ersatz?: Row) {
  const raeume = rows('raeume')
    .filter((r) => r.project_id === projectId)
    .map((r) => ({ id: r.id as string, punkte: zuPunkten(r.punkte ?? []), hoehe_cm: Number(r.hoehe_cm) }))
  const objekte = rows('objekte').filter((o) => o.project_id === projectId) as unknown as Parameters<typeof platzFehler>[1]['objekte']
  const kisten = rows('items')
    .filter((i) => i.project_id === projectId && i.platz_raum_id && i.id !== ersatz?.id)
    .map(geoKiste)
  if (ersatz?.platz_raum_id) kisten.push(geoKiste(ersatz))
  return { raeume, objekte, kisten }
}

/** The rules for a box standing somewhere (platz_fehler in the real schema). */
export function platzPruefen(k: Row): void {
  if (!k.platz_raum_id) return
  const raum = find('raeume', k.platz_raum_id)
  if (k.kind === 'furniture') raiseHint('grundriss.moebel_kein_platz', { code: k.code })
  if (!raum || raum.project_id !== k.project_id) raiseHint('grundriss.raum_fehlt', { code: k.code })
  const f = platzFehler({ ...geoKiste(k), kind: k.kind }, geoDaten(k.project_id, k))
  if (f) raiseHint('grundriss.' + f.kennung, f.werte)
}

/* ------------------------------------------------------------ activity log */

export function aktivitaetSchreiben(projectId: string, art: string, text: string): void {
  insertRow('aktivitaet', { project_id: projectId, user_id: state.uid, art, text })
}

/* ----------------------------------------------------------------- cascades */

function dropWhere(table: string, pred: (r: Row) => boolean): void {
  for (const r of [...rows(table)]) if (pred(r)) deleteRow(table, r)
}

const PROJECT_CHILDREN = [
  'item_events', 'item_code_history', 'photo_analyses', 'item_photos', 'item_contents', 'item_counters', 'ausleihen', 'bestand_buchungen',
  'bestand', 'lager_zugang', 'aktivitaet', 'kasse', 'oeffnungen', 'objekte', 'raeume', 'grundrisse', 'eigene_groessen',
  'lager_kategorien', 'tags', 'items', 'project_members',
]

/* -------------------------------------------------------------------- hooks */

function checkTag(id: string, project: string, kind: string): Row {
  const t = find('tags', id)
  if (!t) raise(`Bereich ${id} existiert nicht`, '23503')
  if (t.project_id !== project) raise('Bereich gehoert zu einem anderen Projekt', '23514')
  if (t.kind !== kind) raise(`Bereich ist kein ${kind}`, '23514')
  return t
}

/** Prefix, sequence and code of a box from its room or person tag (items_before_insert / _update). */
function vergebeNummer(next: Row, old: Row | null): void {
  const room = next.room_id ? checkTag(next.room_id, next.project_id, 'room') : null
  const person = next.person_id ? checkTag(next.person_id, next.project_id, 'person') : null
  if (!room && !person) raise('Jede Kiste braucht mindestens ein Zimmer oder eine Person', '23514')
  let prefix: string
  if (next.code_source === 'person' && person) prefix = person.short
  else if (next.code_source === 'room' && room) prefix = room.short
  else if (room) {
    prefix = room.short
    next.code_source = 'room'
  } else {
    prefix = (person as Row).short
    next.code_source = 'person'
  }
  prefix = String(prefix).toUpperCase()
  if (!old) {
    next.prefix = prefix
    next.seq = nextSeq(next.project_id, prefix)
    next.code = buildCode(prefix, next.size, next.seq)
    return
  }
  if (prefix !== old.prefix) {
    next.prefix = prefix
    next.seq = nextSeq(next.project_id, prefix)
  } else {
    next.prefix = old.prefix
    next.seq = old.seq
  }
  const code = buildCode(next.prefix, next.size, next.seq)
  if (code !== old.code) {
    insertRow('item_code_history', { item_id: old.id, project_id: old.project_id, code: old.code })
    next.code = code
    insertRow('item_events', { project_id: old.project_id, item_id: old.id, user_id: state.uid, type: 'code', data: { von: old.code, nach: code } })
  } else next.code = old.code
}

function groesseUebernehmen(next: Row): void {
  if (!next.eigene_groesse_id) return
  const e = find('eigene_groessen', next.eigene_groesse_id)
  if (!e) return
  if (e.project_id !== next.project_id) raiseHint('groesse.anderer_umzug', null, '23514')
  next.size = groesseStufe(e.laenge_cm, e.breite_cm, e.hoehe_cm)
}

const PLATZ_FELDER = ['platz_raum_id', 'platz_x', 'platz_y', 'platz_drehung', 'unterlage_art', 'unterlage_item_id', 'unterlage_objekt_id', 'fach_ebene', 'fach_spalte']

/** Boxes lying on a box follow it when it moves and drop to the floor when it is taken away. */
function nachruecken(alt: Row, neu: Row): void {
  const kinder = rows('items').filter((c) => c.unterlage_item_id === neu.id && c.id !== neu.id)
  for (const c of kinder) {
    if (!neu.platz_raum_id) {
      updateRow('items', c, { platz_raum_id: alt.platz_raum_id, unterlage_art: 'boden', unterlage_item_id: null })
    } else {
      updateRow('items', c, {
        platz_raum_id: neu.platz_raum_id,
        platz_x: Number(c.platz_x) + (Number(neu.platz_x) - Number(alt.platz_x ?? neu.platz_x)),
        platz_y: Number(c.platz_y) + (Number(neu.platz_y) - Number(alt.platz_y ?? neu.platz_y)),
      })
    }
  }
}

export function installHooks(): void {
  uniques.tags = [['tags_project_short_key', ['project_id', 'short']]]
  uniques.eigene_groessen = [['eigene_groessen_name_key', ['project_id', 'name']]]
  uniques.project_members = [['project_members_pkey', ['project_id', 'user_id']]]
  uniques.bestand_buchungen = []
  void relations

  hooks.tags = {
    beforeInsert(r) {
      r.short = String(r.short ?? '').toUpperCase()
      if (!r.short || !String(r.name ?? '').trim()) raise('Name und Kuerzel fehlen', '23514')
    },
    beforeUpdate(n) {
      n.short = String(n.short ?? '').toUpperCase()
    },
    beforeDelete(r) {
      if (rows('items').some((i) => i.room_id === r.id || i.person_id === r.id)) raise('Bereich ist in Benutzung', '23503')
    },
  }

  hooks.projects = {
    afterInsert(p) {
      if (state.uid && !rows('project_members').some((m) => m.project_id === p.id && m.user_id === state.uid)) {
        insertRow('project_members', { project_id: p.id, user_id: state.uid, role: 'owner' })
      }
    },
    beforeDelete(p) {
      for (const t of PROJECT_CHILDREN) dropWhere(t, (r) => r.project_id === p.id)
    },
  }

  hooks.project_members = {
    beforeDelete(m) {
      const p = find('projects', m.project_id)
      if (p && m.role === 'owner' && rows('project_members').filter((x) => x.project_id === m.project_id && x.role === 'owner').length <= 1 && rows('projects').includes(p)) {
        raiseHint('mitglied.fest', null)
      }
    },
  }

  hooks.items = {
    beforeInsert(r) {
      groesseUebernehmen(r)
      r.size = Number(r.size)
      vergebeNummer(r, null)
      r.created_by = r.created_by ?? state.uid
      if (r.status === 'arrived' && !r.arrived_at) r.arrived_at = nowIso()
      if (r.fuellstand != null && (r.fuellstand < 0 || r.fuellstand > 100)) raise('items_fuellstand_check', '23514')
      platzPruefen(r)
    },
    afterInsert(r) {
      insertRow('item_events', { project_id: r.project_id, item_id: r.id, user_id: state.uid, type: 'created', data: {} })
    },
    beforeUpdate(n, o) {
      n.project_id = o.project_id
      if (n.fuellstand != null && (n.fuellstand < 0 || n.fuellstand > 100)) raise('items_fuellstand_check', '23514')
      if (n.eigene_groesse_id !== o.eigene_groesse_id || n.eigene_groesse_id) groesseUebernehmen(n)
      if (!n.platz_raum_id) {
        for (const f of PLATZ_FELDER) n[f] = null
      } else {
        n.platz_drehung = n.platz_drehung ?? 0
        n.unterlage_art = n.unterlage_art ?? 'boden'
      }
      vergebeNummer(n, o)
      if (n.status === 'arrived' && o.status !== 'arrived') n.arrived_at = nowIso()
      else if (n.status !== 'arrived') n.arrived_at = null
      const platzGeaendert = PLATZ_FELDER.some((f) => n[f] !== o[f]) || n.size !== o.size || n.eigene_hoehe_cm !== o.eigene_hoehe_cm
      if (platzGeaendert && n.platz_raum_id) platzPruefen(n)
    },
    afterUpdate(n, o) {
      if (n.status !== o.status) {
        insertRow('item_events', { project_id: n.project_id, item_id: n.id, user_id: state.uid, type: 'status', data: { von: o.status, nach: n.status } })
      }
      if (PLATZ_FELDER.some((f) => n[f] !== o[f]) && rows('items').some((c) => c.unterlage_item_id === n.id)) nachruecken(o, n)
    },
    beforeDelete(r) {
      for (const c of rows('items').filter((x) => x.unterlage_item_id === r.id)) {
        updateRow('items', c, { unterlage_art: 'boden', unterlage_item_id: null })
      }
    },
    afterDelete(r) {
      dropWhere('item_events', (e) => e.item_id === r.id)
      dropWhere('item_code_history', (e) => e.item_id === r.id)
      dropWhere('item_photos', (e) => e.item_id === r.id)
      dropWhere('item_contents', (e) => e.item_id === r.id)
      for (const o of rows('objekte').filter((x) => x.item_id === r.id)) o.item_id = null
      for (const b of rows('bestand').filter((x) => x.item_id === r.id)) b.item_id = null
    },
  }

  hooks.item_contents = {
    beforeInsert(r) {
      const item = find('items', r.item_id)
      if (!item) raise('Kiste nicht gefunden', '23503')
      r.project_id = item.project_id
      r.text = String(r.text ?? '').trim()
      if (!r.text) raise('Text fehlt', '23514')
      r.geaendert_at = nowIso()
      if (r.box_x0 != null) {
        r.punkt_x = (r.box_x0 + r.box_x1) / 2
        r.punkt_y = (r.box_y0 + r.box_y1) / 2
      }
    },
    beforeUpdate(n, o) {
      if (n.item_id !== o.item_id) {
        const item = find('items', n.item_id)
        n.project_id = item?.project_id ?? n.project_id
        n.photo_id = null
        n.schicht = null
        n.punkt_x = n.punkt_y = n.box_x0 = n.box_y0 = n.box_x1 = n.box_y1 = null
        n.ausschnitt_pfad = null
        n.bestaetigt = null
        n.geaendert_was = 'kiste'
        insertRow('item_events', { project_id: n.project_id, item_id: o.item_id, user_id: state.uid, type: 'inhalt_kiste', data: { text: n.text, nach: n.item_id } })
      } else if (n.qty !== o.qty) {
        n.geaendert_was = 'menge'
        insertRow('item_events', { project_id: n.project_id, item_id: n.item_id, user_id: state.uid, type: 'inhalt_menge', data: { text: n.text, von: o.qty, nach: n.qty } })
      } else if (n.text !== o.text) n.geaendert_was = 'text'
      if (n.geaendert_was !== o.geaendert_was || n.qty !== o.qty || n.text !== o.text || n.item_id !== o.item_id) n.geaendert_at = nowIso()
      if (n.box_x0 != null && n.box_x1 != null && (n.box_x0 !== o.box_x0 || n.box_x1 !== o.box_x1)) {
        n.punkt_x = (n.box_x0 + n.box_x1) / 2
        n.punkt_y = (n.box_y0 + n.box_y1) / 2
      }
    },
  }

  hooks.item_photos = {
    beforeInsert(r) {
      const item = r.item_id ? find('items', r.item_id) : undefined
      if (item) r.project_id = item.project_id
    },
    beforeUpdate(n, o) {
      if (n.schicht !== o.schicht) {
        for (const c of rows('item_contents').filter((x) => x.photo_id === n.id)) c.schicht = n.schicht
      }
    },
    afterDelete(r) {
      for (const i of rows('items')) if (i.cover_photo_id === r.id) i.cover_photo_id = null
      for (const c of rows('item_contents')) if (c.photo_id === r.id) c.photo_id = null
    },
  }

  hooks.eigene_groessen = {
    beforeInsert(r) {
      r.name = String(r.name ?? '').trim()
      if (!r.name) raise('Name fehlt', '23514')
    },
    beforeUpdate(n) {
      n.name = String(n.name ?? '').trim()
    },
    afterUpdate(n, o) {
      if (n.laenge_cm === o.laenge_cm && n.breite_cm === o.breite_cm && n.hoehe_cm === o.hoehe_cm) return
      for (const i of rows('items').filter((x) => x.eigene_groesse_id === n.id)) {
        updateRow('items', i, { size: groesseStufe(n.laenge_cm, n.breite_cm, n.hoehe_cm) })
      }
    },
    beforeDelete(r) {
      if (!rows('projects').some((p) => p.id === r.project_id)) return
      const used = rows('items').filter((i) => i.eigene_groesse_id === r.id)
      if (used.length) {
        raiseHint('groesse.benutzt', { kisten: used.filter((i) => i.kind !== 'furniture').length, moebel: used.filter((i) => i.kind === 'furniture').length })
      }
    },
    afterDelete(r) {
      for (const i of rows('items')) if (i.eigene_groesse_id === r.id) i.eigene_groesse_id = null
    },
  }

  hooks.grundrisse = {
    beforeInsert(r) {
      r.name = String(r.name ?? '').trim() || 'Floor plan'
      r.version = 1
    },
    beforeDelete(g) {
      for (const r of rows('raeume').filter((x) => x.grundriss_id === g.id)) deleteRow('raeume', r)
    },
  }
  hooks.raeume = {
    beforeDelete(r) {
      for (const o of rows('objekte').filter((x) => x.raum_id === r.id)) deleteRow('objekte', o)
      dropWhere('oeffnungen', (x) => x.raum_id === r.id)
      for (const i of rows('items')) {
        if (i.platz_raum_id === r.id) for (const f of PLATZ_FELDER) i[f] = null
      }
    },
  }
  hooks.objekte = {
    beforeDelete(o) {
      for (const i of rows('items')) {
        if (i.unterlage_objekt_id === o.id) {
          i.unterlage_art = 'boden'
          i.unterlage_objekt_id = null
          i.fach_ebene = i.fach_spalte = null
        }
      }
    },
  }

  hooks.bestand = {
    beforeInsert(r) {
      r.name = String(r.name ?? '').trim()
      if (!r.name) raiseHint('lager.name', null)
      if (r.kategorie_id) {
        const k = find('lager_kategorien', r.kategorie_id)
        if (!k || k.project_id !== r.project_id) raiseHint('lager.fremde_kategorie', null)
      }
      r.created_by = r.created_by ?? state.uid
      if (Number(r.mindestmenge) > 0 && Number(r.menge) <= Number(r.mindestmenge)) r.knapp_seit = nowIso()
    },
    beforeUpdate(n, o) {
      if (Number(n.menge) !== Number(o.menge) && !buchungLaeuft.an) raiseHint('lager.nur_buchung', null)
      if (n.kategorie_id && n.kategorie_id !== o.kategorie_id) {
        const k = find('lager_kategorien', n.kategorie_id)
        if (!k || k.project_id !== n.project_id) raiseHint('lager.fremde_kategorie', null)
      }
    },
    afterDelete(b) {
      dropWhere('ausleihen', (a) => a.bestand_id === b.id)
      dropWhere('bestand_buchungen', (a) => a.bestand_id === b.id)
    },
  }

  hooks.kasse = {
    beforeInsert(r) {
      r.user_id = r.user_id ?? state.uid
      if (!(Number(r.betrag_cent) >= 1)) raise('betrag_cent', '23514')
    },
  }

  hooks.profiles = {}
  hooks.lager_kategorien = {
    beforeUpdate(n) {
      if (n.zustaendig_id && !isMember(n.project_id, n.zustaendig_id)) raiseHint('lager.zustaendig_kein_mitglied', null)
    },
  }
}

/** Set while bestand_buchen changes an amount (the real function sets a session flag). */
export const buchungLaeuft = { an: false }
