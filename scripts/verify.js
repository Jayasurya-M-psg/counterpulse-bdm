'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { loadAndAnalyzeData } = require('../lib/dataEngine');
const { CHECKLISTS, getChecklistForType } = require('../lib/checklists');
const { createStore } = require('../lib/store');

const DATA_DIR = path.join(__dirname, '..', 'data');

console.log('Running CounterPulse verification suite...\n');

// 1. Checklists max-5 hard rule
for (const [type, cfg] of Object.entries(CHECKLISTS)) {
  assert(Array.isArray(cfg.items), `Checklist ${type} must have items array`);
  assert(cfg.items.length >= 1 && cfg.items.length <= 5, `Checklist ${type} must have 1-5 items (got ${cfg.items.length})`);
}
assert.strictEqual(getChecklistForType('Unknown Type').label, 'General Trade', 'Fallback checklist should be General Trade');
console.log(`✓ Checklists: ${Object.keys(CHECKLISTS).length} outlet types, all strictly <= 5 items`);

// 2. Load & analyze supplied CSV datasets
const data = loadAndAnalyzeData(DATA_DIR);

assert.strictEqual(data.bdms.length, 12, `Expected 12 BDMs, got ${data.bdms.length}`);
assert.strictEqual(data.hygiene.totalOutletRows, 820, `Expected 820 outlet rows, got ${data.hygiene.totalOutletRows}`);
assert.strictEqual(data.hygiene.totalBillingRows, 2142, `Expected 2142 billing rows, got ${data.hygiene.totalBillingRows}`);
assert.strictEqual(data.hygiene.totalLegacyVisits, 5904, `Expected 5904 visit rows, got ${data.hygiene.totalLegacyVisits}`);
console.log(`✓ CSV ingest: 12 BDMs, 820 outlets, 2,142 billing rows, 5,904 visit rows`);

// 3. Print exact verified forensic metrics (used in README & Manager UI)
console.log('\n--- Verified Dataset Metrics ---');
console.log(`  Unique outlets (deduped)     : ${data.hygiene.uniqueOutlets}`);
console.log(`  Duplicate/branch pairs       : ${data.hygiene.duplicatePairsCount}`);
console.log(`  Missing outlet names         : ${data.hygiene.missingNamesCount}`);
console.log(`  Missing GPS                  : ${data.hygiene.missingGpsCount}`);
console.log(`  Invalid/missing phone        : ${data.hygiene.invalidPhoneCount}`);
console.log(`  Status mismatches (total)    : ${data.hygiene.statusMismatchCount}`);
console.log(`    - Master Active, ₹0 Jul    : ${data.hygiene.activeInMasterButZeroJul}`);
console.log(`    - Non-active, billed Jul   : ${data.hygiene.nonActiveInMasterButBilledJul}`);
console.log(`  Wall-sharer outlets (<=300m) : ${data.hygiene.wallSharerOutletsCount}`);
console.log(`  Nearby pairs (<=300m)        : ${data.hygiene.nearbyPairsCount} (${data.hygiene.exactSamePinPairsCount} exact 0m)`);
console.log(`  Segments                     : At Risk=${data.hygiene.atRiskCount}, Bleeder=${data.hygiene.wentSilentBleedersCount}, Cooling=${data.hygiene.coolingCount}, Healthy=${data.hygiene.healthyCount}, Never Billed=${data.hygiene.neverBilledCount}`);
console.log(`  Never visited outlets        : ${data.hygiene.neverVisitedCodes.join(', ') || 'none'}`);
console.log(`  Visit severity               : Clean=${data.hygiene.cleanLegacyVisits}, Warn=${data.hygiene.warnLegacyVisits}, High=${data.hygiene.highFlagLegacyVisits}`);
console.log(`  Weekly exact-hour loops      : ${data.hygiene.loopPairCount} pairs (${data.anomalyCounts.weeklyLoop} visits), ${data.loopDetails.filter((l) => !l.sameTerritory).length} cross-territory`);
console.log(`  Anomaly counts               : ${JSON.stringify(data.anomalyCounts)}`);
console.log(`  Monthly billing outlets      : ${data.monthlyTotals.map((m) => `${m.month}:${m.billingOutlets} (₹${(m.value / 1e7).toFixed(2)}Cr)`).join(', ')}`);

const detectedDups = new Set(data.duplicatePairs.map((p) => p.duplicateCode));
const expectedDupCodes = [];
for (let i = 798; i <= 820; i++) expectedDupCodes.push(`OA0${i}`);
const missedDups = expectedDupCodes.filter((c) => !detectedDups.has(c));
console.log(`  OA0798–OA0820 missed by key  : ${missedDups.length ? missedDups.join(', ') : 'none (all 23 matched!)'}`);

// Sanity assertions on key story rows
const oa0169 = data.outletByCode.get('OA0169');
const oa0812 = data.outletByCode.get('OA0812');
const oa0011 = data.outletByCode.get('OA0011');
const oa0215 = data.outletByCode.get('OA0215');
assert(oa0169 && oa0812 && oa0011 && oa0215, 'Key demo story rows must exist');
assert.strictEqual(oa0169.town, 'Madurai', 'OA0169 should normalize to Madurai');
assert.strictEqual(oa0812.town, 'Madurai', 'OA0812 should normalize to Madurai');
assert.strictEqual(oa0812.duplicateOf, 'OA0169', 'OA0812 should link as duplicate/branch of OA0169');
assert.strictEqual(oa0812.metrics.julUnits, 48, `OA0812 July units expected 48, got ${oa0812.metrics.julUnits}`);
assert.strictEqual(oa0169.metrics.julUnits, 0, 'OA0169 July units expected 0');
assert.strictEqual(oa0169.visitStats.loopCount, 13, `OA0169 expected 13 weekly loop visits, got ${oa0169.visitStats.loopCount}`);
assert.strictEqual(oa0011.masterStatus, 'Inactive', 'OA0011 raw status should be Inactive');
assert.strictEqual(oa0011.statusMismatch, true, 'OA0011 must trigger statusMismatch');
assert.strictEqual(oa0011.metrics.julUnits, 57, `OA0011 July units expected 57, got ${oa0011.metrics.julUnits}`);
assert.strictEqual(oa0215.rawTown, 'Mdu', 'OA0215 raw town should preserve Mdu');
assert.strictEqual(oa0215.town, 'Madurai', 'OA0215 normalized town should be Madurai');
assert.strictEqual(oa0215.segment, 'At Risk', `OA0215 expected At Risk, got ${oa0215.segment}`);
console.log('\n✓ Key demo story rows verified (OA0169 ↔ OA0812, OA0011, OA0215)');

// Anomaly assertions
assert.strictEqual(data.hygiene.loopPairCount, 21, `Expected 21 loop pairs, got ${data.hygiene.loopPairCount}`);
assert.strictEqual(data.anomalyCounts.weeklyLoop, 273, `Expected 273 weekly loop visits, got ${data.anomalyCounts.weeklyLoop}`);
assert.strictEqual(data.anomalyCounts.oddHour, 31, `Expected 31 odd-hour visits, got ${data.anomalyCounts.oddHour}`);
assert.strictEqual(data.anomalyCounts.closedLong, 224, `Expected 224 closed>=15m visits, got ${data.anomalyCounts.closedLong}`);
assert.strictEqual(data.anomalyCounts.ownerNaLong, 255, `Expected 255 owner N/A>=15m visits, got ${data.anomalyCounts.ownerNaLong}`);
assert.strictEqual(data.anomalyCounts.crossTerritory, 286, `Expected 286 cross-territory visits, got ${data.anomalyCounts.crossTerritory}`);
const allocVisitsSum = data.timeAllocation.reduce((s, r) => s + r.visits, 0);
assert.strictEqual(allocVisitsSum, 5904, `Time allocation visits must sum to 5904 (got ${allocVisitsSum})`);
console.log('✓ Time allocation breakdown:', data.timeAllocation.map((r) => `${r.segment}=${r.visits} (${r.pctVisits}%, ${r.hours}h)`).join(' | '));
console.log('✓ Forensic visit anomaly counts match independent Python profiling');

// Check Madurai shared-wall clusters include OA0169 & OA0812 at 0m
const madurai0m = oa0169.nearbyOutlets.find((n) => n.code === 'OA0812');
assert(madurai0m && madurai0m.distanceM === 0 && madurai0m.samePin, 'OA0169 and OA0812 must be 0m same-pin wall-sharers');
console.log('✓ Madurai 0m shared-wall cluster verified (OA0169 ↔ OA0812)');

// 4. Persistence store round-trip test in temp dir (does NOT pollute data/)
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'counterpulse-test-'));
try {
  const store = createStore(tmpDir);
  const nowIso = new Date().toISOString();

  // Save full visit with promised collection -> should auto-create follow-up
  const full = store.saveVisit({
    bdmCode: 'BDM002',
    bdmName: 'Prakash M',
    outletCode: 'OA0215',
    outletName: 'Sri Krishna Electronics',
    outletType: 'Mobile Specialist',
    outletTown: 'Madurai',
    visitMode: 'full',
    verificationMethod: 'cluster_confirmed',
    gpsDistanceM: 12,
    ownerPresent: true,
    shopStatus: 'open',
    checkInAt: nowIso,
    submittedAt: nowIso,
    durationMins: 14,
    checklist: [],
    checklistDoneCount: 5,
    checklistTotalCount: 5,
    primaryBlocker: 'Margin/scheme',
    supportAgreed: 'Priority stock allocation',
    orderUnits: 20,
    orderValue: 1880000,
    collectionPromised: 250000,
    collectionDate: '2026-08-05',
    whatsappSummary: 'Test summary',
    notes: 'Discussed slab scheme',
    clientOfflineId: 'offline-test-001',
  });
  assert(full.id && full.id.startsWith('NV-'), 'Saved visit must get NV- id');
  assert.strictEqual(full.supportAgreed, 'Priority stock allocation', 'supportAgreed must persist');

  // Offline idempotency: saving same clientOfflineId must NOT duplicate row
  const dup = store.saveVisit({
    ...full,
    clientOfflineId: 'offline-test-001',
  });
  assert.strictEqual(dup.id, full.id, 'Duplicate clientOfflineId must return existing record');
  assert.strictEqual(store.listVisits().length, 1, 'Store must contain exactly 1 visit after idempotent retry');

  // Quick-exit 0m visit (closed shop) -> should auto-create re-attempt follow-up
  const quick = store.saveVisit({
    bdmCode: 'BDM002',
    bdmName: 'Prakash M',
    outletCode: 'OA0169',
    outletName: 'Meenakshi Traders',
    outletType: 'General Trade',
    outletTown: 'Madurai',
    visitMode: 'quick_exit',
    verificationMethod: 'cluster_confirmed',
    gpsDistanceM: 0,
    ownerPresent: false,
    shopStatus: 'closed',
    checkInAt: nowIso,
    submittedAt: nowIso,
    durationMins: 0,
    checklist: [],
    checklistDoneCount: 0,
    checklistTotalCount: 0,
    primaryBlocker: '',
    clientOfflineId: 'offline-test-002',
  });
  assert.strictEqual(quick.durationMins, 0, 'Closed-shop quick-exit must store 0m duration');

  // Follow-ups auto-created and toggleable
  const fus = store.listFollowUps({ bdmCode: 'BDM002', status: 'open' });
  assert.strictEqual(fus.length, 2, `Expected 2 auto-created open follow-ups, got ${fus.length}`);
  const toggled = store.toggleFollowUp(fus[0].id, 'done');
  assert.strictEqual(toggled.status, 'done', 'Follow-up should toggle to done');
  assert.strictEqual(store.listFollowUps({ bdmCode: 'BDM002', status: 'open' }).length, 1, 'Should have 1 open follow-up remaining');

  console.log(`✓ Persistence (${store.engine}): save, offline idempotency, 0m quick-exit, auto follow-up, toggle`);
  store.close();
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

console.log('\nAll CounterPulse verification checks passed!\n');
