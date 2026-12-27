# AI Usage (`AI-USAGE.md`)

## Tool Used
- **Antigravity (AI coding assistant)**, paired with Python 3.12 and Node.js 24 for independent verification.

## What It Did
- Profiled the four supplied CSVs (`bdms.csv`, `outlets.csv`, `billing-monthly.csv`, `visit-log.csv`) to uncover anomalies, duplicates, and billing trends.
- Built the zero-dependency full-stack app (`server.js`, `lib/dataEngine.js`, `lib/checklists.js`, `lib/store.js`, `public/*`), standalone single-file build (`scripts/build-standalone.js`), and verification suite (`scripts/verify.js`).
- Drafted documentation and helped simplify the UI after review.

## Where the AI Was Wrong (and How I Caught It)

1. **Buggy BDM lookup in `server.js` (`POST /api/visits`)**
   - *Mistake:* Wrote `const bdm = data.bdmByCode ? null : data.bdms.find(...)` — an inverted ternary leftover from refactoring. If `bdmByCode` were ever exposed, every visit submission would fail with `400 Valid bdmCode is required`.
   - *How I caught it:* Line-by-line review before testing; simplified to `data.bdms.find((b) => b.code === body.bdmCode)`.

2. **Two other quick catches**
   - **Truncated CSV extraction:** An early log-parsing script matched its own command instead of the uploaded CSVs, creating 82–144 byte stubs in `data/raw/`. Caught via file-size check, deleted `data/raw/`, and copied/verified the full CSVs.
   - **Windows SQLite cleanup & duplicate dates:** Running `npm test` caught an `EPERM` lock error because `store.close()` wasn't called before deleting the temp DB. Reconciling raw vs normalized visit dates also showed same-day duplicate groups jumped from **122 → 219** once mixed date formats were normalized.
   - **Audit catches in `public/app.js` & `lib/store.js`:** A later review caught (a) `.support-chip` buttons sharing `.opt-chip`, throwing a console `TypeError` on click; (b) a hardcoded `gpsDistanceM: 12` instead of honest live geolocation / `null`; (c) numeric/date checklist inputs not auto-marking pending items `done`; and (d) unreachable dead code inside `loadJson()`. All four were fixed and rebuilt into `dist/` and `docs/`.
