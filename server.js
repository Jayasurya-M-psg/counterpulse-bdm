'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const { loadAndAnalyzeData, haversineMeters } = require('./lib/dataEngine');
const { CHECKLISTS, getChecklistForType } = require('./lib/checklists');
const { createStore } = require('./lib/store');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, 'data');
const PUBLIC_DIR = path.join(ROOT, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const data = loadAndAnalyzeData(DATA_DIR);
const store = createStore(DATA_DIR);

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 2 * 1024 * 1024) {
        reject(new Error('Payload too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function formatINRShort(num) {
  if (!num) return '₹0';
  if (num >= 10000000) return `₹${(num / 10000000).toFixed(2)} Cr`;
  if (num >= 100000) return `₹${(num / 100000).toFixed(2)} L`;
  return `₹${Math.round(num).toLocaleString('en-IN')}`;
}

function buildWhatsAppSummary(outlet, bdm, visit) {
  const lines = [
    `Hi ${outlet.ownerName !== 'Unknown owner' ? outlet.ownerName : outlet.name},`,
    `Thanks for your time at ${outlet.name} (${outlet.code}) today.`,
    '',
  ];
  if (visit.shopStatus === 'closed') {
    lines.push(`We stopped by today but the shop was closed. Will reconnect shortly.`);
  } else if (visit.shopStatus === 'owner_unavailable') {
    lines.push(`We visited today while you were away. Please let me know a good time to review this month's iPhone plan.`);
  } else {
    const jul = outlet.metrics.julUnits;
    const jun = outlet.metrics.junUnits;
    lines.push(`• Billing check: ${jun} units (Jun) → ${jul} units (Jul, ${formatINRShort(outlet.metrics.julValue)})`);
    if (visit.primaryBlocker && visit.primaryBlocker !== 'None' && visit.primaryBlocker !== 'On track') {
      lines.push(`• Key blocker noted: ${visit.primaryBlocker}`);
    }
    if (visit.supportAgreed && visit.supportAgreed !== 'None needed') {
      lines.push(`• Our support action: ${visit.supportAgreed}`);
    }
    if (visit.collectionPromised && visit.collectionPromised > 0) {
      lines.push(`• Payment plan: ${formatINRShort(visit.collectionPromised)}${visit.collectionDate ? ` by ${visit.collectionDate}` : ''}`);
    }
    if (visit.orderUnits && visit.orderUnits > 0) {
      lines.push(`• Next order target: ${visit.orderUnits} units${visit.orderValue ? ` (${formatINRShort(visit.orderValue)})` : ''}`);
    }
    if (visit.notes) {
      lines.push(`• Note: ${visit.notes}`);
    }
  }
  lines.push('', `— ${bdm.name} (${bdm.territory})`);
  return lines.join('\n');
}

function compactOutlet(o, verifiedByOutlet) {
  const newVisits = verifiedByOutlet.get(o.code) || [];
  return {
    code: o.code,
    name: o.name,
    rawName: o.rawName,
    nameMissing: o.nameMissing,
    type: o.type,
    town: o.town,
    rawTown: o.rawTown,
    ownerName: o.ownerName,
    phone: o.phone,
    phoneValid: o.phoneValid,
    onboarded: o.onboarded,
    creditDays: o.creditDays,
    creditLabel: o.creditLabel,
    lat: o.lat,
    lon: o.lon,
    hasGps: o.hasGps,
    masterStatus: o.masterStatus,
    assignedBdmCode: o.assignedBdmCode,
    assignedBdmName: o.assignedBdmName,
    billingSeries: o.billingSeries,
    metrics: o.metrics,
    segment: o.segment,
    priorityScore: o.priorityScore,
    priorityReason: o.priorityReason,
    statusMismatch: o.statusMismatch,
    statusMismatchNote: o.statusMismatchNote,
    duplicateOf: o.duplicateOf,
    duplicateGroup: o.duplicateGroup,
    duplicateReasons: o.duplicateReasons,
    isBranchLabel: o.isBranchLabel,
    nearbyCount: o.nearbyOutlets.length,
    wallSharer: o.wallSharer,
    visitStats: o.visitStats,
    verifiedVisitCount: newVisits.length,
    lastVerifiedVisitAt: newVisits.length > 0 ? newVisits[0].submittedAt : null,
  };
}

function handleApi(req, res, urlObj) {
  const pathname = urlObj.pathname;

  // GET /api/health
  if (req.method === 'GET' && pathname === '/api/health') {
    return sendJson(res, 200, {
      status: 'ok',
      storeEngine: store.engine,
      outlets: data.hygiene.totalOutletRows,
      legacyVisits: data.hygiene.totalLegacyVisits,
      verifiedVisits: store.listVisits().length,
    });
  }

  // GET /api/meta
  if (req.method === 'GET' && pathname === '/api/meta') {
    const allVerified = store.listVisits();
    const verifiedCountByBdm = new Map();
    for (const v of allVerified) {
      verifiedCountByBdm.set(v.bdmCode, (verifiedCountByBdm.get(v.bdmCode) || 0) + 1);
    }
    return sendJson(res, 200, {
      storeEngine: store.engine,
      months: data.months,
      monthlyTotals: data.monthlyTotals,
      hygiene: data.hygiene,
      anomalyCounts: data.anomalyCounts,
      checklists: CHECKLISTS,
      totalVerifiedVisits: allVerified.length,
      bdms: data.bdmSummaries.map((b) => ({
        ...b,
        newVerifiedVisits: verifiedCountByBdm.get(b.code) || 0,
      })),
    });
  }

  // GET /api/bdm/:code/beat
  const beatMatch = pathname.match(/^\/api\/bdm\/([^/]+)\/beat$/);
  if (req.method === 'GET' && beatMatch) {
    const bdmCode = decodeURIComponent(beatMatch[1]);
    const bdm = data.bdmSummaries.find((b) => b.code === bdmCode);
    if (!bdm) return sendJson(res, 404, { error: `Unknown BDM code: ${bdmCode}` });

    const filter = (urlObj.searchParams.get('filter') || 'all').toLowerCase();
    const search = (urlObj.searchParams.get('search') || '').trim().toLowerCase();
    const dedup = urlObj.searchParams.get('dedup') === '1';

    const bdmVerified = store.listVisits({ bdmCode });
    const verifiedByOutlet = new Map();
    for (const v of bdmVerified) {
      if (!verifiedByOutlet.has(v.outletCode)) verifiedByOutlet.set(v.outletCode, []);
      verifiedByOutlet.get(v.outletCode).push(v);
    }

    const followUps = store.listFollowUps({ bdmCode });
    const openFollowUpCodes = new Set(followUps.filter((f) => f.status === 'open').map((f) => f.outletCode));

    let list = data.outlets.filter((o) => o.assignedBdmCode === bdmCode);
    if (dedup) {
      list = list.filter((o) => !o.duplicateOf);
    }

    const counts = {
      all: list.length,
      atRisk: list.filter((o) => o.segment === 'At Risk').length,
      bleeders: list.filter((o) => o.segment === 'At Risk' || o.segment === 'Dormant Bleeder').length,
      wallSharers: list.filter((o) => o.wallSharer).length,
      duplicates: list.filter((o) => o.duplicateGroup.length > 1).length,
      mismatch: list.filter((o) => o.statusMismatch).length,
      noGps: list.filter((o) => !o.hasGps).length,
      pendingActions: list.filter((o) => openFollowUpCodes.has(o.code)).length,
      healthy: list.filter((o) => o.segment === 'Healthy').length,
    };

    if (filter === 'atrisk') list = list.filter((o) => o.segment === 'At Risk');
    else if (filter === 'bleeders') list = list.filter((o) => o.segment === 'At Risk' || o.segment === 'Dormant Bleeder');
    else if (filter === 'wallsharers') list = list.filter((o) => o.wallSharer);
    else if (filter === 'duplicates') list = list.filter((o) => o.duplicateGroup.length > 1);
    else if (filter === 'mismatch') list = list.filter((o) => o.statusMismatch);
    else if (filter === 'nogps') list = list.filter((o) => !o.hasGps);
    else if (filter === 'pending') list = list.filter((o) => openFollowUpCodes.has(o.code));
    else if (filter === 'healthy') list = list.filter((o) => o.segment === 'Healthy');

    if (search) {
      list = list.filter(
        (o) =>
          o.code.toLowerCase().includes(search) ||
          o.name.toLowerCase().includes(search) ||
          o.ownerName.toLowerCase().includes(search) ||
          o.type.toLowerCase().includes(search) ||
          o.rawTown.toLowerCase().includes(search)
      );
    }

    list.sort((a, b) => b.priorityScore - a.priorityScore || b.metrics.totalValue - a.metrics.totalValue);

    return sendJson(res, 200, {
      bdm: {
        ...bdm,
        newVerifiedVisits: bdmVerified.length,
      },
      counts,
      outlets: list.map((o) => compactOutlet(o, verifiedByOutlet)),
      followUps,
      recentVerifiedVisits: bdmVerified.slice(0, 15),
    });
  }

  // GET /api/outlet/:code
  const outletMatch = pathname.match(/^\/api\/outlet\/([^/]+)$/);
  if (req.method === 'GET' && outletMatch) {
    const code = decodeURIComponent(outletMatch[1]);
    const outlet = data.outletByCode.get(code);
    if (!outlet) return sendJson(res, 404, { error: `Unknown outlet code: ${code}` });

    const verifiedVisits = store.listVisits({ outletCode: code });
    const legacyVisits = [...(data.visitsByOutlet.get(code) || [])].sort((a, b) =>
      b.visitDate.localeCompare(a.visitDate)
    );
    const duplicatePeers = outlet.duplicateGroup
      .filter((c) => c !== code)
      .map((c) => data.outletByCode.get(c))
      .filter(Boolean)
      .map((peer) => ({
        code: peer.code,
        name: peer.name,
        type: peer.type,
        masterStatus: peer.masterStatus,
        hasGps: peer.hasGps,
        julUnits: peer.metrics.julUnits,
        julValue: peer.metrics.julValue,
        totalValue: peer.metrics.totalValue,
        rawVisitCount: peer.visitStats.rawCount,
        isBranchLabel: peer.isBranchLabel,
        _rawLine: peer._rawLine,
      }));

    const followUps = store.listFollowUps().filter((f) => f.outletCode === code);

    return sendJson(res, 200, {
      outlet: {
        ...outlet,
        verifiedVisitCount: verifiedVisits.length,
      },
      checklist: getChecklistForType(outlet.type),
      duplicatePeers,
      legacyVisits,
      verifiedVisits,
      followUps,
    });
  }

  // GET /api/nearby?outlet=OA0169&radius=500
  if (req.method === 'GET' && pathname === '/api/nearby') {
    const code = urlObj.searchParams.get('outlet') || '';
    const refOutlet = data.outletByCode.get(code);
    if (!refOutlet) return sendJson(res, 404, { error: 'Outlet not found' });
    const radius = Math.min(2000, Math.max(50, Number(urlObj.searchParams.get('radius')) || 500));

    if (!refOutlet.hasGps) {
      return sendJson(res, 200, {
        hasGps: false,
        note: 'This outlet has no GPS coordinates in outlets.csv. Use owner + billing-history confirmation instead.',
        candidates: [
          {
            code: refOutlet.code,
            name: refOutlet.name,
            ownerName: refOutlet.ownerName,
            type: refOutlet.type,
            distanceM: null,
            julUnits: refOutlet.metrics.julUnits,
            julValue: refOutlet.metrics.julValue,
            creditLabel: refOutlet.creditLabel,
            isSelected: true,
            isDuplicate: Boolean(refOutlet.duplicateOf),
            isBranchLabel: refOutlet.isBranchLabel,
          },
        ],
      });
    }

    const candidates = data.outlets
      .filter((o) => o.hasGps && o.town === refOutlet.town)
      .map((o) => ({
        code: o.code,
        name: o.name,
        ownerName: o.ownerName,
        type: o.type,
        distanceM: Math.round(haversineMeters(refOutlet.lat, refOutlet.lon, o.lat, o.lon)),
        julUnits: o.metrics.julUnits,
        julValue: o.metrics.julValue,
        creditLabel: o.creditLabel,
        isSelected: o.code === refOutlet.code,
        isDuplicate: o.duplicateGroup.length > 1,
        isBranchLabel: o.isBranchLabel,
        samePin: o.lat === refOutlet.lat && o.lon === refOutlet.lon && o.code !== refOutlet.code,
      }))
      .filter((c) => c.distanceM <= radius)
      .sort((a, b) => a.distanceM - b.distanceM || Number(b.isSelected) - Number(a.isSelected));

    return sendJson(res, 200, { hasGps: true, radius, candidates });
  }

  // POST /api/visits
  if (req.method === 'POST' && pathname === '/api/visits') {
    readJsonBody(req)
      .then((body) => {
        const bdm = data.bdms.find((b) => b.code === body.bdmCode);
        const outlet = data.outletByCode.get(body.outletCode);
        if (!bdm) return sendJson(res, 400, { error: 'Valid bdmCode is required' });
        if (!outlet) return sendJson(res, 400, { error: 'Valid outletCode is required' });

        const shopStatus = ['open', 'closed', 'owner_unavailable'].includes(body.shopStatus)
          ? body.shopStatus
          : 'open';
        const isQuickExit = shopStatus !== 'open';
        const checklistDef = getChecklistForType(outlet.type);

        let checklistEntries = [];
        if (!isQuickExit) {
          const incoming = Array.isArray(body.checklist) ? body.checklist : [];
          if (incoming.length > 5) {
            return sendJson(res, 400, { error: 'Checklist cannot exceed 5 items.' });
          }
          checklistEntries = checklistDef.items.map((def) => {
            const found = incoming.find((x) => x.id === def.id) || {};
            return {
              id: def.id,
              title: def.title,
              category: def.category,
              status: ['done', 'blocker', 'skipped'].includes(found.status) ? found.status : 'skipped',
              value: found.value || '',
              amount: found.amount ?? null,
              units: found.units ?? null,
              date: found.date || '',
            };
          });
        }

        const doneCount = checklistEntries.filter((x) => x.status === 'done' || x.status === 'blocker').length;
        const nowIso = new Date().toISOString();
        const checkInAt = body.checkInAt && !Number.isNaN(Date.parse(body.checkInAt)) ? body.checkInAt : nowIso;
        const elapsedMins = Math.max(0, Math.round((Date.parse(nowIso) - Date.parse(checkInAt)) / 60000));
        const durationMins = isQuickExit ? 0 : Math.max(1, Math.min(180, Number(body.durationMins) || elapsedMins || 1));

        const blockerEntry = checklistEntries.find((x) => x.category === 'Diagnosis');
        const orderEntry = checklistEntries.find((x) => x.category === 'Order');
        const collectionEntry = checklistEntries.find((x) => x.category === 'Collection');

        const primaryBlocker = body.primaryBlocker || (blockerEntry ? blockerEntry.value : '');
        const orderUnits = body.orderUnits != null ? Number(body.orderUnits) : orderEntry?.units ? Number(orderEntry.units) : null;
        const orderValue = body.orderValue != null ? Number(body.orderValue) : orderEntry?.amount ? Number(orderEntry.amount) : null;
        const collectionPromised =
          body.collectionPromised != null
            ? Number(body.collectionPromised)
            : collectionEntry?.amount
            ? Number(collectionEntry.amount)
            : null;
        const collectionDate = body.collectionDate || (collectionEntry ? collectionEntry.date : '');

        const draft = {
          bdmCode: bdm.code,
          bdmName: bdm.name,
          outletCode: outlet.code,
          outletName: outlet.name,
          outletType: outlet.type,
          outletTown: outlet.town,
          visitMode: isQuickExit ? 'quick_exit' : 'full',
          verificationMethod: body.verificationMethod || (outlet.hasGps ? 'cluster_confirmed' : 'manual_no_gps'),
          gpsDistanceM: body.gpsDistanceM != null ? Number(body.gpsDistanceM) : null,
          disambiguationNote: (body.disambiguationNote || '').trim(),
          ownerPresent: shopStatus === 'open' ? Boolean(body.ownerPresent !== false) : false,
          shopStatus,
          checkInAt,
          submittedAt: nowIso,
          durationMins,
          checklist: checklistEntries,
          checklistDoneCount: doneCount,
          checklistTotalCount: isQuickExit ? 0 : checklistDef.items.length,
          primaryBlocker,
          supportAgreed: isQuickExit ? '' : (body.supportAgreed || '').trim(),
          orderUnits: Number.isFinite(orderUnits) && orderUnits > 0 ? orderUnits : null,
          orderValue: Number.isFinite(orderValue) && orderValue > 0 ? orderValue : null,
          collectionPromised: Number.isFinite(collectionPromised) && collectionPromised > 0 ? collectionPromised : null,
          collectionDate,
          notes: (body.notes || '').trim(),
          clientOfflineId: body.clientOfflineId || null,
        };
        draft.whatsappSummary = buildWhatsAppSummary(outlet, bdm, draft);

        const saved = store.saveVisit(draft);
        return sendJson(res, 201, { visit: saved });
      })
      .catch((err) => sendJson(res, 400, { error: err.message }));
    return;
  }

  // GET /api/visits/verified
  if (req.method === 'GET' && pathname === '/api/visits/verified') {
    const bdmCode = urlObj.searchParams.get('bdm') || undefined;
    return sendJson(res, 200, { visits: store.listVisits({ bdmCode }) });
  }

  // PATCH /api/followups/:id
  const fuMatch = pathname.match(/^\/api\/followups\/([^/]+)$/);
  if (req.method === 'PATCH' && fuMatch) {
    readJsonBody(req)
      .then((body) => {
        const updated = store.toggleFollowUp(decodeURIComponent(fuMatch[1]), body.status);
        if (!updated) return sendJson(res, 404, { error: 'Follow-up not found' });
        return sendJson(res, 200, { followUp: updated });
      })
      .catch((err) => sendJson(res, 400, { error: err.message }));
    return;
  }

  // GET /api/manager/overview
  if (req.method === 'GET' && pathname === '/api/manager/overview') {
    const anomalyFilter = (urlObj.searchParams.get('flag') || 'all').toUpperCase();
    const bdmFilter = urlObj.searchParams.get('bdm') || 'all';
    const mapTown = urlObj.searchParams.get('town') || 'Madurai';
    const allVerified = store.listVisits();
    const allFollowUps = store.listFollowUps();
    const collectionFollowUps = allFollowUps.filter((f) => String(f.title || '').startsWith('Collect ₹'));
    const collectionSummary = {
      promisedTotal: allVerified.reduce((s, v) => s + (Number(v.collectionPromised) || 0), 0),
      promisedCount: allVerified.filter((v) => Number(v.collectionPromised) > 0).length,
      openCount: collectionFollowUps.filter((f) => f.status === 'open').length,
      doneCount: collectionFollowUps.filter((f) => f.status === 'done').length,
      orderUnitsTotal: allVerified.reduce((s, v) => s + (Number(v.orderUnits) || 0), 0),
      orderValueTotal: allVerified.reduce((s, v) => s + (Number(v.orderValue) || 0), 0),
    };

    const verifiedCountByBdm = new Map();
    for (const v of allVerified) {
      verifiedCountByBdm.set(v.bdmCode, (verifiedCountByBdm.get(v.bdmCode) || 0) + 1);
    }

    let flaggedVisits = data.visits.filter((v) => v.severity !== 'clean');
    if (bdmFilter !== 'all') flaggedVisits = flaggedVisits.filter((v) => v.bdmCode === bdmFilter);
    if (anomalyFilter !== 'ALL') {
      flaggedVisits = flaggedVisits.filter((v) => v.flags.some((f) => f.code === anomalyFilter));
    }
    // Put high severity first, then newest
    flaggedVisits.sort((a, b) => {
      const rank = { high: 0, warn: 1, clean: 2 };
      return rank[a.severity] - rank[b.severity] || b.flags.length - a.flags.length || b.visitDate.localeCompare(a.visitDate);
    });

    const statusMismatches = data.outlets
      .filter((o) => o.statusMismatch)
      .sort((a, b) => Math.max(b.metrics.julValue, b.metrics.totalValue) - Math.max(a.metrics.julValue, a.metrics.totalValue))
      .slice(0, 60)
      .map((o) => ({
        code: o.code,
        name: o.name,
        town: o.town,
        type: o.type,
        masterStatus: o.masterStatus,
        julUnits: o.metrics.julUnits,
        julValue: o.metrics.julValue,
        totalValue: o.metrics.totalValue,
        note: o.statusMismatchNote,
        segment: o.segment,
      }));

    const townOutlets = data.outlets
      .filter((o) => o.town === mapTown && o.hasGps)
      .map((o) => ({
        code: o.code,
        name: o.name,
        lat: o.lat,
        lon: o.lon,
        type: o.type,
        segment: o.segment,
        julValue: o.metrics.julValue,
        wallSharer: o.wallSharer,
        nearbyCount: o.nearbyOutlets.length,
        hasDuplicatePin: o.duplicateGroup.length > 1,
        duplicateGroup: o.duplicateGroup,
      }));

    const townPairs = data.nearbyPairs
      .filter((p) => p.town === mapTown)
      .sort((a, b) => a.distanceM - b.distanceM);

    // Billing coverage breakdown
    const revenueAtRisk = data.outlets
      .filter((o) => o.segment === 'At Risk' || o.segment === 'Dormant Bleeder')
      .reduce((s, o) => s + o.metrics.totalValue, 0);

    // Deduplicated monthly comparison
    const dupCodeSet = new Set(data.duplicatePairs.map((p) => p.duplicateCode));
    const billingMonthlyDedup = data.months.map((m) => {
      let billingOutlets = 0;
      let value = 0;
      let units = 0;
      for (const o of data.outlets) {
        if (dupCodeSet.has(o.code)) continue;
        const entry = o.billingSeries.find((x) => x.month === m);
        if (entry && entry.units > 0) {
          billingOutlets++;
          value += entry.value;
          units += entry.units;
        }
      }
      return { month: m, billingOutlets, units, value };
    });

    const missingNames = data.outlets
      .filter((o) => o.nameMissing)
      .map((o) => ({ code: o.code, town: o.town, ownerName: o.ownerName, rawVisitCount: o.visitStats.rawCount, _rawLine: o._rawLine }));

    return sendJson(res, 200, {
      storeEngine: store.engine,
      hygiene: data.hygiene,
      anomalyCounts: data.anomalyCounts,
      monthlyTotals: data.monthlyTotals,
      billingMonthlyDedup,
      revenueAtRisk,
      bdms: data.bdmSummaries.map((b) => ({
        ...b,
        newVerifiedVisits: verifiedCountByBdm.get(b.code) || 0,
      })),
      loopDetails: data.loopDetails,
      timeAllocation: data.timeAllocation,
      duplicatePairs: data.duplicatePairs,
      statusMismatches,
      missingNames,
      flaggedVisitsTotal: flaggedVisits.length,
      flaggedVisits: flaggedVisits.slice(0, 80),
      verifiedVisits: allVerified.slice(0, 50),
      collectionSummary,
      mapTown,
      towns: data.bdms.map((b) => b.territory),
      townOutlets,
      townPairs,
    });
  }

  return sendJson(res, 404, { error: 'Not found' });
}

function serveStatic(req, res, pathname) {
  let filePath = pathname === '/' ? '/index.html' : pathname;
  filePath = path.normalize(filePath).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(PUBLIC_DIR, filePath);
  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  fs.readFile(fullPath, (err, content) => {
    if (err) {
      if (err.code === 'ENOENT') {
        fs.readFile(path.join(PUBLIC_DIR, 'index.html'), (err2, html) => {
          if (err2) {
            res.writeHead(404);
            res.end('Not found');
          } else {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(html);
          }
        });
      } else {
        res.writeHead(500);
        res.end('Internal server error');
      }
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    res.end(content);
  });
}

const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (urlObj.pathname.startsWith('/api/')) {
    return handleApi(req, res, urlObj);
  }
  return serveStatic(req, res, urlObj.pathname);
});

server.listen(PORT, HOST, () => {
  console.log(`\nCounterPulse running at http://localhost:${PORT} (bound to ${HOST}:${PORT})`);
  console.log(`  Store engine : ${store.engine}`);
  console.log(`  Outlets      : ${data.hygiene.totalOutletRows} rows (${data.hygiene.uniqueOutlets} unique, ${data.hygiene.duplicatePairsCount} duplicate/branch pairs)`);
  console.log(`  Billing rows : ${data.hygiene.totalBillingRows} (Feb ${data.monthlyTotals[0].billingOutlets} → Jul ${data.monthlyTotals[5].billingOutlets} billing outlets)`);
  console.log(`  Legacy visits: ${data.hygiene.totalLegacyVisits} (${data.hygiene.highFlagLegacyVisits} high-severity trust flags, ${data.hygiene.loopPairCount} weekly exact-hour loops)\n`);
});
