# CounterPulse — BDM Field Companion & Visit Trust Lens

**Live App (anyone can open, zero install):** [https://jayasurya-m-psg.github.io/counterpulse-bdm/](https://jayasurya-m-psg.github.io/counterpulse-bdm/)  
**GitHub Repository:** [https://github.com/Jayasurya-M-psg/counterpulse-bdm](https://github.com/Jayasurya-M-psg/counterpulse-bdm)

A zero-dependency, **BDM-first** web application built for the Intersect internship drive build task (Tamil Nadu iPhone retail distribution: 12 BDMs, 820 outlet rows, 6 months of billing, 3 months of visit logs).

> **Core design choice:** Build the tool the BDM actually wants to open *before* stepping up to a shop counter. Trust and manager visibility emerge automatically as a side effect of a faster, more useful counter workflow — never by piling surveillance forms on top of a broken log.

---

## Quick Start (3 Easy Ways Anyone Can Use It)

### Option A — Zero-Install Single File (Fastest for Anyone)
Double-click **[`dist/index.html`](dist/index.html)** in Chrome, Edge, or Safari — **no Node.js, no terminal, no server required.** All 4 CSVs, the full analysis engine, checklists, charts, and `localStorage` persistence are bundled into one **828 KB** file.

To get a **public HTTPS link anyone can open**:
- Drag the `dist/` folder onto [Netlify Drop](https://app.netlify.com/drop), **or**
- Enable **GitHub Pages** serving `dist/` (or copy `dist/index.html` to a Pages branch).

To rebuild `dist/index.html` after editing code:
```bash
npm run build
```

### Option B — One-Command Full-Stack Server (Node.js + SQLite)
Requires **Node.js 18+** (tested on **Node v24.13.1**; zero external npm packages needed).

- **Windows:** Double-click `start.bat` (starts the server and opens your browser automatically).
- **macOS / Linux:** Run `./start.sh`.
- **Any OS terminal:**
```bash
npm start
```
Open **http://localhost:3000** (health check: `GET /api/health`).

- **Persistence:** On Node **22.5+/24+**, CounterPulse automatically uses Node's built-in `node:sqlite` (`data/counterpulse.db`). On Node **18/20**, it seamlessly falls back to an atomic JSON file store (`data/counterpulse-store.json`).

### Option C — Public Cloud Hosting (Live Backend Link)
Push this repo to GitHub and deploy directly using the included configs:
- **Render:** Connect the repo — `render.yaml` configures a free Docker web service with `/api/health`.
- **Railway / Heroku / Koyeb:** `Procfile` runs `web: node server.js`.
- **Docker / Cloud Run / Fly.io:** `Dockerfile` builds a zero-dependency `node:22-alpine` image bound to `0.0.0.0:3000`.

### Automated Verification Suite
```bash
npm test
```
Verifies CSV ingestion, checklist max-5 enforcement, forensic anomaly counts, key story rows, and round-trip SQLite persistence (including offline idempotency and auto-created follow-ups) against a temporary directory.

*(Note: Node 24 prints a harmless `ExperimentalWarning: SQLite is an experimental feature` notice to stderr; functionality is unaffected.)*

---

## What It Does (Three Views, One Dataset)

### 1. BDM Field App (Primary Flow)
Default view opens on **BDM002 — Prakash M (Madurai)**, showing a daylight-readable, mobile-first workspace:
- **Prioritized Beat & Weekly Planner (`List` | `Week Plan`):** Sorted by real **6-month billing drop & revenue risk** (`At Risk`, `Dormant Bleeder`, `Cooling`, `Healthy`, `Never Billed`) — never the stale master `Status` column. Switch to **`Week Plan`** to see top counters bucketed across `Mon`–`Sat` and move any stop to a different day (saved locally). Includes inline 6-month sparklines, `Deduplicate` toggle (for `OA0798–OA0820`), search (supports town aliases like `Mdu`), and filter chips (`At Risk`, `Bleeders`, `Wall-Sharers`, `Duplicates`, `Status Mismatch`, `No GPS`, `Pending Actions`).
- **Counter Briefing:** Instantly shows MoM units/value delta, implied ASP, credit terms, last *real* visit (excluding flagged ghost loops), and master-data warnings (duplicate/branch link, status mismatch, missing GPS/phone).
- **3-Signal Shared-Wall Check-In (≤500m):** Specifically designed for places like Madurai where multiple outlets share a wall or exact `0m` GPS pin. Shows nearby candidates side-by-side with **owner name, outlet type, credit terms, and July billing** so the BDM confirms the exact counter — and gracefully degrades to owner + billing confirmation when an outlet has no GPS (`108` outlets).
- **Type-Specific 5-Item Checklist (Hard-Enforced ≤5) + Agreed Support Action:** Distinct checklists for `Premium Reseller`, `Mobile Specialist`, `General Trade`, and `Multi-Yard` — guarded at runtime in `lib/checklists.js` so no type can ever exceed 5 items. Right below the checklist, quick chips capture **what we agreed to do to help** (`Margin/scheme push`, `Priority stock allocation`, `EMI/finance tie-up`, `Display/demo fix`, `Manager follow-up call`) and include it on the WhatsApp summary and follow-up queue.
- **1-Tap Quick Exit (0m Honest Duration):** `Shop Closed` and `Owner N/A` log `0` minutes honestly and auto-create a re-attempt follow-up, eliminating the fake `15–45 min` closed-shop logs found in the legacy CSV.
- **Immediate BDM Payoff:** Generates a copyable **WhatsApp follow-up summary**, saves offline-first via a `localStorage` retry queue with idempotent `clientOfflineId` deduplication, and auto-creates toggleable **Open Follow-Ups** for promised collections, blockers, or closed-shop re-attempts.

### 2. Manager Trust View
Built *on top of* the BDM workflow — never a separate form the BDM has to fill in:
- **6-Month Billing Bleed Chart:** Inline SVG visualization of billing outlets falling from **457 (Feb)** to **279 (Jul)** while ₹ revenue held near ₹31–36 Cr, with a `Deduplicate chart` toggle.
- **Shared-Wall GPS Cluster Scatter Plot:** Interactive SVG map per town (defaults to Madurai) highlighting `≤300m` clusters and exact `0m` duplicate pins.
- **BDM Trust & Coverage Leaderboard:** Click any BDM row to filter the anomaly log. Shows legacy trust score alongside live newly verified visits.
- **Where BDM Time Actually Went:** Breaks down all 5,904 legacy visits and logged hours by billing segment — exposing that **2,434 visits (41%, 697.8 hrs)** went to **`Never Billed`** outlets vs only **530 visits (9%)** to **`At Risk`** shops.
- **Weekly Exact-Hour Template Loops Table:** Surfaces all **21 `(BDM, outlet)` pairs** hitting 13× at exact `:00` (`Routine visit`) — **20 of which are cross-territory**.
- **Filterable Anomaly Evidence Log, Duplicate Pairs (`OA0798–OA0820`), and Master Status Mismatch Table.**

### 3. Row Inspector (`Raw CSV ↔ Normalized`)
Trace any outlet code from the supplied CSVs side-by-side: exact raw CSV line, line number, every normalization rule applied (town alias, phone, 3 date formats, credit days, status casing), duplicate/branch links, billing history, and visit trust flags.

---

## Verified Forensic Findings from Supplied CSVs

Every number below is verified by `npm test` (`scripts/verify.js`):

| Dataset / Metric | Exact Value | Why It Matters |
| --- | --- | --- |
| `bdms.csv` | **12 BDMs** | `BDM004` phone is `0`; `BDM005` phone is blank |
| `outlets.csv` | **820 rows** (**797 unique** + **23** dup/branch pairs `OA0798–OA0820`) | Flagged transparently, **never silently deleted** |
| Missing outlet names | **9 outlets** (`OA0060`, `OA0078`, `OA0246`, `OA0276`, `OA0277`, `OA0345`, `OA0375`, `OA0616`, `OA0784`) | Displayed with safe `[Unnamed OAxxxx]` fallback |
| Missing GPS | **108 outlets (13.2%)** | Proves GPS-only geofencing cannot work alone |
| Invalid / missing phones | **89 outlets** | WhatsApp/call actions validate before enabling |
| Town aliases / casing | `Madras→Chennai`, `Mdu→Madurai`, `CBE→Coimbatore`, `Tiruchirappalli→Trichy`, `Tanjore→Thanjavur`, `Nellai→Tirunelveli`, `Tiruppur→Tirupur` | Normalized without losing raw value |
| `Onboarded` / `Visit Date` formats | 3 formats (`DD/MM/YYYY`, `YYYY-MM-DD`, `DD-Mon-YY`) | Normalizing dates revealed **219** same-day dup groups vs only **122** raw-string groups |
| `Credit Days` formats | `0`, `COD`, `15`, `30`, `30 days`, `45`, blank | Normalized cleanly for counter review |
| **Stale `Status` vs July billing** | **382 mismatches** (**276** `Active` billed ₹0; **106** `Dormant`/`Hold`/`Inactive` **did bill**) | Beat priority uses real billing, never master `Status` |
| Close / wall-sharer pairs (`≤300m`) | **75 pairs** (**20** exact `0m` pins; **128** outlets involved) | Drives the 3-signal shared-wall picker |
| `billing-monthly.csv` | **2,142 rows** (Feb **457** → Jul **279** billing outlets; ₹35.27 Cr → ₹33.27 Cr) | **200** outlets stopped billing after Feb–Apr; **78** `At Risk` |
| `visit-log.csv` | **5,904 rows** (`2026-05-01` to `2026-07-31`) | Clean **2,840** · Warn **2,528** · High **536** |
| Weekly exact-hour `:00` loops | **21 pairs** (**273 visits**), **20 cross-territory** | Strongest evidence of templated/ghost logging |
| Odd-hour check-ins (`<08:00` or `≥20:00`) | **31 visits** | e.g., `01:10`, `02:34`, `03:47`, `23:56` |
| `Shop closed` with duration `≥15m` | **224 visits** | Fixed by 1-tap `0m` quick-exit |
| `Owner not available` with `≥15m` | **255 visits** | Fixed by 1-tap `0m` quick-exit |
| Cross-territory visits | **286 visits** | e.g., Coimbatore BDM logging weekly visits in Madurai |
| Overlapping time windows | **565 overlapping adjacent pairs** (**886** visits involved) | Same BDM logged at two places simultaneously |
| Sunday visits | **212 visits** | Flagged as warning (not automatically rejected) |
| Same-day duplicates (normalized) | **219 groups** (**223** extra rows, **442** visits involved) | Up from 122 groups before date normalization |
| Never visited | **1 outlet** (`OA0807`, `Muthu Digital - Branch`) | Visible in hygiene summary |

---

## Assumptions Made

1. **Territory assignment:** Each outlet is matched to its BDM via normalized `Town → Territory`. Visits by a BDM outside their assigned town are flagged as `CROSS_TERRITORY` (not blocked, in case of temporary cover).
2. **Activity truth source:** Because `Status` in `outlets.csv` contradicts July billing on **382 outlets**, billing activity drives outlet health (`At Risk`, `Dormant Bleeder`, `Cooling`, `Healthy`, `Never Billed`).
3. **Duplicates preserved, never silently deleted:** All 23 pairs (`OA0798–OA0820`, including `- Branch` entries) remain inspectable because some branches legitimately bill (e.g., `OA0812` billed **₹45.12 L** in July while `OA0169` billed **₹0**).
4. **Reference date:** Days-since-last-real-visit is calculated relative to `2026-08-01` (the day immediately after the supplied dataset ends on `2026-07-31`).
5. **Simulated GPS proximity on desktop:** Because a laptop reviewer is not physically standing in Madurai, the shared-wall picker computes true Haversine distances from `outlets.csv` coordinates and allows clicking to confirm which counter the BDM is standing in.
6. **Zero punitive auto-scoring:** The Manager Trust Score highlights *data quality signals to investigate*, not automated HR penalties. Cross-territory or Sunday visits can have legitimate causes.

---

## Deliberately Left Out (and Why)

- **Authentication, login & RBAC:** Adds setup friction for a reviewer trying to run one command in <15 minutes without solving any core product ambiguity. Switching between BDMs via the top dropdown lets you test every territory immediately.
- **Native mobile app / real camera storefront photo / SMS OTP:** Requires mobile build tooling, cloud storage, and SMS gateways. For a ~8-hour prototype, a responsive mobile-first web app with a 3-signal check-in picker + server-stamped timer proves the interaction cleanly.
- **ERP invoice-level aging & receivables:** The supplied `billing-monthly.csv` only contains monthly aggregates (`Units`, `Value`), not unpaid invoices. Rather than inventing fake overdue balances, the checklist captures *promised collection amount & date* directly at the counter.
- **Automated route optimization / Google Maps turn-by-turn API:** Needs paid API keys and breaks clean-machine startup. Inline SVG GPS scatter maps + prioritized beat sorting deliver the core geographic insight offline.
- **Auto-merging duplicate outlets:** Merging `OA0169` and `OA0812` without owner/finance confirmation could distort GST billing history, so CounterPulse links and flags them instead.

---

## What I Would Do Next

1. **Real mobile PWA capture:** Use browser Geolocation API (with accuracy radius), storefront photo hash for first-time pin verification, and Service Worker caching for low-signal towns.
2. **Invoice-level ERP sync:** Pull live overdue aging, SKU-level mix (Pro vs base models), and credit-limit utilization into the counter briefing card.
3. **One-tap WhatsApp Business API delivery:** Replace copy-to-clipboard with direct owner-confirmed visit receipts (double benefit: owner gets order clarity, manager gets high-trust proof of presence).
4. **Master-data cleanup workflow:** Let BDMs propose GPS pin updates, phone corrections, and branch-vs-duplicate confirmations directly from the counter, queued for manager approval.
5. **Anomaly trend tracking:** Track week-over-week reduction in `0m`-violating closed logs, cross-territory loops, and reactivated `Dormant Bleeder` outlets once CounterPulse is rolled out.

---

## 5-Minute Demo Walkthrough (Exact Supplied Rows)

1. **`OA0215` — Sri Krishna Electronics (BDM Field App):** Raw town is `Mdu` (normalized to `Madurai`). Active store, yet **-65% MoM drop** (`34 units / ₹31.96 L` Jun → `12 units / ₹8.16 L` Jul). Open its briefing → confirm check-in → walk through the 5-item `Mobile Specialist` checklist → copy the WhatsApp summary.
2. **`OA0169` ↔ `OA0812` — Meenakshi Traders (Shared-Wall & Ghost Loop):** Exact same GPS pin (`0m` apart) and phone in Madurai. `OA0169` has **₹0 billing** yet **13 weekly `:00` cross-territory ghost visits**, while `OA0812` (`- Branch`) billed **48 units / ₹45.12 L** in July. Show the 3-signal picker separating them cleanly, then toggle to **Row Inspector** to compare raw CSV lines side-by-side.
3. **`OA0011` — Universal Electronics (Stale Master Status):** Master `Status` says `Inactive` with `Phone = 0`, yet it billed **57 units / ₹53.58 L** in July. Demonstrates why billing-driven prioritization beats trusting `Status`.
4. **Manager Trust View:** Highlight the **457 → 279** billing bleed chart, the Madurai `≤300m` cluster map, the **21 weekly exact-hour loops** (20 cross-territory), and the live newly verified visit feed updating immediately after submitting in the BDM view.
5. **Call out one deliberate omission:** Explain why ERP invoice aging / auth / auto-merging duplicates were left out to nail the single most useful counter flow first.

---

## Project Structure

```text
intersect-bdm-pulse/
├── data/
│   ├── bdms.csv                 # Supplied dataset (12 BDMs)
│   ├── billing-monthly.csv      # Supplied dataset (2,142 rows)
│   ├── outlets.csv              # Supplied dataset (820 rows)
│   └── visit-log.csv            # Supplied dataset (5,904 rows)
├── lib/
│   ├── checklists.js            # 4 type-specific checklists (runtime-enforced <= 5)
│   ├── dataEngine.js            # CSV parser, normalizers, dup/cluster & trust audit
│   └── store.js                 # Built-in node:sqlite store with JSON fallback
├── public/
│   ├── index.html               # 3-view shell (BDM App, Manager Trust, Row Inspector)
│   ├── styles.css               # Daylight-readable mobile-first styling
│   └── app.js                   # Interactive UI, offline queue, inline SVG charts/maps
├── scripts/
│   └── verify.js                # Smoke/assertion suite (`npm test`)
├── server.js                    # Zero-dependency HTTP API + static server
├── package.json
├── README.md
└── AI-USAGE.md
```
