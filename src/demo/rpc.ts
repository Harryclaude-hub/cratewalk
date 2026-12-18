/* The server functions (Postgres RPCs) of the real backend, rebuilt in JavaScript on top of memdb.
 * Each one gets the named arguments the app sends and returns what PostgREST would return. */
import { kisteBasis, kisteUeberstand2, ueberstandCm } from '../lib/geometrie'
import { aktivitaetSchreiben, buchungLaeuft, geoDaten, groesseStufe, kisteMasse } from './hooks'
import {
  atomic,
  deleteRow,
  find,
  insertRow,
  isAdmin,
  isEditor,
  isMember,
  nowIso,
  pgError,
  PgThrow,
  raise,
  raiseHint,
  rows,
  state,
  updateRow,
  type PgErrorShape,
  type Row,
} from './memdb'

type Args = Record<string, any>
type Fn = (a: Args) => unknown

/* ---------------------------------------------------------------- helpers */

function me(): string {
  if (!state.uid) raise('Nicht angemeldet', '42501')
  return state.uid
}
function needAdmin(): void {
  if (!isAdmin()) raise('Kein Zugriff', '42501', 'cratewalk:admin.kein_zugriff')
}
function needEditor(pid: string): void {
  if (!isEditor(pid)) raise('Keine Berechtigung', '42501', 'cratewalk:lager.kein_zugang')
}
const clone = <T>(v: T): T => structuredClone(v)

/** What the user's search is normalised to: lower case, umlauts and accents folded, spaces collapsed. */
export function suchNormal(s: string): string {
  return String(s ?? '')
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}
function trigrams(s: string): Set<string> {
  const p = `  ${s} `
  const out = new Set<string>()
  for (let i = 0; i + 3 <= p.length; i++) out.add(p.slice(i, i + 3))
  return out
}
function aehnlich(q: string, text: string): number {
  const a = trigrams(q)
  let best = 0
  for (const w of text.split(' ')) {
    const b = trigrams(w)
    let n = 0
    for (const t of a) if (b.has(t)) n++
    best = Math.max(best, n / Math.max(a.size, 1))
  }
  return best
}

/* ------------------------------------------------------------------ admin */

const rpc: Record<string, Fn> = {
  ist_admin: () => !!state.uid && isAdmin(),

  meine_freigabe: () => {
    const uid = me()
    if (isAdmin(uid)) return 'frei'
    return rows('konto_freigaben').find((f) => f.user_id === uid)?.status ?? 'wartet'
  },

  admin_wartende: () => {
    if (!isAdmin()) return 0
    return rows('auth_users').filter((u) => !isAdmin(u.id) && (rows('konto_freigaben').find((f) => f.user_id === u.id)?.status ?? 'wartet') === 'wartet').length
  },

  admin_freigabe_setzen: (a) => {
    needAdmin()
    if (!find('auth_users', a.p_user)) raiseHint('admin.unbekannt', null)
    const f = rows('konto_freigaben').find((x) => x.user_id === a.p_user)
    if (f) updateRow('konto_freigaben', f, { status: a.p_status, geaendert_am: nowIso(), geaendert_von: state.uid })
    else insertRow('konto_freigaben', { user_id: a.p_user, status: a.p_status, geaendert_von: state.uid })
    return null
  },

  admin_admin_setzen: (a) => {
    needAdmin()
    if (a.p_user === state.uid && !a.p_admin) raiseHint('admin.nicht_selbst', null)
    const has = rows('app_admins').find((x) => x.user_id === a.p_user)
    if (a.p_admin && !has) insertRow('app_admins', { user_id: a.p_user })
    if (!a.p_admin && has) {
      if (rows('app_admins').length <= 1) raiseHint('admin.letzter', null)
      deleteRow('app_admins', has)
    }
    return null
  },

  admin_konto_loeschen: (a) => {
    needAdmin()
    if (a.p_user === state.uid) raiseHint('admin.selbst', null)
    let uebergeben = 0
    let geloescht = 0
    atomic(() => {
      for (const m of rows('project_members').filter((x) => x.user_id === a.p_user)) {
        const andere = rows('project_members').filter((x) => x.project_id === m.project_id && x.user_id !== a.p_user)
        deleteRowSafe('project_members', m)
        if (andere.length) {
          const p = find('projects', m.project_id)
          if (p && p.owner_id === a.p_user) {
            p.owner_id = andere[0].user_id
            uebergeben++
          }
        } else geloescht++
      }
      state.tables.auth_users = rows('auth_users').filter((u) => u.id !== a.p_user)
      state.tables.profiles = rows('profiles').filter((u) => u.id !== a.p_user)
    })
    return { uebergeben, geloescht }
  },

  admin_uebersicht: () => {
    needAdmin()
    const nutzer = rows('auth_users').map((u) => {
      const p = find('profiles', u.id)
      const admin = isAdmin(u.id)
      return {
        id: u.id,
        email: u.email,
        name: p?.display_name ?? null,
        erstellt: u.created_at,
        zuletzt: u.last_sign_in_at,
        admin,
        freigabe: admin ? 'frei' : (rows('konto_freigaben').find((f) => f.user_id === u.id)?.status ?? 'wartet'),
        umzuege: rows('project_members')
          .filter((m) => m.user_id === u.id)
          .map((m) => {
            const pr = find('projects', m.project_id) as Row
            const items = rows('items').filter((i) => i.project_id === pr.id)
            return {
              id: pr.id,
              name: pr.name,
              rolle: m.role,
              eigentuemer: pr.owner_id === u.id,
              umzugstag: pr.move_date,
              archiviert: pr.archived,
              erstellt: pr.created_at,
              kisten: items.length,
              angekommen: items.filter((i) => i.status === 'arrived').length,
              grundrisse: rows('grundrisse').filter((g) => g.project_id === pr.id).length,
              raeume: rows('raeume').filter((r) => r.project_id === pr.id).length,
              mitglieder: rows('project_members').filter((x) => x.project_id === pr.id).length,
            }
          }),
      }
    })
    return { nutzer, umzuege: rows('projects').length, kisten: rows('items').length, grundrisse: rows('grundrisse').length }
  },

  admin_nutzer_aktivitaet: () => {
    needAdmin()
    return rows('auth_users').map((u) => {
      const offen = rows('ausleihen').filter((x) => x.user_id === u.id && !x.zurueck_am)
      const drin = rows('lager_zugang').find((z) => z.user_id === u.id && !z.raus_am)
      const admin = isAdmin(u.id)
      const status = rows('konto_freigaben').find((f) => f.user_id === u.id)?.status
      return {
        user_id: u.id,
        email: u.email,
        name: find('profiles', u.id)?.display_name ?? '',
        angelegt_am: u.created_at,
        zuletzt_aktiv: u.last_sign_in_at,
        buchungen: rows('bestand_buchungen').filter((b) => b.user_id === u.id).length,
        offene_ausleihen: offen.length,
        ueberfaellig: offen.filter((x) => x.faellig_am < nowIso()).length,
        drin_in: drin ? (find('projects', drin.project_id)?.name ?? null) : null,
        ist_admin: admin,
        konto_status: admin || status === 'frei' ? 'aktiv' : (status ?? 'wartet'),
      }
    })
  },

  admin_aktivitaet: (a) => {
    needAdmin()
    return rows('aktivitaet')
      .filter((x) => !a.p_user || x.user_id === a.p_user)
      .sort((x, y) => (x.zeit < y.zeit ? 1 : -1))
      .slice(0, Number(a.p_limit ?? 100))
      .map((x) => ({
        zeit: x.zeit,
        user_id: x.user_id,
        email: x.user_id ? (find('auth_users', x.user_id)?.email ?? null) : null,
        lager: x.project_id ? (find('projects', x.project_id)?.name ?? null) : null,
        art: x.art,
        text: x.text,
      }))
  },

  /* ----------------------------------------------------- regions and sites */

  bl_projekt_anlegen: (a) => {
    needAdmin()
    const name = String(a.p_name ?? '').trim()
    if (!name) raiseHint('lager.name', null)
    return clone(insertRow('bl_projekte', { name }))
  },
  bl_projekt_umbenennen: (a) => {
    needAdmin()
    const b = find('bl_projekte', a.p_bl)
    if (!b) raiseHint('lager.unbekannt', null)
    updateRow('bl_projekte', b, { name: String(a.p_name).trim() })
    return null
  },
  bl_projekt_loeschen: (a) => {
    needAdmin()
    if (rows('projects').some((p) => p.bl_projekt_id === a.p_bl)) raiseHint('lager.bl_nicht_leer', null)
    const b = find('bl_projekte', a.p_bl)
    if (b) deleteRow('bl_projekte', b)
    return null
  },
  bl_mitglied_setzen: (a) => {
    needAdmin()
    const alt = rows('bl_mitglieder').find((m) => m.bl_projekt_id === a.p_bl && m.user_id === a.p_user)
    if (a.p_rolle === 'keine') {
      if (alt) deleteRow('bl_mitglieder', alt)
      for (const p of rows('projects').filter((x) => x.bl_projekt_id === a.p_bl)) {
        for (const m of rows('project_members').filter((x) => x.project_id === p.id && x.user_id === a.p_user && x.role !== 'owner')) deleteRow('project_members', m)
      }
      return null
    }
    if (!['editor', 'viewer'].includes(a.p_rolle)) raiseHint('lager.rolle', null)
    if (alt) updateRow('bl_mitglieder', alt, { role: a.p_rolle })
    else insertRow('bl_mitglieder', { bl_projekt_id: a.p_bl, user_id: a.p_user, role: a.p_rolle })
    for (const p of rows('projects').filter((x) => x.bl_projekt_id === a.p_bl)) setzeMitglied(p.id, a.p_user, a.p_rolle)
    return null
  },

  lager_anlegen: (a) => {
    needAdmin()
    if (!find('bl_projekte', a.p_bl)) raiseHint('lager.unbekannt', null)
    const name = String(a.p_name ?? '').trim()
    if (!name) raiseHint('lager.name', null)
    return atomic(() => {
      const p = insertRow('projects', { name, note: String(a.p_notiz ?? '').trim() || null, owner_id: me(), bl_projekt_id: a.p_bl })
      for (const ad of rows('app_admins')) setzeMitglied(p.id, ad.user_id, 'owner')
      for (const m of rows('bl_mitglieder').filter((x) => x.bl_projekt_id === a.p_bl)) setzeMitglied(p.id, m.user_id, m.role)
      ;['Crafts and art', 'Food and snacks', 'Sales stand', 'Sports and games', 'Books and paper', 'Tech and cables'].forEach((n, i) => bereichIntern(p.id, n, (i + 1) * 10))
      return clone(p)
    })
  },
  lager_zugang_setzen: (a) => {
    needAdmin()
    const p = find('projects', a.p_project)
    if (!p) raiseHint('lager.unbekannt', null)
    if (a.p_rolle === 'keine') {
      for (const m of rows('project_members').filter((x) => x.project_id === a.p_project && x.user_id === a.p_user && x.role !== 'owner')) deleteRow('project_members', m)
      return null
    }
    if (!['editor', 'viewer'].includes(a.p_rolle)) raiseHint('lager.rolle', null)
    setzeMitglied(a.p_project, a.p_user, a.p_rolle)
    if (p.bl_projekt_id && !rows('bl_mitglieder').some((m) => m.bl_projekt_id === p.bl_projekt_id && m.user_id === a.p_user)) {
      insertRow('bl_mitglieder', { bl_projekt_id: p.bl_projekt_id, user_id: a.p_user, role: a.p_rolle })
    }
    return null
  },
  lager_zustaendig_setzen: (a) => {
    needAdmin()
    const p = find('projects', a.p_project)
    if (!p) raiseHint('lager.unbekannt', null)
    if (a.p_user && !isMember(a.p_project, a.p_user)) raiseHint('lager.zustaendig_kein_mitglied', null)
    updateRow('projects', p, { zustaendig_id: a.p_user ?? null })
    return null
  },

  /* ------------------------------------------------------ doors and stock */

  lager_betreten: (a) => {
    const uid = me()
    if (!isMember(a.p_project)) raiseHint('lager.kein_zugang', null, '42501')
    let z = rows('lager_zugang').find((x) => x.project_id === a.p_project && x.user_id === uid && !x.raus_am)
    if (!z) {
      z = insertRow('lager_zugang', { project_id: a.p_project, user_id: uid, rein_am: nowIso() })
      aktivitaetSchreiben(a.p_project, 'betreten', 'entered the warehouse')
    }
    return clone(z)
  },
  lager_verlassen: (a) => {
    const uid = me()
    const z = rows('lager_zugang').find((x) => x.project_id === a.p_project && x.user_id === uid && !x.raus_am)
    if (!z) raiseHint('lager.nicht_drin', null)
    updateRow('lager_zugang', z, { raus_am: nowIso() })
    aktivitaetSchreiben(a.p_project, 'verlassen', 'left the warehouse')
    return clone(z)
  },

  bestand_buchen: (a) => {
    const uid = me()
    if (!['entnahme', 'ausleihe', 'zugang', 'korrektur'].includes(a.p_art)) raiseHint('lager.art', null)
    const menge = Math.round(Number(a.p_menge) * 100) / 100
    if (!Number.isFinite(menge) || menge > 1_000_000_000) raiseHint('lager.menge', null)
    const b = find('bestand', a.p_bestand)
    if (!b) raise('Bestand unbekannt', 'P0002', 'cratewalk:lager.unbekannt')
    needEditor(b.project_id)
    if (a.p_art === 'korrektur') {
      if (menge < 0) raiseHint('lager.menge', null)
    } else {
      if (menge <= 0) raiseHint('lager.menge', null)
      const drin = rows('lager_zugang').some((x) => x.project_id === b.project_id && x.user_id === uid && !x.raus_am)
      if (!drin && !isAdmin(uid)) raise('Erst am Tuer eintragen', '42501', 'cratewalk:lager.nicht_eingetragen')
    }
    if (a.p_art === 'ausleihe' && (!a.p_faellig || new Date(a.p_faellig).getTime() <= Date.now() - 60_000)) raiseHint('lager.termin', null)
    let neu: number
    if (a.p_art === 'entnahme' || a.p_art === 'ausleihe') {
      if (menge > Number(b.menge)) raiseHint('lager.zu_wenig', { n: Number(b.menge), einheit: b.einheit })
      neu = Number(b.menge) - menge
    } else if (a.p_art === 'zugang') neu = Number(b.menge) + menge
    else neu = menge
    const spende = a.p_art === 'entnahme' && a.p_spende === true
    return atomic(() => {
      buchungLaeuft.an = true
      try {
        const knapp = Number(b.mindestmenge) > 0 && neu <= Number(b.mindestmenge)
        updateRow('bestand', b, { menge: neu, knapp_seit: knapp ? (b.knapp_seit ?? nowIso()) : null })
      } finally {
        buchungLaeuft.an = false
      }
      const notiz = a.p_notiz ? String(a.p_notiz).slice(0, 200) : null
      insertRow('bestand_buchungen', { project_id: b.project_id, bestand_id: b.id, user_id: uid, art: a.p_art, menge, rest: neu, notiz, preis_cent: a.p_art === 'entnahme' ? b.preis_cent : null, spende })
      if (a.p_art === 'ausleihe') insertRow('ausleihen', { project_id: b.project_id, bestand_id: b.id, user_id: uid, menge, faellig_am: a.p_faellig, notiz })
      const text = `${menge} ${b.einheit} ${b.name}${a.p_art === 'zugang' ? ' added' : a.p_art === 'korrektur' ? ' counted' : ''}${spende ? ' (donation)' : ''}`
      aktivitaetSchreiben(b.project_id, a.p_art, text)
      return clone(b)
    })
  },

  ausleihe_zurueck: (a) => {
    const uid = me()
    const l = find('ausleihen', a.p_ausleihe)
    if (!l || l.zurueck_am) raiseHint('lager.unbekannt', null)
    needEditor(l.project_id)
    const b = find('bestand', l.bestand_id)
    atomic(() => {
      updateRow('ausleihen', l, { zurueck_am: nowIso() })
      if (b) {
        buchungLaeuft.an = true
        try {
          const neu = Number(b.menge) + Number(l.menge)
          updateRow('bestand', b, { menge: neu, knapp_seit: Number(b.mindestmenge) > 0 && neu <= Number(b.mindestmenge) ? b.knapp_seit : null })
        } finally {
          buchungLaeuft.an = false
        }
        insertRow('bestand_buchungen', { project_id: l.project_id, bestand_id: l.bestand_id, user_id: uid, art: 'zugang', menge: l.menge, rest: b.menge, notiz: 'returned' })
        aktivitaetSchreiben(l.project_id, 'rueckgabe', `${l.menge} ${b.einheit} ${b.name} returned`)
      }
    })
    return null
  },

  bestand_entfernen: (a) => {
    const b = find('bestand', a.p_bestand)
    if (!b) return null
    needEditor(b.project_id)
    if (rows('ausleihen').some((x) => x.bestand_id === b.id && !x.zurueck_am)) raiseHint('lager.noch_ausgeliehen', null)
    deleteRow('bestand', b)
    return null
  },

  bereich_anlegen: (a) => {
    needEditor(a.p_project)
    const name = String(a.p_name ?? '').trim()
    if (!name || name.length > 40) raiseHint('lager.name', null)
    const max = Math.max(0, ...rows('lager_kategorien').filter((k) => k.project_id === a.p_project).map((k) => Number(k.sort)))
    return bereichIntern(a.p_project, name, max + 10)
  },
  bereich_umbenennen: (a) => {
    const k = find('lager_kategorien', a.p_bereich)
    if (!k) raiseHint('lager.kein_zugang', null, '42501')
    needEditor(k.project_id)
    updateRow('lager_kategorien', k, { name: String(a.p_name).trim() })
    const t = find('tags', k.tag_id)
    if (t) updateRow('tags', t, { name: String(a.p_name).trim() })
    return null
  },
  bereich_loeschen: (a) => {
    const k = find('lager_kategorien', a.p_bereich)
    if (!k) raiseHint('lager.kein_zugang', null, '42501')
    needEditor(k.project_id)
    if (rows('bestand').some((b) => b.kategorie_id === k.id) || (k.tag_id && rows('items').some((i) => i.room_id === k.tag_id))) raiseHint('lager.bereich_nicht_leer', null)
    deleteRow('lager_kategorien', k)
    const t = find('tags', k.tag_id)
    if (t) deleteRow('tags', t)
    return null
  },

  meine_hinweise: () => {
    const uid = me()
    const jetzt = nowIso()
    const bald = new Date(Date.now() + 24 * 3600 * 1000).toISOString()
    const out: Array<{ project_id: string; lager: string; art: string; anzahl: number }> = []
    const add = (pid: string, art: string, anzahl: number) => {
      if (anzahl > 0) out.push({ project_id: pid, lager: find('projects', pid)?.name, art, anzahl })
    }
    for (const p of rows('projects').filter((x) => isMember(x.id))) {
      const meine = rows('ausleihen').filter((x) => x.project_id === p.id && x.user_id === uid && !x.zurueck_am)
      add(p.id, 'ueberfaellig', meine.filter((x) => x.faellig_am < jetzt).length)
      add(p.id, 'bald', meine.filter((x) => x.faellig_am >= jetzt && x.faellig_am < bald).length)
      add(p.id, 'knapp', rows('bestand').filter((b) => b.project_id === p.id && b.knapp_seit).length)
      const fremd = rows('ausleihen').filter((x) => {
        if (x.project_id !== p.id || x.zurueck_am || x.faellig_am >= jetzt || x.user_id === uid) return false
        const b = find('bestand', x.bestand_id)
        const k = b?.kategorie_id ? find('lager_kategorien', b.kategorie_id) : undefined
        return (k?.zustaendig_id ?? p.zustaendig_id) === uid
      })
      add(p.id, 'offen_andere', fremd.length)
    }
    return out
  },

  /* --------------------------------------------------------- box sizes */

  eigene_groesse_folgen: (a) => {
    const stufe = groesseStufe(a.p_laenge, a.p_breite, a.p_hoehe)
    const items = rows('items').filter((i) => i.eigene_groesse_id === a.p_id)
    return {
      kisten: items.filter((i) => i.kind !== 'furniture').length,
      moebel: items.filter((i) => i.kind === 'furniture').length,
      stufe_neu: stufe,
      neue_nummer: items.filter((i) => i.size !== stufe).length,
    }
  },

  /* ------------------------------------------------------- floor plans */

  grundriss_sicherstellen: (a) => {
    const g = rows('grundrisse').filter((x) => x.project_id === a.p_project).sort((x, y) => x.sort - y.sort || (x.created_at < y.created_at ? -1 : 1))[0]
    if (g || !isEditor(a.p_project)) return g?.id ?? null
    return insertRow('grundrisse', { project_id: a.p_project, name: String(a.p_name ?? '').trim() || 'New floor plan', sort: 0 }).id
  },

  grundriss_kisten_zahl: (a) => {
    const rid = new Set(rows('raeume').filter((r) => r.grundriss_id === a.p_grundriss).map((r) => r.id))
    return rows('items').filter((i) => i.platz_raum_id && rid.has(i.platz_raum_id)).length
  },

  grundriss_laden: (a) => grundrissLaden(a.p_grundriss, a.p_raum ?? null),

  kiste_lage: (a) => kisteLage(a.p_item),

  platz_setzen: (a) => {
    const i = find('items', a.p_item)
    if (!i) raiseHint('grundriss.keine_rechte', null, '42501')
    needEditor(i.project_id)
    if (a.p_drehung == null || ![0, 90].includes(Number(a.p_drehung))) raiseHint('grundriss.drehung', null)
    return atomic(() => {
      updateRow('items', i, {
        platz_raum_id: a.p_raum,
        platz_x: a.p_x,
        platz_y: a.p_y,
        platz_drehung: Number(a.p_drehung),
        unterlage_art: a.p_unterlage ?? 'boden',
        unterlage_item_id: a.p_unterlage_item ?? null,
        unterlage_objekt_id: a.p_unterlage_objekt ?? null,
        fach_ebene: a.p_ebene ?? null,
        fach_spalte: a.p_spalte ?? null,
      })
      return kisteLage(i.id)
    })
  },
  platz_raeumen: (a) => {
    const i = find('items', a.p_item)
    if (!i) raiseHint('grundriss.keine_rechte', null, '42501')
    needEditor(i.project_id)
    updateRow('items', i, { platz_raum_id: null })
    return null
  },

  grundriss_speichern: (a) => grundrissSpeichern(a.p_grundriss, Number(a.p_version), a.p_aenderung ?? {}),

  /* -------------------------------------------------------------- search */

  inhalt_suchen: (a) => {
    me()
    const q = suchNormal(a.p_q)
    if (q.length < 2) return []
    const out: Array<Row & { treffer: number }> = []
    for (const c of rows('item_contents')) {
      const i = find('items', c.item_id)
      if (!i || !isMember(i.project_id)) continue
      const such = suchNormal(`${c.text} ${(c.suchwoerter ?? []).join(' ')}`)
      let score: number
      if (such === q) score = 1
      else if ((' ' + such + ' ').includes(' ' + q + ' ')) score = 0.95
      else if ((' ' + such).includes(' ' + q)) score = 0.9
      else if (such.includes(q)) score = 0.8
      else {
        const s = aehnlich(q, such)
        if (s < 0.45) continue
        score = Math.min(s, 0.79)
      }
      out.push({ ...suchZeile(c, i), treffer: score })
    }
    out.sort((x, y) => y.treffer - x.treffer || String(x.inhalt).length - String(y.inhalt).length || String(x.inhalt).localeCompare(String(y.inhalt)))
    return out.slice(0, Math.min(Math.max(Number(a.p_max ?? 60), 1), 200))
  },

  /* ---------------------------------------------------- profile, devices */

  meine_sitzungen: () => {
    const uid = me()
    return rows('sitzungen')
      .filter((s) => s.user_id === uid)
      .map((s) => ({ id: s.id, angemeldet_seit: s.angemeldet_seit, zuletzt_aktiv: s.zuletzt_aktiv, geraet: s.geraet, ip: null, aktuell: s.aktuell === true }))
  },
  sitzung_beenden: (a) => {
    const s = rows('sitzungen').find((x) => x.id === a.p_id && x.user_id === state.uid && !x.aktuell)
    if (s) deleteRow('sitzungen', s)
    return null
  },
  andere_sitzungen_beenden: () => {
    const weg = rows('sitzungen').filter((x) => x.user_id === state.uid && !x.aktuell)
    for (const s of weg) deleteRow('sitzungen', s)
    return weg.length
  },

  kalender_link: () => kalenderZeichen(false),
  kalender_erneuern: () => kalenderZeichen(true),
  kalender_trennen: () => {
    const k = rows('kalender_abo').find((x) => x.user_id === state.uid)
    if (k) deleteRow('kalender_abo', k)
    return null
  },

  /* The photo recognition service is not part of the browser demo. */
  bild_lesen_rest: () => [{ rest_projekt: 0, rest_nutzer: 0 }],
}

function kalenderZeichen(neu: boolean): string {
  const uid = me()
  const k = rows('kalender_abo').find((x) => x.user_id === uid)
  const z = 'demo' + Math.random().toString(36).slice(2, 14)
  if (k && !neu) return k.zeichen
  if (k) updateRow('kalender_abo', k, { zeichen: z })
  else insertRow('kalender_abo', { user_id: uid, zeichen: z })
  return z
}

function deleteRowSafe(table: string, r: Row): void {
  state.tables[table] = rows(table).filter((x) => x !== r)
}

function setzeMitglied(pid: string, uid: string, role: string): void {
  const m = rows('project_members').find((x) => x.project_id === pid && x.user_id === uid)
  if (m) {
    if (m.role !== 'owner') updateRow('project_members', m, { role })
  } else insertRow('project_members', { project_id: pid, user_id: uid, role })
}

function bereichIntern(pid: string, name: string, sort: number): string {
  let kurz = name.replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase() || 'B'
  const basis = kurz
  let n = 1
  while (rows('tags').some((t) => t.project_id === pid && String(t.short).toUpperCase() === kurz)) {
    n++
    kurz = basis + n
  }
  const tag = insertRow('tags', { project_id: pid, kind: 'room', name, short: kurz, color: '#2563EB', sort })
  return insertRow('lager_kategorien', { project_id: pid, name, sort, tag_id: tag.id }).id
}

/* ---------------------------------------------------------- floor plan read */

function basisVon(i: Row, daten: ReturnType<typeof geoDaten>) {
  const k = daten.kisten.find((x) => x.id === i.id)
  return k ? kisteBasis(k, daten) : null
}

function grundrissLaden(gid: string, raumId: string | null): unknown {
  const g = find('grundrisse', gid)
  if (!g) return null
  const sichtbar = (r: Row) => r.grundriss_id === g.id && (!raumId || r.id === raumId)
  const raeume = rows('raeume').filter(sichtbar).sort((x, y) => x.sort - y.sort || (x.created_at < y.created_at ? -1 : 1))
  const rid = new Set(raeume.map((r) => r.id))
  const daten = geoDaten(g.project_id)
  const kisten = rows('items')
    .filter((i) => i.platz_raum_id && rid.has(i.platz_raum_id))
    .map((i) => {
      const m = kisteMasse(i)
      const b = basisVon(i, daten)
      const t = i.room_id ? find('tags', i.room_id) : undefined
      const o = i.unterlage_art === 'fach' ? find('objekte', i.unterlage_objekt_id) : undefined
      const u2 = o ? kisteUeberstand2(o as never, i.platz_x, i.platz_y, { drehung: Number(i.platz_drehung ?? 0), laenge: m.l, breite: m.b }) : 0
      return {
        id: i.id, code: i.code, prefix: i.prefix, size: i.size, seq: i.seq, kind: i.kind, status: i.status, title: i.title,
        room_id: i.room_id, room_color: t?.color ?? null, mark_color: i.mark_color,
        eigene_groesse_name: i.eigene_groesse_id ? (find('eigene_groessen', i.eigene_groesse_id)?.name ?? null) : null,
        platz_raum_id: i.platz_raum_id, platz_x: i.platz_x, platz_y: i.platz_y, platz_drehung: i.platz_drehung ?? 0,
        unterlage_art: i.unterlage_art, unterlage_item_id: i.unterlage_item_id, unterlage_objekt_id: i.unterlage_objekt_id,
        fach_ebene: i.fach_ebene, fach_spalte: i.fach_spalte,
        laenge_cm: m.l, breite_cm: m.b, hoehe_cm: m.h,
        unten_cm: b?.unten_cm ?? 0, oben_cm: (b?.unten_cm ?? 0) + m.h, grenze_cm: b?.grenze_cm ?? 250,
        wurzel_art: b?.wurzel_art ?? 'boden', nr: (b?.tiefe ?? 0) + 1,
        ueberstand_cm: ueberstandCm(u2), fuellstand: i.fuellstand,
        _tiefe: b?.tiefe ?? 0,
      }
    })
    .sort((x, y) => x._tiefe - y._tiefe || String(x.code).localeCompare(String(y.code)))
    .map(({ _tiefe, ...rest }) => (void _tiefe, rest))
  return clone({
    grundriss: g,
    raeume: raeume.map((r) => {
      const t = r.tag_id ? find('tags', r.tag_id) : undefined
      return { ...r, tag_name: t?.name ?? null, tag_short: t?.short ?? null, tag_color: t?.color ?? null }
    }),
    oeffnungen: rows('oeffnungen').filter((o) => rid.has(o.raum_id)).sort((x, y) => (x.raum_id + x.kante).localeCompare(y.raum_id + y.kante) || x.abstand_cm - y.abstand_cm),
    objekte: rows('objekte').filter((o) => rid.has(o.raum_id)).map((o) => {
      const it = o.item_id ? find('items', o.item_id) : undefined
      return { ...o, item_code: it?.code ?? null, item_title: it?.title ?? null }
    }),
    kisten,
  })
}

function kisteLage(itemId: string): unknown {
  const i = find('items', itemId)
  if (!i) return null
  const nameDe = (r: Row) => ((String(r.name ?? '').trim() || find('tags', r.tag_id)?.name) ?? '')
  if (i.kind === 'furniture') {
    const o = rows('objekte').find((x) => x.item_id === i.id)
    if (!o) return null
    const r = find('raeume', o.raum_id) as Row
    const g = find('grundrisse', r.grundriss_id) as Row
    return { art: 'moebel', grundriss: { id: g.id, name: g.name }, raum: { id: r.id, name: nameDe(r), tag_id: r.tag_id }, objekt: { id: o.id, name: o.name, art: o.art }, unten_cm: 0, oben_cm: o.hoehe_cm, fuellstand: i.fuellstand }
  }
  if (!i.platz_raum_id) return null
  const r = find('raeume', i.platz_raum_id) as Row
  const g = find('grundrisse', r.grundriss_id) as Row
  const m = kisteMasse(i)
  const daten = geoDaten(i.project_id)
  const b = basisVon(i, daten)
  const u = i.unterlage_art === 'kiste' ? find('items', i.unterlage_item_id) : undefined
  const o = i.unterlage_art === 'objekt' || i.unterlage_art === 'fach' ? find('objekte', i.unterlage_objekt_id) : undefined
  const u2 = i.unterlage_art === 'fach' && o ? kisteUeberstand2(o as never, i.platz_x, i.platz_y, { drehung: Number(i.platz_drehung ?? 0), laenge: m.l, breite: m.b }) : 0
  return {
    art: 'kiste',
    grundriss: { id: g.id, name: g.name },
    raum: { id: r.id, name: nameDe(r), tag_id: r.tag_id },
    platz_x: i.platz_x, platz_y: i.platz_y, drehung: i.platz_drehung ?? 0,
    unterlage_art: i.unterlage_art, unterlage_item_id: i.unterlage_item_id, unterlage_code: u?.code ?? null,
    objekt: o ? { id: o.id, name: o.name, art: o.art } : null,
    fach_ebene: i.fach_ebene, fach_spalte: i.fach_spalte,
    laenge_cm: m.l, breite_cm: m.b, hoehe_cm: m.h,
    unten_cm: b?.unten_cm ?? 0, oben_cm: (b?.unten_cm ?? 0) + m.h, grenze_cm: b?.grenze_cm ?? 250,
    nr: (b?.tiefe ?? 0) + 1,
    ueberstand_cm: ueberstandCm(u2),
    fuellstand: i.fuellstand,
    auf_ihr: rows('items').filter((c) => c.unterlage_item_id === i.id).map((c) => c.code).sort(),
  }
}

function suchZeile(c: Row, i: Row): Row {
  const p = find('projects', i.project_id) as Row
  const t = i.room_id ? find('tags', i.room_id) : undefined
  const mo = i.kind === 'furniture' ? rows('objekte').find((x) => x.item_id === i.id) : undefined
  const r = find('raeume', i.platz_raum_id ?? mo?.raum_id)
  const gr = r ? find('grundrisse', r.grundriss_id) : undefined
  const uo = i.unterlage_objekt_id ? find('objekte', i.unterlage_objekt_id) : undefined
  const ui = i.unterlage_item_id ? find('items', i.unterlage_item_id) : undefined
  const o = uo ?? mo
  const m = kisteMasse(i)
  const b = i.platz_raum_id ? basisVon(i, geoDaten(i.project_id)) : null
  const foto = c.photo_id ? find('item_photos', c.photo_id) : undefined
  return {
    content_id: c.id, inhalt: c.text, menge: c.qty, schicht: c.schicht, photo_id: c.photo_id, foto_pfad: foto?.path ?? null,
    box_x0: c.box_x0, box_y0: c.box_y0, box_x1: c.box_x1, box_y1: c.box_y1, punkt_x: c.punkt_x, punkt_y: c.punkt_y,
    ausschnitt_pfad: c.ausschnitt_pfad, bestaetigt: c.bestaetigt,
    item_id: i.id, item_code: i.code, item_kind: i.kind, item_title: i.title, item_status: i.status,
    project_id: p.id, project_name: p.name,
    room_id: t?.id ?? null, room_name: t?.name ?? null, room_color: t?.color ?? null,
    grundriss_id: gr?.id ?? null, grundriss_name: gr?.name ?? null,
    raum_id: r?.id ?? null, raum_name: r ? ((String(r.name ?? '').trim() || find('tags', r.tag_id)?.name) ?? null) : null,
    unterlage_art: mo ? 'moebel' : (i.unterlage_art ?? null),
    unterlage_code: ui?.code ?? null,
    objekt_id: o?.id ?? null, objekt_name: o?.name ?? null, objekt_art: o?.art ?? null, objekt_spalten: o?.spalten ?? null,
    fach_ebene: i.fach_ebene, fach_spalte: i.fach_spalte,
    platz_x: i.platz_x, platz_y: i.platz_y,
    stapel_nr: i.platz_raum_id && b ? b.tiefe + 1 : null,
    hoehe_von: mo ? 0 : (b?.unten_cm ?? null),
    hoehe_bis: mo ? mo.hoehe_cm : b ? b.unten_cm + m.h : null,
    item_fuellstand: i.fuellstand,
  }
}

/* ------------------------------------------------------ floor plan writing */

const FLAT = (v: unknown): number[] => (Array.isArray(v) ? v.map(Number) : [])

function grundrissSpeichern(gid: string, version: number, a: Args): unknown {
  const g = find('grundrisse', gid)
  if (!g) raiseHint('grundriss.grundriss_fehlt', null)
  needEditor(g.project_id)
  if (!isAdmin()) raiseHint('grundriss.nur_admin', null, '42501')
  if (g.version !== version) raiseHint('grundriss.veraltet', { version: g.version })
  const meine = (rid: string) => rows('raeume').some((r) => r.id === rid && r.grundriss_id === gid)
  const neueRaeume = new Set<string>((a.raeume ?? []).map((r: Row) => r.id))
  for (const el of [...(a.objekte ?? []), ...(a.oeffnungen ?? [])] as Row[]) {
    if (!meine(el.raum_id) && !neueRaeume.has(el.raum_id)) raiseHint('grundriss.fremde_id', null)
  }
  return atomic(() => {
    const beruehrt = new Set<string>()
    for (const id of (a.oeffnungen_loeschen ?? []) as string[]) {
      const o = find('oeffnungen', id)
      if (o && meine(o.raum_id)) deleteRow('oeffnungen', o)
    }
    for (const id of (a.objekte_loeschen ?? []) as string[]) {
      const o = find('objekte', id)
      if (o && meine(o.raum_id)) {
        beruehrt.add(o.raum_id)
        deleteRow('objekte', o)
      }
    }
    for (const id of (a.raeume_loeschen ?? []) as string[]) {
      const r = find('raeume', id)
      if (r && r.grundriss_id === gid) r.tag_id = null
    }
    for (const e of (a.raeume ?? []) as Row[]) {
      const punkte = FLAT(e.punkte)
      if (punkte.length < 6 || punkte.length % 2) raiseHint('grundriss.raum_punkte', null)
      const feld = {
        tag_id: e.tag_id || null, name: e.name ?? '', art: e.art ?? 'innen', punkte, hoehe_cm: e.hoehe_cm ?? 250,
        bodenfarbe: e.bodenfarbe || null, wandfarben: Array.isArray(e.wandfarben) ? e.wandfarben : null, sort: e.sort ?? 0,
      }
      if (feld.tag_id && rows('raeume').some((r) => r.id !== e.id && r.grundriss_id === gid && r.tag_id === feld.tag_id && !(a.raeume_loeschen ?? []).includes(r.id))) {
        raiseHint('grundriss.zimmer_doppelt', { name: find('tags', feld.tag_id)?.name ?? '' })
      }
      const alt = e.id ? find('raeume', e.id) : undefined
      if (alt) {
        if (alt.grundriss_id !== gid) raiseHint('grundriss.fremde_id', null)
        updateRow('raeume', alt, feld)
        beruehrt.add(alt.id)
      } else beruehrt.add(insertRow('raeume', { id: e.id, grundriss_id: gid, project_id: g.project_id, ...feld }).id)
    }
    for (const e of (a.umhaengen ?? []) as Row[]) {
      if (!meine(e.von_raum_id) || !meine(e.nach_raum_id) || e.von_raum_id === e.nach_raum_id) raiseHint('grundriss.fremde_id', null)
      for (const o of rows('objekte').filter((x) => x.raum_id === e.von_raum_id)) o.raum_id = e.nach_raum_id
      for (const i of rows('items').filter((x) => x.platz_raum_id === e.von_raum_id)) i.platz_raum_id = e.nach_raum_id
      beruehrt.add(e.nach_raum_id)
    }
    for (const e of (a.verschieben ?? []) as Row[]) {
      const r = find('raeume', e.raum_id)
      if (!r || r.grundriss_id !== gid) raiseHint('grundriss.fremde_id', null)
      const dx = Number(e.dx)
      const dy = Number(e.dy)
      r.punkte = FLAT(r.punkte).map((v, n) => v + (n % 2 === 0 ? dx : dy))
      for (const o of rows('objekte').filter((x) => x.raum_id === r.id)) {
        o.x += dx
        o.y += dy
      }
      for (const i of rows('items').filter((x) => x.platz_raum_id === r.id && x.unterlage_art === 'boden')) {
        i.platz_x += dx
        i.platz_y += dy
      }
      for (const i of rows('items').filter((x) => x.platz_raum_id === r.id && x.unterlage_art !== 'boden' && x.unterlage_art !== 'kiste')) {
        i.platz_x += dx
        i.platz_y += dy
      }
      for (const i of rows('items').filter((x) => x.platz_raum_id === r.id && x.unterlage_art === 'kiste')) {
        i.platz_x += dx
        i.platz_y += dy
      }
      beruehrt.add(r.id)
    }
    for (const e of (a.objekte ?? []) as Row[]) {
      const feld = {
        raum_id: e.raum_id, art: e.art, name: e.name ?? '', x: e.x, y: e.y, breite_cm: e.breite_cm, tiefe_cm: e.tiefe_cm, hoehe_cm: e.hoehe_cm,
        drehung: e.drehung ?? 0, form: e.form ?? 'rechteck', ausschnitt_breite_cm: e.ausschnitt_breite_cm ?? null,
        ausschnitt_tiefe_cm: e.ausschnitt_tiefe_cm ?? null, ausschnitt_ecke: e.ausschnitt_ecke || null,
        brett_cm: Array.isArray(e.brett_cm) ? e.brett_cm : null, spalten: e.spalten ?? 1, farbe: e.farbe || null, item_id: e.item_id || null,
        boden_cm: e.boden_cm ?? 0, link: e.link ?? null, preis_cent: e.preis_cent ?? null, material: e.material ?? null,
      }
      if (feld.item_id && rows('objekte').some((o) => o.id !== e.id && o.item_id === feld.item_id)) raiseHint('grundriss.moebel_schon_verknuepft', null)
      const alt = e.id ? find('objekte', e.id) : undefined
      if (alt) {
        updateRow('objekte', alt, feld)
        moveGetragenes(alt)
      } else insertRow('objekte', { id: e.id, project_id: g.project_id, ...feld })
      beruehrt.add(e.raum_id)
    }
    for (const e of (a.zuordnen ?? []) as Row[]) {
      if (!meine(e.von_raum_id) || !meine(e.nach_raum_id)) raiseHint('grundriss.fremde_id', null)
      beruehrt.add(e.von_raum_id)
      beruehrt.add(e.nach_raum_id)
    }
    for (const e of (a.oeffnungen ?? []) as Row[]) {
      const feld = {
        raum_id: e.raum_id, art: e.art, kante: e.kante, abstand_cm: e.abstand_cm, breite_cm: e.breite_cm, hoehe_cm: e.hoehe_cm,
        bruestung_cm: e.bruestung_cm ?? 0, anschlag: e.anschlag ?? 'links', aufschlag: e.aufschlag ?? 'innen',
      }
      const alt = e.id ? find('oeffnungen', e.id) : undefined
      if (alt) updateRow('oeffnungen', alt, feld)
      else insertRow('oeffnungen', { id: e.id, project_id: g.project_id, ...feld })
      beruehrt.add(e.raum_id)
    }
    for (const id of (a.raeume_loeschen ?? []) as string[]) {
      const r = find('raeume', id)
      if (r && r.grundriss_id === gid) deleteRow('raeume', r)
    }
    g.version += 1
    for (const rid of beruehrt) {
      const r = find('raeume', rid)
      if (r) raumPruefen(r)
    }
    return { version: g.version, daten: grundrissLaden(gid, null) }
  })
}

/** What stands on a piece of furniture moves with it when the furniture moves. */
function moveGetragenes(_o: Row): void {
  /* Boxes on shelves keep their world position; the demo does not follow shelves around. */
  void _o
}

function raumPruefen(r: Row): void {
  const p = FLAT(r.punkte)
  if (p.length < 6 || p.length % 2) raiseHint('grundriss.raum_punkte', null)
  const daten = geoDaten(r.project_id)
  for (const o of rows('objekte').filter((x) => x.raum_id === r.id)) {
    if (o.hoehe_cm > r.hoehe_cm + 100) raiseHint('grundriss.objekt_zu_hoch', { name: o.name })
  }
  void daten
}

export function callRpc(name: string, args: Args): { data: unknown; error: PgErrorShape | null } {
  const fn = rpc[name]
  if (!fn) return { data: null, error: pgError(`${name} is not part of the browser demo`, 'DEMO') }
  try {
    return { data: atomic(() => fn(args)), error: null }
  } catch (e) {
    if (e instanceof PgThrow) return { data: null, error: e.shape }
    return { data: null, error: pgError(String((e as Error)?.message ?? e)) }
  }
}
