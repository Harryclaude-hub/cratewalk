/* Invented demo data: two regions, three sites, a warehouse floor plan with shelves and boxes,
 * an apartment floor plan with furniture, stock, loans and a bit of history. Nothing here is real. */
import { find, insertRow, nowIso, rows, state, type Row } from './memdb'
import { geoDaten } from './hooks'
import { callRpc } from './rpc'

export const DEMO_PASSWORD = 'demo'

export const DEMO_USERS = [
  { id: '00000000-0000-4000-8000-0000000000a1', login: 'dana', name: 'Dana Admin', role: 'admin' },
  { id: '00000000-0000-4000-8000-0000000000b2', login: 'mika', name: 'Mika Member', role: 'member' },
  { id: '00000000-0000-4000-8000-0000000000c3', login: 'sam', name: 'Sam Waiting', role: 'waiting' },
] as const

const DAY = 24 * 3600 * 1000
const ago = (days: number, hours = 0): string => new Date(Date.now() - days * DAY - hours * 3600 * 1000).toISOString()
const ahead = (days: number): string => new Date(Date.now() + days * DAY).toISOString()

/** Standard box sizes 1 to 10 (litres and outer size in cm). */
const KISTEN_GROESSEN = [
  [1, 15.0, 16.9, 40, 30, 17],
  [2, 19.0, 20.6, 40, 30, 22],
  [3, 22.4, 25.0, 39, 28, 28],
  [4, 28.0, 31.5, 40, 30, 32],
  [5, 35.5, 38.8, 44, 33, 31],
  [6, 42.5, 47.5, 41, 33, 34],
  [7, 53.0, 59.6, 63, 29, 33],
  [8, 67.0, 73.2, 60, 33, 34],
  [9, 80.0, 89.4, 66, 36, 40],
  [10, 100.0, null, 58, 38, 44],
] as const

interface Kiste {
  titel: string
  kat: number
  groesse: number
  inhalt: string[]
  status?: 'open' | 'transit' | 'arrived'
}

const WAREHOUSE_BOXES: Kiste[] = [
  { titel: 'Paper cups and plates', kat: 0, groesse: 8, inhalt: ['400 paper cups', '250 paper plates', '1 box napkins'] },
  { titel: 'Coloured paper and glue', kat: 0, groesse: 5, inhalt: ['800 sheets coloured paper A4', '24 glue sticks', '15 kids scissors'] },
  { titel: 'Markers and colouring books', kat: 0, groesse: 4, inhalt: ['30 sets of markers', '60 colouring books', '1 tub glitter (emergency reserve)'] },
  { titel: 'Emergency snack box', kat: 1, groesse: 6, inhalt: ['40 packs dried dates', '20 packs almonds', '1 note: do not open before noon'] },
  { titel: 'Gummy bears and biscuits', kat: 1, groesse: 5, inhalt: ['100 bags gummy bears', '60 packs biscuits'] },
  { titel: 'Water and tea', kat: 1, groesse: 9, inhalt: ['55 bottles water 0.5 l', '400 tea bags', '2 packs sugar', '1 tin secret tea stash (admin)'] },
  { titel: 'Cake stands and price tags', kat: 2, groesse: 6, inhalt: ['4 cake stands', '200 price tags', '1 cash box (empty, really)'] },
  { titel: 'Sales aprons', kat: 2, groesse: 3, inhalt: ['12 aprons', '12 name badges'] },
  { titel: 'Balls and skipping ropes', kat: 3, groesse: 9, inhalt: ['8 footballs', '12 skipping ropes', '3 cone sets'] },
  { titel: 'Bibs and whistles', kat: 3, groesse: 7, inhalt: ['20 bibs blue', '20 bibs white', '1 whistle (ask first)'] },
  { titel: 'Children books part 1', kat: 4, groesse: 8, inhalt: ['40 children books', '10 story books about animals'] },
  { titel: 'Children books part 2', kat: 4, groesse: 8, inhalt: ['40 children books', '6 book stands', '5 bookmarks (one book claims to know them)'] },
  { titel: 'Projector and cables', kat: 5, groesse: 7, inhalt: ['1 projector (also shows Monday morning faces)', '10 extension cords', '1 remote (batteries always missing)'] },
  { titel: 'Microphone set', kat: 5, groesse: 4, inhalt: ['2 microphones', '2 stands', '1 cable drum'] },
  { titel: 'The box without a name', kat: 0, groesse: 2, inhalt: ['1 sock (left)', '1 sock (left, other colour)', '1 cardboard unicorn (look only)'] },
  { titel: 'Box 42: the answer to everything', kat: 4, groesse: 3, inhalt: ['1 towel', '1 book: The Hitchhiker\'s Guide to the Galaxy', '1 biscuit (disguised as a fish)'] },
  { titel: 'First aid', kat: 5, groesse: 2, inhalt: ['1 first aid kit', '20 plasters with dinosaurs'] },
  { titel: 'Yoga mats', kat: 3, groesse: 10, inhalt: ['30 yoga mats (clean, stack A)', '10 spare towels'] },
  { titel: 'Banners and bunting', kat: 2, groesse: 5, inhalt: ['6 banners', '40 m bunting', '1 roll duct tape'] },
  { titel: 'Board games', kat: 3, groesse: 6, inhalt: ['12 board games', '4 card decks', '2 chess sets'] },
]

const BESTAND = [
  ['Paper cups', 0, 400, 'pcs', 100, 'verbrauch', 'Shelf A, board 1', 'produkte/papierbecher.jpg', 10],
  ['Paper plates', 0, 250, 'pcs', 80, 'verbrauch', 'Shelf A, board 1', 'produkte/papierteller.jpg', 12],
  ['Coloured paper A4', 0, 800, 'sheets', 200, 'verbrauch', 'Shelf A, board 2', null, null],
  ['Glue sticks', 0, 5, 'pcs', 6, 'verbrauch', 'Shelf A, board 2', 'produkte/klebestift.jpg', 150],
  ['Glitter (emergency reserve)', 0, 12, 'tubs', 2, 'verbrauch', 'Shelf A, board 3', null, null],
  ['Kids scissors', 0, 15, 'pcs', 0, 'ausleihe', 'Shelf A, board 2', null, null],
  ['Dried dates', 1, 40, 'packs', 10, 'verbrauch', 'Shelf B, board 1', 'produkte/datteln.jpg', 250],
  ['Gummy bears', 1, 100, 'bags', 20, 'verbrauch', 'Shelf B, board 2', 'produkte/fruchtgummi.jpg', 150],
  ['Water bottles 0.5 l', 1, 55, 'bottles', 60, 'verbrauch', 'Shelf B, board 3', 'produkte/wasserflasche.jpg', 120],
  ['Tea bags', 1, 400, 'pcs', 100, 'verbrauch', 'Shelf B, board 3', 'produkte/teebeutel.jpg', 20],
  ['Cake stands', 2, 4, 'pcs', 0, 'ausleihe', 'Shelf C, board 1', 'produkte/kuchenstaender.jpg', null],
  ['Cash box (empty, really)', 2, 1, 'pcs', 0, 'ausleihe', 'Shelf C, board 2', null, null],
  ['Price tags', 2, 200, 'pcs', 50, 'verbrauch', 'Shelf C, board 2', 'produkte/preisschilder.jpg', 5],
  ['Folding football goal', 3, 2, 'pcs', 0, 'ausleihe', 'Hall, left wall', 'produkte/fussballtor.jpg', null],
  ['Footballs', 3, 8, 'pcs', 0, 'ausleihe', 'Shelf D, board 1', null, null],
  ['Skipping ropes', 3, 12, 'pcs', 0, 'ausleihe', 'Shelf D, board 1', null, null],
  ['Children books', 4, 80, 'pcs', 0, 'ausleihe', 'Shelf E, boards 1 and 2', 'produkte/kinderbuecher.jpg', null],
  ['Colouring books', 4, 60, 'pcs', 15, 'verbrauch', 'Shelf E, board 3', null, 300],
  ['Projector', 5, 1, 'pcs', 0, 'ausleihe', 'Shelf F, board 1', 'produkte/beamer.jpg', null],
  ['Extension cords', 5, 10, 'pcs', 0, 'ausleihe', 'Shelf F, board 2', 'produkte/verlaengerungskabel.jpg', null],
  ['Microphones', 5, 2, 'pcs', 0, 'ausleihe', 'Shelf F, board 2', 'produkte/mikrofon.jpg', null],
] as const

/* ------------------------------------------------------------ helpers */

function tag(project: string, name: string, short: string, color: string, sort: number, kind = 'room'): Row {
  return insertRow('tags', { project_id: project, kind, name, short, color, sort })
}

function kiste(project: string, k: { titel: string; tag: string; groesse: number; inhalt: string[]; status?: string; platz?: Row; note?: string; fuellstand?: number }): Row {
  const it = insertRow('items', {
    project_id: project, title: k.titel, room_id: k.tag, size: k.groesse, status: k.status ?? 'arrived', note: k.note ?? null,
    fuellstand: k.fuellstand ?? null, ...(k.platz ?? {}),
  })
  k.inhalt.forEach((c, n) => {
    const m = c.match(/^(\d+) (.*)$/)
    insertRow('item_contents', { item_id: it.id, project_id: project, text: m ? m[2] : c, qty: m ? Number(m[1]) : 1, sort: n })
  })
  return it
}

function raum(g: Row, tagRow: Row | null, name: string, punkte: number[], hoehe = 250, boden: string | null = null): Row {
  return insertRow('raeume', { grundriss_id: g.id, project_id: g.project_id, tag_id: tagRow?.id ?? null, name, art: 'innen', punkte, hoehe_cm: hoehe, bodenfarbe: boden, sort: rows('raeume').filter((r) => r.grundriss_id === g.id).length * 10 })
}
function oeffnung(r: Row, art: string, kante: number, abstand: number, breite: number, hoehe: number, extra: Row = {}): void {
  insertRow('oeffnungen', { raum_id: r.id, project_id: r.project_id, art, kante, abstand_cm: abstand, breite_cm: breite, hoehe_cm: hoehe, ...extra })
}
function objekt(r: Row, art: string, name: string, x: number, y: number, b: number, t: number, h: number, extra: Row = {}): Row {
  return insertRow('objekte', { raum_id: r.id, project_id: r.project_id, art, name, x, y, breite_cm: b, tiefe_cm: t, hoehe_cm: h, drehung: 0, farbe: art === 'regal' ? '#9CA3AF' : null, ...extra })
}

/* -------------------------------------------------------------- the seed */

export function seed(): void {
  for (const g of KISTEN_GROESSEN) insertRow('kisten_groessen', { stufe: g[0], liter: g[1], bis_liter: g[2], laenge_cm: g[3], breite_cm: g[4], hoehe_cm: g[5] })

  /* people */
  for (const u of DEMO_USERS) {
    rows('auth_users').push({ id: u.id, email: `${u.login}@cratewalk.invalid`, password: DEMO_PASSWORD, created_at: ago(90), last_sign_in_at: ago(1), user_metadata: {} })
    rows('profiles').push({ id: u.id, display_name: u.name, email: `${u.login}@cratewalk.invalid`, avatar_path: null, created_at: ago(90), updated_at: ago(90) })
    if (u.role === 'admin') rows('app_admins').push({ user_id: u.id, created_at: ago(90) })
    else rows('konto_freigaben').push({ user_id: u.id, status: u.role === 'member' ? 'frei' : 'wartet', geaendert_am: ago(30), geaendert_von: DEMO_USERS[0].id, start_hash: null })
  }
  const [dana, mika] = [DEMO_USERS[0].id, DEMO_USERS[1].id]
  rows('sitzungen').push({ id: 'sess-phone', user_id: dana, geraet: 'Phone (demo)', aktuell: false, angemeldet_seit: ago(5), zuletzt_aktiv: ago(1) })
  state.uid = dana

  /* regions */
  const north = insertRow('bl_projekte', { name: 'Region North' })
  const south = insertRow('bl_projekte', { name: 'Region South' })
  insertRow('bl_mitglieder', { bl_projekt_id: north.id, user_id: mika, role: 'editor' })
  insertRow('bl_mitglieder', { bl_projekt_id: south.id, user_id: mika, role: 'editor' })

  /* ---- Central Warehouse ------------------------------------------------ */
  const lager = insertRow('projects', { name: 'Central Warehouse', note: 'Demo site with invented sizes', owner_id: dana, bl_projekt_id: north.id, created_at: ago(60) })
  insertRow('project_members', { project_id: lager.id, user_id: mika, role: 'editor' })
  const bereiche = [
    ['Crafts and art', 'CR', '#2563EB'], ['Food and snacks', 'FO', '#16A34A'], ['Sales stand', 'SA', '#F59E0B'],
    ['Sports and games', 'SP', '#DC2626'], ['Books and paper', 'BO', '#7C3AED'], ['Tech and cables', 'TE', '#0891B2'],
  ].map(([name, short, color], i) => {
    const t = tag(lager.id, name, short, color, (i + 1) * 10)
    const k = insertRow('lager_kategorien', { project_id: lager.id, name, sort: (i + 1) * 10, tag_id: t.id, zustaendig_id: i === 1 ? dana : null })
    return { tag: t, kat: k }
  })

  const g = insertRow('grundrisse', { project_id: lager.id, name: 'Warehouse hall', sort: 0 })
  const W = 1400
  const H = 900
  const halle = raum(g, null, 'Storage hall', [0, 0, W, 0, W, H, 0, H], 350, '#D6D3CD')
  oeffnung(halle, 'tuer', 2, W / 2 - 100, 200, 230, { anschlag: 'links', aufschlag: 'aussen' })
  oeffnung(halle, 'fenster', 0, 250, 180, 140, { bruestung_cm: 120 })
  oeffnung(halle, 'fenster', 0, 900, 180, 140, { bruestung_cm: 120 })
  const regale: Row[] = []
  'ABCDEF'.split('').forEach((buchstabe, n) => {
    const reihe = Math.floor(n / 3)
    const spalte = n % 3
    regale.push(objekt(halle, 'regal', `Shelf ${buchstabe}`, 120 + spalte * 300, 80 + reihe * (H - 240), 200, 50, 200, { brett_cm: [0, 50, 100, 150], spalten: 2 }))
  })
  objekt(halle, 'moebel', 'Packing table', 920, 640, 240, 90, 80, { farbe: '#60A5FA' })
  objekt(halle, 'moebel', 'Folding football goal', 60, 820, 300, 40, 200, { farbe: '#60A5FA' })

  WAREHOUSE_BOXES.forEach((k, p) => {
    const reg = regale[Math.floor(p / 8) % regale.length]
    const ebene = Math.floor((p % 8) / 2) + 1
    const spalte = (p % 2) + 1
    kiste(lager.id, {
      titel: k.titel, tag: bereiche[k.kat].tag.id, groesse: k.groesse, inhalt: k.inhalt, status: k.status,
      fuellstand: [90, 60, 35, 100, 75][p % 5],
      platz: { platz_raum_id: halle.id, platz_x: reg.x + (spalte * 2 - 1) * 50, platz_y: reg.y + 25, platz_drehung: 0, unterlage_art: 'fach', unterlage_objekt_id: reg.id, fach_ebene: ebene, fach_spalte: spalte },
    })
  })
  /* two stacks on the floor by the packing table */
  const unten = kiste(lager.id, {
    titel: 'Incoming: donated clothes', tag: bereiche[2].tag.id, groesse: 10, inhalt: ['25 t-shirts', '12 hoodies', '8 jackets'], status: 'transit',
    platz: { platz_raum_id: halle.id, platz_x: 700, platz_y: 700, platz_drehung: 0, unterlage_art: 'boden' },
  })
  kiste(lager.id, {
    titel: 'Incoming: kitchen towels', tag: bereiche[2].tag.id, groesse: 4, inhalt: ['60 kitchen towels'], status: 'transit',
    platz: { platz_raum_id: halle.id, platz_x: 700, platz_y: 700, platz_drehung: 0, unterlage_art: 'kiste', unterlage_item_id: unten.id },
  })
  kiste(lager.id, { titel: 'To be sorted', tag: bereiche[0].tag.id, groesse: 7, inhalt: ['3 picture frames', '1 lamp shade', '5 candles'], status: 'open' })

  /* stock */
  const katVon = (i: number) => bereiche[i].kat.id
  for (const b of BESTAND) {
    const knapp = Number(b[4]) > 0 && Number(b[2]) <= Number(b[4])
    insertRow('bestand', { project_id: lager.id, kategorie_id: katVon(b[1]), name: b[0], einheit: b[3], menge: b[2], mindestmenge: b[4], art: b[5], ort: b[6], bild_pfad: b[7], preis_cent: b[8], created_by: dana, knapp_seit: knapp ? ago(2) : null })
  }
  const bestandId = (name: string): Row => rows('bestand').find((b) => b.name === name) as Row

  /* history: sales and donations over the last days, two open loans */
  const buch = (name: string, art: string, menge: number, tage: number, extra: Row = {}) => {
    const b = bestandId(name)
    insertRow('bestand_buchungen', { project_id: lager.id, bestand_id: b.id, user_id: tage % 2 ? mika : dana, art, menge, rest: Number(b.menge), zeit: ago(tage, tage * 2), preis_cent: art === 'entnahme' ? b.preis_cent : null, ...extra })
  }
  buch('Water bottles 0.5 l', 'entnahme', 12, 1)
  buch('Water bottles 0.5 l', 'entnahme', 8, 3)
  buch('Tea bags', 'entnahme', 40, 2, { spende: true })
  buch('Paper cups', 'entnahme', 60, 4)
  buch('Gummy bears', 'entnahme', 20, 5)
  buch('Price tags', 'entnahme', 30, 6)
  buch('Paper plates', 'zugang', 50, 7)
  for (const [betrag, notiz, tage] of [[4500, 'Bake sale, Saturday', 1], [2150, 'Sold drinks', 3], [6200, 'Spring market', 6]] as const) {
    insertRow('kasse', { project_id: lager.id, user_id: dana, betrag_cent: betrag, notiz, zeit: ago(tage) })
  }
  const proj = bestandId('Projector')
  proj.menge = 0
  insertRow('ausleihen', { project_id: lager.id, bestand_id: proj.id, user_id: mika, menge: 1, faellig_am: ago(2), notiz: 'Movie night' })
  const seile = bestandId('Skipping ropes')
  seile.menge = 9
  insertRow('ausleihen', { project_id: lager.id, bestand_id: seile.id, user_id: dana, menge: 3, faellig_am: ahead(1), notiz: 'Sports day' })
  insertRow('lager_zugang', { project_id: lager.id, user_id: dana, rein_am: ago(0, 1) })
  const feed: Array<[string, string, string, number]> = [
    [dana, 'betreten', 'entered the warehouse', 0], [dana, 'ausleihe', '3 pcs Skipping ropes', 1], [mika, 'ausleihe', '1 pcs Projector', 4],
    [mika, 'entnahme', '12 bottles Water bottles 0.5 l', 1], [dana, 'zugang', '50 pcs Paper plates added', 7],
  ]
  for (const [u, art, text, tage] of feed) insertRow('aktivitaet', { project_id: lager.id, user_id: u, art, text, zeit: ago(tage, 1) })

  /* a photo for a few boxes (drawn as SVG at start, see client.ts) */
  for (const it of rows('items').filter((i) => i.project_id === lager.id).slice(0, 8)) {
    const ph = insertRow('item_photos', { item_id: it.id, project_id: lager.id, path: `demo/${it.id}.svg`, art: 'foto', schicht: 1, created_by: dana })
    it.cover_photo_id = ph.id
  }

  /* ---- Moving to Maple Street ------------------------------------------- */
  const umzug = insertRow('projects', {
    name: 'Moving to Maple Street', note: 'Invented apartment for the floor plan demo', owner_id: dana, bl_projekt_id: south.id,
    from_address: '12 Example Road', to_address: '7 Maple Street', move_date: new Date(Date.now() + 21 * DAY).toISOString().slice(0, 10), created_at: ago(20),
  })
  insertRow('project_members', { project_id: umzug.id, user_id: mika, role: 'editor' })
  const rt: Record<string, Row> = {}
  for (const [i, [key, name, short, color]] of ([
    ['living', 'Living room', 'LI', '#2563EB'], ['kitchen', 'Kitchen', 'KI', '#F59E0B'], ['hall', 'Hall', 'HA', '#64748B'],
    ['bed', 'Bedroom', 'BE', '#7C3AED'], ['bath', 'Bathroom', 'BA', '#0891B2'], ['study', 'Study', 'ST', '#16A34A'],
  ] as const).entries()) {
    rt[key] = tag(umzug.id, name, short, color, (i + 1) * 10)
    insertRow('lager_kategorien', { project_id: umzug.id, name, sort: (i + 1) * 10, tag_id: rt[key].id })
  }
  const g2 = insertRow('grundrisse', { project_id: umzug.id, name: 'Apartment', sort: 0 })
  const R = {
    living: raum(g2, rt.living, 'Living room', [0, 0, 500, 0, 500, 400, 0, 400], 260, '#C9A877'),
    kitchen: raum(g2, rt.kitchen, 'Kitchen', [500, 0, 800, 0, 800, 300, 500, 300], 260, '#BFC5CC'),
    hall: raum(g2, rt.hall, 'Hall', [500, 300, 800, 300, 800, 400, 500, 400], 260, '#BFC5CC'),
    bed: raum(g2, rt.bed, 'Bedroom', [0, 400, 400, 400, 400, 700, 0, 700], 260, '#C9A877'),
    bath: raum(g2, rt.bath, 'Bathroom', [400, 400, 600, 400, 600, 700, 400, 700], 260, '#9FB7C9'),
    study: raum(g2, rt.study, 'Study', [600, 400, 800, 400, 800, 700, 600, 700], 260, '#C9A877'),
  }
  oeffnung(R.living, 'tuer', 1, 305, 90, 210)
  oeffnung(R.hall, 'tuer', 3, 5, 90, 210)
  oeffnung(R.kitchen, 'tuer', 2, 100, 90, 210)
  oeffnung(R.hall, 'tuer', 0, 110, 90, 210)
  oeffnung(R.hall, 'tuer', 2, 210, 80, 210)
  oeffnung(R.bath, 'tuer', 0, 110, 80, 210)
  oeffnung(R.hall, 'tuer', 2, 60, 90, 210)
  oeffnung(R.study, 'tuer', 0, 50, 90, 210)
  oeffnung(R.living, 'tuer', 2, 260, 90, 210)
  oeffnung(R.bed, 'tuer', 0, 150, 90, 210)
  oeffnung(R.hall, 'tuer', 1, 5, 90, 210, { aufschlag: 'aussen' })
  oeffnung(R.living, 'fenster', 0, 150, 200, 140, { bruestung_cm: 90 })
  oeffnung(R.living, 'fenster', 3, 100, 160, 140, { bruestung_cm: 90 })
  oeffnung(R.kitchen, 'fenster', 1, 100, 120, 130, { bruestung_cm: 100 })
  oeffnung(R.bed, 'fenster', 2, 120, 160, 140, { bruestung_cm: 90 })
  oeffnung(R.bath, 'fenster', 2, 60, 80, 80, { bruestung_cm: 140 })
  oeffnung(R.study, 'fenster', 2, 30, 140, 140, { bruestung_cm: 90 })
  const m = (r: Row, name: string, x: number, y: number, b: number, t: number, h: number, extra: Row = {}) => objekt(r, 'moebel', name, x, y, b, t, h, extra)
  m(R.living, 'Sofa', 150, 290, 200, 90, 85)
  m(R.living, 'Coffee table', 190, 170, 100, 60, 45)
  m(R.living, 'TV stand', 170, 10, 160, 40, 50)
  m(R.kitchen, 'Kitchen unit', 510, 10, 280, 60, 90)
  m(R.kitchen, 'Fridge', 730, 80, 60, 60, 185)
  m(R.kitchen, 'Dining table', 560, 180, 140, 80, 75)
  m(R.hall, 'Shoe cabinet', 510, 360, 100, 35, 110)
  m(R.bed, 'Bed', 20, 430, 160, 200, 50)
  m(R.bed, 'Nightstand', 190, 430, 45, 40, 45)
  m(R.bed, 'Wardrobe', 100, 640, 200, 55, 210)
  m(R.bath, 'Bathtub', 410, 410, 170, 75, 55)
  m(R.bath, 'Washbasin', 410, 520, 60, 45, 85)
  m(R.bath, 'Toilet', 410, 620, 40, 60, 40)
  m(R.bath, 'Washing machine', 520, 520, 60, 60, 85)
  m(R.study, 'Desk', 610, 410, 140, 70, 75)
  m(R.study, 'Office chair', 650, 490, 50, 50, 90)
  objekt(R.living, 'regal', 'Bookshelf', 370, 10, 120, 30, 200, { brett_cm: [0, 40, 80, 120, 160], spalten: 1, farbe: '#9CA3AF' })

  const wohn: Array<[keyof typeof R, string, number, string[], Row?]> = [
    ['living', 'Books A to F', 6, ['40 paperbacks', '12 cookbooks'], { x: 60, y: 60 }],
    ['living', 'Photo frames and lamps', 5, ['9 photo frames', '2 table lamps'], { x: 60, y: 60, stack: 1 }],
    ['living', 'Games and discs', 4, ['15 board games', '30 discs'], { x: 60, y: 330 }],
    ['kitchen', 'Plates and glasses', 5, ['24 plates', '18 glasses', '1 gravy boat'], { x: 530, y: 220 }],
    ['kitchen', 'Pots and pans', 8, ['5 pots', '3 pans', '1 wok'], { x: 530, y: 260 }],
    ['kitchen', 'Pantry stock', 6, ['12 tins tomatoes', '6 packs pasta'], { x: 600, y: 270 }],
    ['bed', 'Winter clothes', 9, ['4 coats', '8 jumpers', '1 scarf (long)'], { x: 330, y: 480 }],
    ['bed', 'Bed linen', 6, ['6 sets bed linen', '4 pillows'], { x: 330, y: 560 }],
    ['bath', 'Towels', 4, ['12 towels', '1 bath mat'], { x: 580, y: 650 }],
    ['study', 'Office files', 6, ['20 folders', '1 stapler (borrowed)'], { x: 760, y: 450 }],
    ['study', 'Cables and chargers', 3, ['1 box old cables', '4 chargers'], { x: 760, y: 560 }],
  ]
  const unterBox: Record<string, Row> = {}
  for (const [rk, titel, groesse, inhalt, pos] of wohn) {
    const r = R[rk]
    const stack = pos?.stack === 1
    const unter = unterBox[rk]
    const it = kiste(umzug.id, {
      titel, tag: rt[rk].id, groesse, inhalt, status: rk === 'living' ? 'arrived' : 'open',
      platz: stack && unter
        ? { platz_raum_id: r.id, platz_x: unter.platz_x, platz_y: unter.platz_y, platz_drehung: 0, unterlage_art: 'kiste', unterlage_item_id: unter.id }
        : { platz_raum_id: r.id, platz_x: pos?.x, platz_y: pos?.y, platz_drehung: 0, unterlage_art: 'boden' },
    })
    if (!stack) unterBox[rk] = it
  }
  kiste(umzug.id, { titel: 'Fragile: vase collection', tag: rt.living.id, groesse: 2, inhalt: ['3 vases', '1 bowl'], status: 'transit', note: 'Handle with care' })

  /* ---- Community Pantry (no floor plan, a few boxes) --------------------- */
  const pantry = insertRow('projects', { name: 'Community Pantry', note: 'Small site without a floor plan', owner_id: dana, bl_projekt_id: south.id, created_at: ago(40) })
  insertRow('project_members', { project_id: pantry.id, user_id: mika, role: 'owner' })
  const pb: Array<{ tag: Row; kat: Row }> = []
  for (const [i, [name, short, color]] of ([['Dry goods', 'DR', '#F59E0B'], ['Fresh', 'FR', '#16A34A'], ['Household', 'HO', '#0891B2']] as const).entries()) {
    const t = tag(pantry.id, name, short, color, (i + 1) * 10)
    pb.push({ tag: t, kat: insertRow('lager_kategorien', { project_id: pantry.id, name, sort: (i + 1) * 10, tag_id: t.id }) })
  }
  for (const [name, k, menge, einheit, minimum, art] of [
    ['Rice 1 kg', 0, 30, 'bags', 10, 'verbrauch'], ['Pasta 500 g', 0, 8, 'packs', 15, 'verbrauch'], ['Apples', 1, 40, 'kg', 10, 'verbrauch'],
    ['Soap bars', 2, 25, 'pcs', 5, 'verbrauch'], ['Folding tables', 2, 3, 'pcs', 0, 'ausleihe'],
  ] as const) {
    insertRow('bestand', { project_id: pantry.id, kategorie_id: pb[k].kat.id, name, einheit, menge, mindestmenge: minimum, art, created_by: mika, knapp_seit: minimum > 0 && menge <= minimum ? ago(1) : null })
  }
  kiste(pantry.id, { titel: 'Winter blankets', tag: pb[2].tag.id, groesse: 10, inhalt: ['20 blankets', '10 hot water bottles'] })
  kiste(pantry.id, { titel: 'Canned goods', tag: pb[0].tag.id, groesse: 8, inhalt: ['60 tins beans', '40 tins corn'] })

  state.uid = null
  /* make sure the plan data passes the same checks as everything the user draws */
  void geoDaten
  void callRpc
  void find
  void nowIso
}
