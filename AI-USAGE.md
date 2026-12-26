# AI Usage Log (`AI-USAGE.md`)

This project used AI tooling heavily — as encouraged by the brief — while keeping every data claim, anomaly count, and runtime behavior independently verified against the supplied CSV files.

---

## AI Tools Used

- **Antigravity (AI coding agent)** — used for:
  - Forensic profiling of the four supplied CSVs (`bdms.csv`, `outlets.csv`, `billing-monthly.csv`, `visit-log.csv`) via standalone Python 3.12 verification scripts.
  - Designing the zero-dependency architecture (Node.js built-in `http` + `node:sqlite` with JSON fallback, so no `npm install` is needed).
  - Implementing the data normalization & trust-audit engine (`lib/dataEngine.js`), `<=5`-item type-specific checklists (`lib/checklists.js`), persistence layer (`lib/store.js`), REST API (`server.js`), and responsive UI (`public/index.html`, `public/styles.css`, `public/app.js`).
  - Writing the automated verification suite (`scripts/verify.js`) and documentation (`README.md`, `AI-USAGE.md`).
  - Running live server and browser-based UI smoke checks.

---

## Specific Places Where the AI Was Wrong (and How It Was Caught)

### 1. Transcript CSV Extraction Matched Its Own Tool Command (Data Integrity Catch)
- **What went wrong:** When first trying to extract the four attached CSVs into `data/raw/`, the AI wrote a regex/substring script against the conversation log. Instead of extracting the actual uploaded attachments, it matched the AI's own earlier command text — creating tiny truncated stub files (82–144 bytes) in `data/raw/`.
- **How it was caught:** Checking file sizes immediately flagged the bogus files (`82` bytes for `bdms.csv`, `144` bytes for `outlets.csv`). The stale `data/raw/` directory was deleted completely, and the canonical full CSVs (12 BDMs, 820 outlet rows, 2,142 billing rows, 5,904 visit rows) were copied and verified against the uploaded artifacts row-by-row.

### 2. Dead Ternary Lookup Bug in `server.js` (`POST /api/visits`)
- **What went wrong:** While generating `server.js`, the AI wrote `const bdm = data.bdmByCode ? null : data.bdms.find((b) => b.code === body.bdmCode);` — a classic AI hallucination/inversion leftover from considering a `Map` lookup. Because `data.bdmByCode` wasn't exported on `data`, it happened to fall through to the `else` branch, but exposing `bdmByCode` later would have silently turned every `POST /api/visits` call into `400 Valid bdmCode is required`.
- **How it was caught:** Manual line-by-line review of `server.js` before testing; replaced with `const bdm = data.bdms.find((b) => b.code === body.bdmCode);`.

### 3. Windows SQLite File-Lock Failure in Verification Script
- **What went wrong:** The AI wrote `scripts/verify.js` to create a temp SQLite DB using Node 24's built-in `node:sqlite`, run assertions, and immediately delete the temp folder in a `finally` block — without exposing or calling `close()` on the `DatabaseSync` handle. On Windows, open file handles cannot be unlinked, so `npm test` threw `Error: EPERM, Permission denied` on cleanup even though every assertion passed.
- **How it was caught:** Running `npm test` directly on Windows PowerShell. Added `close()` to `lib/store.js`, called it in `scripts/verify.js`, and re-ran `npm test` to exit code `0`.

### 4. Raw-String vs Normalized Same-Day Duplicate Count
- **What went wrong:** Initial quick profiling checked same-day duplicates using raw `Visit Date` strings and reported **122** duplicate groups (123 extra rows). When building `lib/dataEngine.js`, the count jumped to **442** visits flagged.
- **How it was caught:** Instead of ignoring the discrepancy between the Python profile and Node engine, we ran a reconciliation check comparing raw vs normalized dates. The mismatch turned out to be a genuine data insight: normalizing the 3 mixed date formats (`DD/MM/YYYY`, `YYYY-MM-DD`, `DD-Mon-YY`) uncovered **219 same-day duplicate groups (223 extra rows, 442 visits involved)** — nearly double the raw-string count! Similarly, reconciling `565` vs `886` overlaps confirmed **565 overlapping adjacent pairs** touching **886 unique visits**.

### 5. Product Design Assumptions Corrected by Data
- Before profiling, it's tempting to trust `outlets.csv`'s `Status` column or rely purely on GPS geofencing for Madurai wall-sharers. Forensic profiling disproved both: **382 outlets** have a `Status` that contradicts July billing (including `OA0011`, labeled `Inactive`, billing **₹53.58 L**), and **108 outlets (13.2%)** have no GPS coordinates while **20 pairs** share exact `0m` pins. Those facts directly drove billing-based beat ranking and the 3-signal check-in picker.
