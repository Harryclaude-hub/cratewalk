# Cratewalk

A warehouse and moving organiser with a 3D floor plan. Draw rooms and shelves, place boxes on them, walk through the result in 3D, keep stock with loans and low-stock hints, and find anything by name.

**This repository runs fully in the browser.** There is no server and no database: the original backend calls are answered by a small in-memory database that mimics the real one and saves to `localStorage`. All data is invented.

## Try it

```bash
npm install
npm run dev
```

Open the app and pick **Dana, Admin** or **Mika, Member** on the sign-in page. To start over, clear the site data of the page.

## What to look at

- **Floor plan** (2D and 3D, walk mode): rooms, doors, windows, shelves with boards, boxes that stack and snap to shelves.
- **Boxes**: numbered codes, sizes in stages, contents, fill level, photos.
- **Stock**: consumables and loans, minimum amounts, sales and donations, a cash log.
- **Search**: forgiving matching across products, boxes and contents.
- **Roles**: admin, member, waiting account; per site access.

## How the demo works

| Part | Where |
| --- | --- |
| Client stand-in for the backend package (aliased in `vite.config.ts`) | `src/demo/client.ts` |
| PostgREST-like in-memory tables with filters, upsert, relations | `src/demo/memdb.ts` |
| Table schema generated from SQL migrations | `tools/schema-from-sql.mjs`, `src/demo/schema.json` |
| Database rules rebuilt as functions (codes, placement checks, stock) | `src/demo/hooks.ts` |
| Remote procedures rebuilt in TypeScript | `src/demo/rpc.ts` |
| Invented seed data | `src/demo/seed.ts` |

The app itself is React 19, TypeScript, Vite, Tailwind and three.js. The interface text is German.

## Checks

```bash
npm run build     # type check and production build
npm run pruefen   # types, lint, build and all geometry and search checks
```

## Licence

MIT, see `LICENSE`. Product photos in `public/produkte` come from Wikimedia Commons under their own licences, see `public/produkte/CREDITS.md`.
