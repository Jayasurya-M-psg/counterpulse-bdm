# CounterPulse — BDM Field Companion

**Live App:** [https://jayasurya-m-psg.github.io/counterpulse-bdm/](https://jayasurya-m-psg.github.io/counterpulse-bdm/)  
**GitHub:** [https://github.com/Jayasurya-M-psg/counterpulse-bdm](https://github.com/Jayasurya-M-psg/counterpulse-bdm)

A **BDM-first** web app for Tamil Nadu iPhone distribution (12 BDMs, 820 outlet rows, 6 months of billing, 3 months of visit logs). Built to make counter visits faster and more useful for BDMs — so trust and manager visibility come naturally.

---

## Run It

- **No install:** Open the [live link](https://jayasurya-m-psg.github.io/counterpulse-bdm/) or double-click `dist/index.html`.
- **Local server (zero `npm install`):** Requires Node.js 18+ (uses built-in `node:sqlite` on Node 22.5+, JSON fallback on older Node).
  ```bash
  npm start
  ```
  Open `http://localhost:3000`. Run `npm test` to verify all data checks and persistence.
- **Windows / macOS:** Double-click `start.bat` or run `./start.sh`.

---

## What It Does

- **BDM Field App:** Lightweight code-based **BDM Sign In** (`BDM001–BDM012`, zero password friction), prioritized beat (`List` / `Week` Mon–Sat), **Live GPS check (`navigator.geolocation`)** + **shared-wall picker (`≤500m`)** with explicit confirmation & proof note, **≤5-item type-specific checklist** (starts pending; auto-marks `Done` when you type order/collection values), **How we'll help** commitment, honest **BDM-logged promised collections**, `0m` quick-exit (`Shop Closed` / `Owner N/A`), and copyable WhatsApp recap.
- **Manager Trust View:** 3 clean tabs — **Overview** (billing bleed chart, time spent by segment, GPS cluster map, live verified visits + promised collections & orders summary), **BDMs & Loops** (leaderboard, `:00` template loops), and **Evidence** (filterable anomalies, duplicates, status mismatches).
- **Row Inspector:** Side-by-side raw CSV line vs cleaned/flagged output for any outlet code.

---

## Top Data Findings (Verified by `npm test`)

| Finding | Count |
| --- | --- |
| Billing outlets dropped (Feb → Jul 2026) | **457 → 279** |
| Legacy visits spent on **Never Billed** shops | **2,434 (41%, 697.8 hrs)** |
| Stale master `Status` contradicting July billing | **382** (276 Active @ ₹0; 106 non-active billed) |
| Duplicate / branch pairs (`OA0798–OA0820`) | **23** (flagged, never deleted) |
| Weekly exact-hour `:00` loops | **21 pairs** (**20** cross-territory) |
| Outlets missing GPS | **108 (13.2%)** |
| Close / shared-wall pairs (`≤300m`) | **75** (**20** exact `0m` pins) |

---

## Assumptions

- Territory ownership is derived by normalizing `Town` aliases (`Mdu → Madurai`, `Cbe → Coimbatore`, `Madras → Chennai`, etc.).
- Real billing activity — not master `Status` — determines outlet health (`At Risk`, `Dormant Bleeder`, `Cooling`, `Healthy`, `Never Billed`).
- Duplicate/branch rows (`OA0798–OA0820`) are kept and linked rather than deleted, because branches like `OA0812` actively bill (`₹45.12 L` in July).
- Live browser GPS (`navigator.geolocation`) logs real Haversine distance when available; when testing on desktop or far from the outlet pin, it flags demo mode honestly and relies on explicit shop confirmation + proof note instead of fabricating distance.

---

## Deliberately Left Out

- **ERP invoice-level aging:** `billing-monthly.csv` only has monthly totals; rather than inventing fake overdue balances, the checklist captures promised payment amount & date and summarizes them transparently.
- **Passwords / SMS OTP / RBAC:** Sign-in is intentionally lightweight code-based (`BDM001–BDM012`) so any reviewer runs it instantly with zero setup.
- **Native mobile app / camera storefront photos:** Kept as a mobile-first web app with `localStorage` offline queueing for speed and portability.
- **Auto-merging duplicates:** Linking is safer than silently merging GST billing records.

---

## What I Would Do Next

1. Add real authentication (OTP/SSO) and storefront photo confirmation as a mobile PWA.
2. Connect invoice-level ERP overdue aging and SKU-level mix (Pro vs base).
3. Send owner visit recaps directly via WhatsApp Business API.
4. Let BDMs propose GPS/phone/branch corrections for manager approval.

---

## 5-Minute Demo Rows

- **`OA0215`** — `Mdu` → `Madurai`, **-65%** MoM drop, full 5-item checklist & WhatsApp recap.
- **`OA0169 ↔ OA0812`** — Exact `0m` shared-wall pair in Madurai (`₹0` + 13 ghost loops vs `₹45.12 L` billing).
- **`OA0011`** — Master `Status = Inactive`, yet billed **₹53.58 L** in July.
