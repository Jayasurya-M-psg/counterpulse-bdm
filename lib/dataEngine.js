'use strict';

const fs = require('fs');
const path = require('path');
const { getChecklistForType } = require('./checklists');

const TOWN_ALIASES = {
  madras: 'Chennai',
  chennai: 'Chennai',
  mdu: 'Madurai',
  madurai: 'Madurai',
  cbe: 'Coimbatore',
  coimbatore: 'Coimbatore',
  tiruchirappalli: 'Trichy',
  trichy: 'Trichy',
  tanjore: 'Thanjavur',
  thanjavur: 'Thanjavur',
  nellai: 'Tirunelveli',
  tirunelveli: 'Tirunelveli',
  tiruppur: 'Tirupur',
  tirupur: 'Tirupur',
  karur: 'Karur',
  vellore: 'Vellore',
  dindigul: 'Dindigul',
  erode: 'Erode',
  salem: 'Salem',
};

const MONTHS = ['2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07'];
const MONTH_INDEX = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
};

function parseCsvLine(line) {
  const fields = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      fields.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  fields.push(cur);
  return fields;
}

function parseCsvText(text) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  const lines = clean.split(/\r?\n/).filter((l) => l.length > 0);
  if (lines.length === 0) return [];
  const headers = parseCsvLine(lines[0]).map((h) => h.trim());
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const row = { _rowNumber: i + 1, _rawLine: lines[i] };
    headers.forEach((h, idx) => {
      row[h] = cols[idx] !== undefined ? cols[idx] : '';
    });
    rows.push(row);
  }
  return rows;
}

function readCsv(filePath) {
  return parseCsvText(fs.readFileSync(filePath, 'utf8'));
}

function normalizeTown(raw) {
  const s = (raw || '').trim();
  if (!s) return { value: 'Unknown', changed: true, note: 'Blank town' };
  const key = s.toLowerCase();
  const mapped = TOWN_ALIASES[key];
  if (mapped) {
    return {
      value: mapped,
      changed: mapped !== s,
      note: mapped !== s ? `"${s}" → "${mapped}"` : null,
    };
  }
  const titled = s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
  return { value: titled, changed: titled !== s, note: titled !== s ? `"${s}" → "${titled}"` : null };
}

function normalizePhone(raw) {
  const s = (raw || '').trim();
  if (!s || s === '0') return { value: '', valid: false, note: s === '0' ? 'Placeholder "0"' : 'Missing phone' };
  const digits = s.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return { value: digits.slice(2), valid: true, note: `Normalized from "${s}"` };
  }
  if (digits.length === 10) {
    return { value: digits, valid: true, note: digits !== s ? `Cleaned from "${s}"` : null };
  }
  return { value: digits, valid: false, note: `Unusual length (${digits.length})` };
}

function normalizeDate(raw) {
  const s = (raw || '').trim();
  if (!s) return { value: '', format: 'blank', changed: false };
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return { value: s, format: 'YYYY-MM-DD', changed: false };
  }
  let m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m) {
    return { value: `${m[3]}-${m[2]}-${m[1]}`, format: 'DD/MM/YYYY', changed: true };
  }
  m = s.match(/^(\d{2})-([A-Za-z]{3})-(\d{2})$/);
  if (m) {
    const mon = MONTH_INDEX[m[2].toLowerCase()];
    if (mon) {
      return { value: `20${m[3]}-${mon}-${m[1]}`, format: 'DD-Mon-YY', changed: true };
    }
  }
  return { value: s, format: 'unknown', changed: false };
}

function normalizeCreditDays(raw) {
  const s = (raw || '').trim();
  if (!s) return { value: null, label: 'Unknown', note: 'Blank credit terms' };
  if (s.toUpperCase() === 'COD' || s === '0') {
    return { value: 0, label: 'COD (0d)', note: s.toUpperCase() === 'COD' ? '"COD" → 0 days' : null };
  }
  const m = s.match(/(\d+)/);
  if (m) {
    const days = parseInt(m[1], 10);
    return {
      value: days,
      label: `${days} days`,
      note: s !== String(days) ? `"${s}" → ${days} days` : null,
    };
  }
  return { value: null, label: s, note: `Unparsed "${s}"` };
}

function normalizePurpose(raw) {
  const s = (raw || '').trim();
  if (!s) return { value: 'Unspecified', changed: true };
  const key = s.toLowerCase();
  const map = {
    routine: 'Routine visit',
    'routine visit': 'Routine visit',
    followup: 'Follow up',
    'follow up': 'Follow up',
    collection: 'Collection',
    complaint: 'Complaint',
    'new onboarding': 'New onboarding',
    'stock check': 'Stock check',
    order: 'Order',
  };
  const mapped = map[key] || s;
  return { value: mapped, changed: mapped !== s };
}

function normalizeNameKey(name) {
  return (name || '')
    .toLowerCase()
    .replace(/-\s*branch/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function parseMinutes(hhmm) {
  const m = (hhmm || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

function loadAndAnalyzeData(dataDir) {
  const rawBdms = readCsv(path.join(dataDir, 'bdms.csv'));
  const rawOutlets = readCsv(path.join(dataDir, 'outlets.csv'));
  const rawBilling = readCsv(path.join(dataDir, 'billing-monthly.csv'));
  const rawVisits = readCsv(path.join(dataDir, 'visit-log.csv'));
  return analyzeDatasets({ rawBdms, rawOutlets, rawBilling, rawVisits });
}

function analyzeDatasets({ rawBdms, rawOutlets, rawBilling, rawVisits }) {

  // 1. Normalize BDMs
  const bdms = rawBdms.map((b) => {
    const phone = normalizePhone(b['Phone']);
    const territory = normalizeTown(b['Territory']).value;
    return {
      code: b['BDM Code'].trim(),
      name: b['Name'].trim(),
      territory,
      phone: phone.value,
      phoneValid: phone.valid,
      joined: normalizeDate(b['Joined']).value,
      raw: b,
    };
  });
  const bdmByCode = new Map(bdms.map((b) => [b.code, b]));
  const bdmByTerritory = new Map(bdms.map((b) => [b.territory, b]));

  // 2. Index Billing by outlet code
  const billingByOutlet = new Map();
  const monthlyTotalsMap = new Map(
    MONTHS.map((m) => [m, { month: m, rows: 0, billingOutlets: 0, zeroRows: 0, units: 0, value: 0 }])
  );
  for (const row of rawBilling) {
    const code = row['Outlet Code'].trim();
    const month = row['Month'].trim();
    const units = parseInt(row['Units'], 10) || 0;
    const value = parseInt(row['Value'], 10) || 0;
    if (!billingByOutlet.has(code)) billingByOutlet.set(code, []);
    billingByOutlet.get(code).push({ month, units, value, _rowNumber: row._rowNumber, _rawLine: row._rawLine });
    if (monthlyTotalsMap.has(month)) {
      const mt = monthlyTotalsMap.get(month);
      mt.rows++;
      if (units > 0) mt.billingOutlets++;
      else mt.zeroRows++;
      mt.units += units;
      mt.value += value;
    }
  }

  // 3. Normalize Outlets + preserve exact raw fields & change audit
  const outlets = rawOutlets.map((r) => {
    const code = r['Outlet Code'].trim();
    const rawName = r['Outlet Name'];
    const trimmedName = rawName.trim();
    const townInfo = normalizeTown(r['Town']);
    const phoneInfo = normalizePhone(r['Phone']);
    const onboardedInfo = normalizeDate(r['Onboarded']);
    const creditInfo = normalizeCreditDays(r['Credit Days']);
    const latStr = (r['Latitude'] || '').trim();
    const lonStr = (r['Longitude'] || '').trim();
    const hasGps = latStr !== '' && lonStr !== '' && !Number.isNaN(Number(latStr)) && !Number.isNaN(Number(lonStr));
    const lat = hasGps ? Number(latStr) : null;
    const lon = hasGps ? Number(lonStr) : null;
    const rawStatus = (r['Status'] || '').trim();
    const masterStatus = rawStatus ? rawStatus.charAt(0).toUpperCase() + rawStatus.slice(1).toLowerCase() : 'Blank';

    const cleaningNotes = [];
    if (!trimmedName) cleaningNotes.push('Missing outlet name (displaying fallback code)');
    if (rawName !== trimmedName && trimmedName) cleaningNotes.push('Trimmed trailing whitespace from name');
    if (townInfo.changed && townInfo.note) cleaningNotes.push(`Town alias: ${townInfo.note}`);
    if (phoneInfo.note) cleaningNotes.push(`Phone: ${phoneInfo.note}`);
    if (onboardedInfo.changed) cleaningNotes.push(`Onboarded date (${onboardedInfo.format}): "${r['Onboarded']}" → "${onboardedInfo.value}"`);
    if (creditInfo.note) cleaningNotes.push(`Credit days: ${creditInfo.note}`);
    if (!hasGps) cleaningNotes.push('Missing GPS coordinates');
    if (!rawStatus) cleaningNotes.push('Blank master Status');
    else if (rawStatus !== masterStatus) cleaningNotes.push(`Status casing: "${rawStatus}" → "${masterStatus}"`);

    const assignedBdm = bdmByTerritory.get(townInfo.value) || null;
    const outletType = r['Type'].trim() || 'General Trade';

    // Billing series across the 6 months
    const bRows = billingByOutlet.get(code) || [];
    const bByMonth = new Map(bRows.map((x) => [x.month, x]));
    const billingSeries = MONTHS.map((m) => {
      const hit = bByMonth.get(m);
      return { month: m, units: hit ? hit.units : 0, value: hit ? hit.value : 0, hasRow: Boolean(hit) };
    });
    const totalUnits = billingSeries.reduce((s, x) => s + x.units, 0);
    const totalValue = billingSeries.reduce((s, x) => s + x.value, 0);
    const monthsBilled = billingSeries.filter((x) => x.units > 0).length;
    const prevMonths = billingSeries.slice(0, 3); // Feb-Apr
    const recentMonths = billingSeries.slice(3); // May-Jul
    const prevUnits = prevMonths.reduce((s, x) => s + x.units, 0);
    const recentAvgUnits = (billingSeries[3].units + billingSeries[4].units + billingSeries[5].units) / 3;
    const febToAprAvg = prevUnits / 3;
    const junUnits = billingSeries[4].units;
    const junValue = billingSeries[4].value;
    const julUnits = billingSeries[5].units;
    const julValue = billingSeries[5].value;
    const lastBilledEntry = [...billingSeries].reverse().find((x) => x.units > 0) || null;
    const lastBilledMonth = lastBilledEntry ? lastBilledEntry.month : null;
    const billedInJuly = julUnits > 0;

    // MoM delta (July vs June)
    const momUnitPct = junUnits > 0 ? Math.round(((julUnits - junUnits) / junUnits) * 100) : julUnits > 0 ? 100 : null;
    const momValuePct = junValue > 0 ? Math.round(((julValue - junValue) / junValue) * 100) : julValue > 0 ? 100 : null;
    const avgBeforeJul =
      billingSeries.slice(0, 5).filter((x) => x.units > 0).length > 0
        ? billingSeries.slice(0, 5).reduce((s, x) => s + x.units, 0) /
          billingSeries.slice(0, 5).filter((x) => x.units > 0).length
        : 0;

    // Derive TRUE billing health segment (never trusting stale master Status)
    let segment = 'Never Billed';
    let priorityScore = 10;
    let priorityReason = 'No billing recorded across Feb–Jul 2026.';

    if (totalUnits === 0) {
      segment = 'Never Billed';
      priorityScore = 12;
      priorityReason = 'Zero billing in all 6 months — verify if active shop or closed/duplicate.';
    } else if (!billedInJuly && junUnits > 0) {
      segment = 'At Risk';
      priorityScore = 92 + Math.min(8, Math.round(junValue / 500000));
      priorityReason = `Billed ${junUnits} units in Jun (₹${(junValue / 100000).toFixed(1)}L) and dropped to 0 in Jul.`;
    } else if (billedInJuly && junUnits > 0 && julUnits <= junUnits * 0.65) {
      segment = 'At Risk';
      priorityScore = 88 + Math.min(10, Math.round(((junUnits - julUnits) / Math.max(1, junUnits)) * 10));
      priorityReason = `Dropped ${Math.abs(momUnitPct)}% MoM (${junUnits} → ${julUnits} units). Immediate retention check.`;
    } else if (!billedInJuly && prevUnits > 0) {
      segment = 'Dormant Bleeder';
      priorityScore = 76 + Math.min(12, Math.round(totalValue / 300000));
      priorityReason = `Stopped billing after ${lastBilledMonth} (was ${totalUnits} total units). Win-back priority.`;
    } else if (!billedInJuly) {
      segment = 'Cooling';
      priorityScore = 62;
      priorityReason = `Last billed in ${lastBilledMonth}. Re-engage before it goes silent.`;
    } else if (billedInJuly && avgBeforeJul > 0 && julUnits < avgBeforeJul * 0.7) {
      segment = 'Cooling';
      priorityScore = 68 + Math.min(8, Math.round(julValue / 500000));
      priorityReason = `Billing below usual pace (${julUnits} vs ${avgBeforeJul.toFixed(0)} avg units).`;
    } else {
      segment = 'Healthy';
      priorityScore = 38 + Math.min(20, Math.round(julValue / 300000));
      priorityReason = `Active & steady/growing (${julUnits} units, ₹${(julValue / 100000).toFixed(1)}L in Jul).`;
    }

    // Status mismatch flag (master Status contradicts actual July billing!)
    const statusMismatch =
      (masterStatus === 'Active' && !billedInJuly) ||
      (['Dormant', 'Hold', 'Inactive'].includes(masterStatus) && billedInJuly);

    const statusMismatchNote = statusMismatch
      ? masterStatus === 'Active'
        ? 'Master says Active, but ₹0 billed in Jul 2026'
        : `Master says ${masterStatus}, but billed ₹${(julValue / 100000).toFixed(1)}L in Jul 2026`
      : null;

    if (statusMismatch) cleaningNotes.push(`Status mismatch: ${statusMismatchNote}`);

    return {
      code,
      name: trimmedName || `[Unnamed ${code}]`,
      rawName,
      nameMissing: !trimmedName,
      type: outletType,
      town: townInfo.value,
      rawTown: r['Town'],
      ownerName: r['Owner Name'].trim() || 'Unknown owner',
      phone: phoneInfo.value,
      phoneValid: phoneInfo.valid,
      onboarded: onboardedInfo.value,
      creditDays: creditInfo.value,
      creditLabel: creditInfo.label,
      lat,
      lon,
      hasGps,
      masterStatus,
      assignedBdmCode: assignedBdm ? assignedBdm.code : null,
      assignedBdmName: assignedBdm ? assignedBdm.name : 'Unassigned',
      billingSeries,
      rawBillingRows: bRows,
      metrics: {
        totalUnits,
        totalValue,
        monthsBilled,
        junUnits,
        junValue,
        julUnits,
        julValue,
        avgUnits: monthsBilled > 0 ? Number((totalUnits / monthsBilled).toFixed(1)) : 0,
        lastBilledMonth,
        billedInJuly,
        momUnitPct,
        momValuePct,
        aspJuly: julUnits > 0 ? Math.round(julValue / julUnits) : null,
      },
      segment,
      priorityScore,
      priorityReason,
      statusMismatch,
      statusMismatchNote,
      duplicateOf: null,
      duplicateReasons: [],
      duplicateGroup: [code],
      isBranchLabel: /-\s*branch/i.test(rawName),
      nearbyOutlets: [],
      wallSharer: false,
      cleaningNotes,
      visitStats: {
        rawCount: 0,
        flaggedCount: 0,
        loopCount: 0,
        crossTerritoryCount: 0,
        lastRealVisitDate: null,
        lastAnyVisitDate: null,
        daysSinceLastRealVisit: null,
        lastRemark: '',
      },
      _rowNumber: r._rowNumber,
      _rawLine: r._rawLine,
    };
  });

  const outletByCode = new Map(outlets.map((o) => [o.code, o]));

  // 4. Duplicate & Branch-label Detection (conservative & transparent — never deleted!)
  const duplicatePairs = [];
  const byTownOwner = new Map();
  for (const o of outlets) {
    const key = `${o.town}|${o.ownerName.toLowerCase()}|${normalizeNameKey(o.name)}`;
    if (!byTownOwner.has(key)) byTownOwner.set(key, []);
    byTownOwner.get(key).push(o);
  }
  for (const group of byTownOwner.values()) {
    if (group.length < 2) continue;
    group.sort((a, b) => a.code.localeCompare(b.code));
    const canonical = group[0];
    for (let i = 1; i < group.length; i++) {
      const dup = group[i];
      const reasons = ['Same normalized name + owner + town'];
      if (canonical.hasGps && dup.hasGps && canonical.lat === dup.lat && canonical.lon === dup.lon) {
        reasons.push('Exact identical GPS (0m apart)');
      }
      if (canonical.phoneValid && dup.phoneValid && canonical.phone === dup.phone) {
        reasons.push('Identical phone number');
      }
      if (dup.isBranchLabel) {
        reasons.push('Tagged "- Branch" in name');
      }
      dup.duplicateOf = canonical.code;
      dup.duplicateReasons = reasons;
      dup.duplicateGroup = group.map((x) => x.code);
      canonical.duplicateGroup = group.map((x) => x.code);
      if (canonical.duplicateReasons.length === 0) {
        canonical.duplicateReasons = [`Has duplicate/branch record: ${dup.code}`];
      }
      dup.cleaningNotes.push(`Possible duplicate/branch of ${canonical.code} (${reasons.join(', ')})`);
      canonical.cleaningNotes.push(`Possible duplicate/branch pair with ${dup.code}`);
      duplicatePairs.push({
        canonicalCode: canonical.code,
        canonicalName: canonical.name,
        canonicalJulValue: canonical.metrics.julValue,
        canonicalTotalValue: canonical.metrics.totalValue,
        duplicateCode: dup.code,
        duplicateName: dup.name,
        duplicateJulValue: dup.metrics.julValue,
        duplicateTotalValue: dup.metrics.totalValue,
        town: canonical.town,
        ownerName: canonical.ownerName,
        reasons,
        hasSharedGps: canonical.hasGps && dup.hasGps && canonical.lat === dup.lat && canonical.lon === dup.lon,
        isBranchLabel: dup.isBranchLabel,
      });
    }
  }

  // 5. Nearby / "Wall-Sharer" Cluster Detection (<= 300m within same town)
  const outletsByTown = new Map();
  for (const o of outlets) {
    if (!o.hasGps) continue;
    if (!outletsByTown.has(o.town)) outletsByTown.set(o.town, []);
    outletsByTown.get(o.town).push(o);
  }
  const nearbyPairs = [];
  for (const [town, list] of outletsByTown.entries()) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        const dist = haversineMeters(a.lat, a.lon, b.lat, b.lon);
        if (dist <= 300) {
          const rounded = Math.round(dist);
          const isSamePin = rounded === 0;
          a.nearbyOutlets.push({ code: b.code, name: b.name, distanceM: rounded, samePin: isSamePin, type: b.type });
          b.nearbyOutlets.push({ code: a.code, name: a.name, distanceM: rounded, samePin: isSamePin, type: a.type });
          a.wallSharer = true;
          b.wallSharer = true;
          nearbyPairs.push({
            town,
            aCode: a.code,
            aName: a.name,
            bCode: b.code,
            bName: b.name,
            distanceM: rounded,
            samePin: isSamePin,
          });
        }
      }
    }
  }
  for (const o of outlets) {
    o.nearbyOutlets.sort((x, y) => x.distanceM - y.distanceM);
  }

  // 6. Normalize Visits & Run Forensic Trust Audit
  const normalizedVisits = rawVisits.map((v) => {
    const id = v['Visit ID'].trim();
    const bdmCode = v['BDM Code'].trim();
    const outletCode = v['Outlet Code'].trim();
    const outlet = outletByCode.get(outletCode) || null;
    const bdm = bdmByCode.get(bdmCode) || null;
    const dateInfo = normalizeDate(v['Visit Date']);
    const checkIn = v['Check In'].trim();
    const checkInMin = parseMinutes(checkIn);
    const durRaw = v['Duration (mins)'].trim();
    const durationMins = durRaw !== '' ? parseInt(durRaw, 10) : null;
    const purposeInfo = normalizePurpose(v['Purpose']);
    const remarks = v['Remarks'].trim();
    const rawOutletName = v['Outlet Name'];
    const dayOfWeek = dateInfo.value ? new Date(`${dateInfo.value}T12:00:00Z`).getUTCDay() : null;

    return {
      id,
      bdmCode,
      bdmName: bdm ? bdm.name : v['BDM Name'].trim(),
      bdmTerritory: bdm ? bdm.territory : 'Unknown',
      outletCode,
      outletName: outlet ? outlet.name : rawOutletName.trim() || `[Unknown ${outletCode}]`,
      outletTown: outlet ? outlet.town : 'Unknown',
      outletType: outlet ? outlet.type : 'Unknown',
      rawOutletName,
      visitDate: dateInfo.value,
      rawVisitDate: v['Visit Date'],
      dateFormatChanged: dateInfo.changed,
      dayOfWeek,
      checkIn,
      checkInMin,
      durationMins,
      purpose: purposeInfo.value,
      rawPurpose: v['Purpose'],
      remarks,
      flags: [],
      severity: 'clean', // clean | warn | high
      _rowNumber: v._rowNumber,
      _rawLine: v._rawLine,
    };
  });

  // 6a. Detect weekly exact-hour "Routine visit" loops (>= 5 visits, same BDM+outlet, :00, Routine visit)
  const loopKeyCounts = new Map();
  for (const v of normalizedVisits) {
    if (v.purpose === 'Routine visit' && v.checkIn.endsWith(':00')) {
      const k = `${v.bdmCode}|${v.outletCode}`;
      loopKeyCounts.set(k, (loopKeyCounts.get(k) || 0) + 1);
    }
  }
  const loopPairs = new Set([...loopKeyCounts.entries()].filter(([, cnt]) => cnt >= 5).map(([k]) => k));

  // 6b. Detect overlapping time windows (same BDM, same normalized date)
  const bdmDayVisits = new Map();
  const sameDayOutletCounts = new Map();
  for (const v of normalizedVisits) {
    const dk = `${v.bdmCode}|${v.visitDate}`;
    if (!bdmDayVisits.has(dk)) bdmDayVisits.set(dk, []);
    bdmDayVisits.get(dk).push(v);

    const sk = `${v.bdmCode}|${v.outletCode}|${v.visitDate}`;
    sameDayOutletCounts.set(sk, (sameDayOutletCounts.get(sk) || 0) + 1);
  }
  const overlappingVisitIds = new Set();
  for (const list of bdmDayVisits.values()) {
    const timed = list.filter((x) => x.checkInMin !== null && x.durationMins !== null).sort((a, b) => a.checkInMin - b.checkInMin);
    for (let i = 0; i < timed.length - 1; i++) {
      const cur = timed[i];
      const next = timed[i + 1];
      if (cur.checkInMin + cur.durationMins > next.checkInMin) {
        overlappingVisitIds.add(cur.id);
        overlappingVisitIds.add(next.id);
      }
    }
  }

  // 6c. Tag each visit with explicit, human-readable anomaly flags
  const anomalyCounts = {
    oddHour: 0,
    weeklyLoop: 0,
    closedLong: 0,
    ownerNaLong: 0,
    crossTerritory: 0,
    overlap: 0,
    sunday: 0,
    sameDayDup: 0,
    missingCoreFields: 0,
    missingOutletName: 0,
    sharedWallUnverified: 0,
  };

  for (const v of normalizedVisits) {
    const outlet = outletByCode.get(v.outletCode);
    const high = [];
    const warn = [];

    if (v.checkInMin !== null && (v.checkInMin < 8 * 60 || v.checkInMin >= 20 * 60)) {
      high.push({ code: 'ODD_HOUR', label: `Odd check-in (${v.checkIn})` });
      anomalyCounts.oddHour++;
    }
    if (v.purpose === 'Routine visit' && v.checkIn.endsWith(':00') && loopPairs.has(`${v.bdmCode}|${v.outletCode}`)) {
      high.push({ code: 'WEEKLY_LOOP', label: 'Weekly exact-hour template loop' });
      anomalyCounts.weeklyLoop++;
    }
    if (v.remarks.toLowerCase() === 'shop closed' && v.durationMins !== null && v.durationMins >= 15) {
      high.push({ code: 'CLOSED_LONG', label: `Shop closed yet logged ${v.durationMins}m` });
      anomalyCounts.closedLong++;
    }
    if (v.remarks.toLowerCase() === 'owner not available' && v.durationMins !== null && v.durationMins >= 15) {
      warn.push({ code: 'OWNER_NA_LONG', label: `Owner N/A yet logged ${v.durationMins}m` });
      anomalyCounts.ownerNaLong++;
    }
    if (outlet && outlet.town !== v.bdmTerritory) {
      high.push({ code: 'CROSS_TERRITORY', label: `${v.bdmTerritory} BDM at ${outlet.town} outlet` });
      anomalyCounts.crossTerritory++;
    }
    if (overlappingVisitIds.has(v.id)) {
      warn.push({ code: 'OVERLAP', label: 'Overlaps another visit time window' });
      anomalyCounts.overlap++;
    }
    if (v.dayOfWeek === 0) {
      warn.push({ code: 'SUNDAY', label: 'Logged on Sunday' });
      anomalyCounts.sunday++;
    }
    if ((sameDayOutletCounts.get(`${v.bdmCode}|${v.outletCode}|${v.visitDate}`) || 0) > 1) {
      warn.push({ code: 'SAME_DAY_DUP', label: 'Duplicate visit same day' });
      anomalyCounts.sameDayDup++;
    }
    if (!v.checkIn || v.durationMins === null || v.purpose === 'Unspecified') {
      const missing = [];
      if (!v.checkIn) missing.push('check-in');
      if (v.durationMins === null) missing.push('duration');
      if (v.purpose === 'Unspecified') missing.push('purpose');
      warn.push({ code: 'MISSING_FIELDS', label: `Missing ${missing.join('/')}` });
      anomalyCounts.missingCoreFields++;
    }
    if (!v.rawOutletName.trim()) {
      warn.push({ code: 'MISSING_NAME', label: 'Blank Outlet Name in raw log' });
      anomalyCounts.missingOutletName++;
    }
    if (outlet && outlet.wallSharer) {
      anomalyCounts.sharedWallUnverified++;
    }

    v.flags = [...high, ...warn];
    v.severity = high.length > 0 ? 'high' : warn.length > 0 ? 'warn' : 'clean';
  }

  // 7. Roll up visit stats onto Outlets
  const visitsByOutlet = new Map();
  const refDateMs = Date.parse('2026-08-01T00:00:00Z'); // Day after dataset ends (Jul 31, 2026)
  for (const v of normalizedVisits) {
    if (!visitsByOutlet.has(v.outletCode)) visitsByOutlet.set(v.outletCode, []);
    visitsByOutlet.get(v.outletCode).push(v);
    const o = outletByCode.get(v.outletCode);
    if (!o) continue;
    o.visitStats.rawCount++;
    if (v.severity !== 'clean') o.visitStats.flaggedCount++;
    if (v.flags.some((f) => f.code === 'WEEKLY_LOOP')) o.visitStats.loopCount++;
    if (v.flags.some((f) => f.code === 'CROSS_TERRITORY')) o.visitStats.crossTerritoryCount++;
    if (!o.visitStats.lastAnyVisitDate || v.visitDate > o.visitStats.lastAnyVisitDate) {
      o.visitStats.lastAnyVisitDate = v.visitDate;
      if (v.remarks) o.visitStats.lastRemark = v.remarks;
    }
    if (v.severity !== 'high' && (!o.visitStats.lastRealVisitDate || v.visitDate > o.visitStats.lastRealVisitDate)) {
      o.visitStats.lastRealVisitDate = v.visitDate;
    }
  }
  for (const o of outlets) {
    if (o.visitStats.lastRealVisitDate) {
      o.visitStats.daysSinceLastRealVisit = Math.max(
        0,
        Math.round((refDateMs - Date.parse(`${o.visitStats.lastRealVisitDate}T00:00:00Z`)) / 86400000)
      );
    }
  }

  // 8. Roll up BDM Trust & Coverage Summary
  const bdmSummaries = bdms.map((b) => {
    const assigned = outlets.filter((o) => o.assignedBdmCode === b.code);
    const uniqueAssigned = assigned.filter((o) => !o.duplicateOf);
    const logged = normalizedVisits.filter((v) => v.bdmCode === b.code);
    const highFlagged = logged.filter((v) => v.severity === 'high').length;
    const cleanCount = logged.filter((v) => v.severity === 'clean').length;
    const loopCount = logged.filter((v) => v.flags.some((f) => f.code === 'WEEKLY_LOOP')).length;
    const closedLong = logged.filter((v) => v.flags.some((f) => f.code === 'CLOSED_LONG')).length;
    const oddHour = logged.filter((v) => v.flags.some((f) => f.code === 'ODD_HOUR')).length;
    const crossTerr = logged.filter((v) => v.flags.some((f) => f.code === 'CROSS_TERRITORY')).length;
    const overlapCount = logged.filter((v) => v.flags.some((f) => f.code === 'OVERLAP')).length;
    const bleeders = assigned.filter((o) => o.segment === 'At Risk' || o.segment === 'Dormant Bleeder');
    const activeJul = assigned.filter((o) => o.metrics.billedInJuly);
    const trustScore =
      logged.length > 0
        ? Math.max(0, Math.round(100 - ((highFlagged * 1.4 + (logged.length - cleanCount - highFlagged) * 0.35) / logged.length) * 100))
        : 100;

    return {
      ...b,
      outletsAssigned: assigned.length,
      uniqueOutletsAssigned: uniqueAssigned.length,
      activeBillingJul: activeJul.length,
      julValue: assigned.reduce((s, o) => s + o.metrics.julValue, 0),
      atRiskOrBleederCount: bleeders.length,
      neverBilledCount: assigned.filter((o) => o.segment === 'Never Billed').length,
      missingGpsCount: assigned.filter((o) => !o.hasGps).length,
      wallSharerCount: assigned.filter((o) => o.wallSharer).length,
      legacyVisits: logged.length,
      cleanVisits: cleanCount,
      highFlagVisits: highFlagged,
      warnVisits: logged.length - cleanCount - highFlagged,
      loopVisits: loopCount,
      closedLongVisits: closedLong,
      oddHourVisits: oddHour,
      crossTerritoryVisits: crossTerr,
      overlapVisits: overlapCount,
      legacyTrustScore: trustScore,
    };
  });

  // Sort outlets by priority descending for default beat
  const priorityMap = new Map(outlets.map((o) => [o.code, o]));

  // Dataset-wide hygiene summary
  const hygiene = {
    totalOutletRows: outlets.length,
    uniqueOutlets: outlets.filter((o) => !o.duplicateOf).length,
    duplicatePairsCount: duplicatePairs.length,
    missingNamesCount: outlets.filter((o) => o.nameMissing).length,
    missingGpsCount: outlets.filter((o) => !o.hasGps).length,
    invalidPhoneCount: outlets.filter((o) => !o.phoneValid).length,
    statusMismatchCount: outlets.filter((o) => o.statusMismatch).length,
    activeInMasterButZeroJul: outlets.filter((o) => o.masterStatus === 'Active' && !o.metrics.billedInJuly).length,
    nonActiveInMasterButBilledJul: outlets.filter((o) => ['Dormant', 'Hold', 'Inactive'].includes(o.masterStatus) && o.metrics.billedInJuly).length,
    wallSharerOutletsCount: outlets.filter((o) => o.wallSharer).length,
    nearbyPairsCount: nearbyPairs.length,
    exactSamePinPairsCount: nearbyPairs.filter((p) => p.samePin).length,
    wentSilentBleedersCount: outlets.filter((o) => o.segment === 'Dormant Bleeder').length,
    atRiskCount: outlets.filter((o) => o.segment === 'At Risk').length,
    neverBilledCount: outlets.filter((o) => o.segment === 'Never Billed').length,
    healthyCount: outlets.filter((o) => o.segment === 'Healthy').length,
    coolingCount: outlets.filter((o) => o.segment === 'Cooling').length,
    neverVisitedCodes: outlets.filter((o) => o.visitStats.rawCount === 0).map((o) => o.code),
    totalBillingRows: rawBilling.length,
    totalLegacyVisits: normalizedVisits.length,
    cleanLegacyVisits: normalizedVisits.filter((v) => v.severity === 'clean').length,
    warnLegacyVisits: normalizedVisits.filter((v) => v.severity === 'warn').length,
    highFlagLegacyVisits: normalizedVisits.filter((v) => v.severity === 'high').length,
    loopPairCount: loopPairs.size,
  };

  // Loop detail list for Manager Trust View
  const loopDetails = [...loopPairs]
    .map((key) => {
      const [bc, oc] = key.split('|');
      const b = bdmByCode.get(bc);
      const o = outletByCode.get(oc);
      const cnt = loopKeyCounts.get(key);
      return {
        bdmCode: bc,
        bdmName: b ? b.name : bc,
        bdmTerritory: b ? b.territory : 'Unknown',
        outletCode: oc,
        outletName: o ? o.name : oc,
        outletTown: o ? o.town : 'Unknown',
        sameTerritory: b && o ? b.territory === o.town : false,
        count: cnt,
        outletJulValue: o ? o.metrics.julValue : 0,
      };
    })
    .sort((a, b) => b.count - a.count || Number(a.sameTerritory) - Number(b.sameTerritory));

  // Time-allocation reality check: are legacy visits going to outlets that actually matter?
  const segmentOrder = ['At Risk', 'Dormant Bleeder', 'Cooling', 'Healthy', 'Never Billed'];
  const allocMap = new Map(segmentOrder.map((seg) => [seg, { segment: seg, outlets: 0, visits: 0, durationMins: 0, pctVisits: 0 }]));
  for (const o of outlets) {
    const slot = allocMap.get(o.segment);
    if (slot) slot.outlets++;
  }
  for (const v of normalizedVisits) {
    const o = outletByCode.get(v.outletCode);
    const seg = o ? o.segment : 'Never Billed';
    const slot = allocMap.get(seg);
    if (slot) {
      slot.visits++;
      slot.durationMins += v.durationMins || 0;
    }
  }
  const totalVisitRows = normalizedVisits.length || 1;
  const timeAllocation = segmentOrder.map((seg) => {
    const slot = allocMap.get(seg);
    return {
      ...slot,
      hours: Number((slot.durationMins / 60).toFixed(1)),
      pctVisits: Math.round((slot.visits / totalVisitRows) * 100),
    };
  });

  return {
    months: MONTHS,
    monthlyTotals: MONTHS.map((m) => monthlyTotalsMap.get(m)),
    bdms,
    bdmSummaries,
    outlets,
    outletByCode: priorityMap,
    visits: normalizedVisits,
    visitsByOutlet,
    duplicatePairs,
    nearbyPairs,
    anomalyCounts,
    loopDetails,
    timeAllocation,
    hygiene,
    getChecklistForType,
  };
}

module.exports = { loadAndAnalyzeData, analyzeDatasets, parseCsvText, normalizeTown, haversineMeters, MONTHS };
