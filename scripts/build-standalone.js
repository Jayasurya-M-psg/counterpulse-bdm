'use strict';

/**
 * Builds a single, 100% self-contained HTML file (dist/index.html) that runs
 * the complete CounterPulse application directly in any browser with zero server,
 * zero Node.js install, and zero external requests.
 *
 * Works when:
 *  - Double-clicked directly from disk (file://)
 *  - Hosted on GitHub Pages, Netlify Drop, Cloudflare Pages, or Vercel
 *  - Shared as a single file over email/WhatsApp/Drive
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const PUBLIC_DIR = path.join(ROOT, 'public');
const LIB_DIR = path.join(ROOT, 'lib');
const DIST_DIR = path.join(ROOT, 'dist');

function escapeScriptTag(str) {
  return String(str).replace(/<\/script/gi, '<\\/script');
}

function stripNodeBoilerplate(code, name) {
  let out = code
    .replace(/^'use strict';\s*/m, '')
    .replace(/const fs = require\('fs'\);\s*/g, '')
    .replace(/const path = require\('path'\);\s*/g, '')
    .replace(/const \{ getChecklistForType \} = require\('\.\/checklists'\);\s*/g, '')
    .replace(/module\.exports\s*=\s*\{[\s\S]*?\};\s*$/m, '');

  // Guard loadAndAnalyzeData so it stays harmless in browser mode
  if (name === 'dataEngine') {
    out = out.replace(
      /function readCsv\(filePath\) \{[\s\S]*?\n\}/,
      'function readCsv() { throw new Error("readCsv is server-only"); }'
    );
    out = out.replace(
      /function loadAndAnalyzeData\(dataDir\) \{[\s\S]*?\n\}/,
      'function loadAndAnalyzeData() { throw new Error("loadAndAnalyzeData is server-only"); }'
    );
  }
  return out;
}

const rawHtml = fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf8');
const rawCss = fs.readFileSync(path.join(PUBLIC_DIR, 'styles.css'), 'utf8');
const rawAppJs = fs.readFileSync(path.join(PUBLIC_DIR, 'app.js'), 'utf8');
const checklistsJs = stripNodeBoilerplate(fs.readFileSync(path.join(LIB_DIR, 'checklists.js'), 'utf8'), 'checklists');
const dataEngineJs = stripNodeBoilerplate(fs.readFileSync(path.join(LIB_DIR, 'dataEngine.js'), 'utf8'), 'dataEngine');

const embeddedCsvs = {
  bdms: fs.readFileSync(path.join(DATA_DIR, 'bdms.csv'), 'utf8'),
  outlets: fs.readFileSync(path.join(DATA_DIR, 'outlets.csv'), 'utf8'),
  billing: fs.readFileSync(path.join(DATA_DIR, 'billing-monthly.csv'), 'utf8'),
  visits: fs.readFileSync(path.join(DATA_DIR, 'visit-log.csv'), 'utf8'),
};

const browserBackendShim = `
(function() {
  'use strict';
  const __EMBEDDED_CSVS__ = ${escapeScriptTag(JSON.stringify(embeddedCsvs))};

  const __checklistsMod = (function() {
    ${checklistsJs}
    return { CHECKLISTS, getChecklistForType };
  })();

  const { CHECKLISTS, getChecklistForType } = __checklistsMod;

  const __engineMod = (function() {
    ${dataEngineJs}
    return { analyzeDatasets, parseCsvText, haversineMeters, MONTHS };
  })();

  const data = __engineMod.analyzeDatasets({
    rawBdms: __engineMod.parseCsvText(__EMBEDDED_CSVS__.bdms),
    rawOutlets: __engineMod.parseCsvText(__EMBEDDED_CSVS__.outlets),
    rawBilling: __engineMod.parseCsvText(__EMBEDDED_CSVS__.billing),
    rawVisits: __engineMod.parseCsvText(__EMBEDDED_CSVS__.visits),
  });

  const STORE_KEY = 'counterpulse_standalone_store_v1';
  const STORE_ENGINE = 'Browser LocalStorage (Standalone)';
  let memoryFallback = { visits: [], followUps: [] };

  function loadState() {
    try {
      const raw = window.localStorage.getItem(STORE_KEY);
      if (!raw) return { visits: [], followUps: [] };
      const parsed = JSON.parse(raw);
      return {
        visits: Array.isArray(parsed.visits) ? parsed.visits : [],
        followUps: Array.isArray(parsed.followUps) ? parsed.followUps : [],
      };
    } catch {
      return memoryFallback;
    }
  }

  function saveState(state) {
    memoryFallback = state;
    try {
      window.localStorage.setItem(STORE_KEY, JSON.stringify(state));
    } catch {
      // ignore quota or file:// restrictions
    }
  }

  function uid(prefix) {
    const rand = Math.random().toString(16).slice(2, 10).toUpperCase();
    return prefix + '-' + rand;
  }

  function formatINRShort(num) {
    if (!num) return '₹0';
    if (num >= 10000000) return '₹' + (num / 10000000).toFixed(2) + ' Cr';
    if (num >= 100000) return '₹' + (num / 100000).toFixed(2) + ' L';
    return '₹' + Math.round(num).toLocaleString('en-IN');
  }

  function buildWhatsAppSummary(outlet, bdm, visit) {
    const lines = [
      'Hi ' + (outlet.ownerName !== 'Unknown owner' ? outlet.ownerName : outlet.name) + ',',
      'Thanks for your time at ' + outlet.name + ' (' + outlet.code + ') today.',
      '',
    ];
    if (visit.shopStatus === 'closed') {
      lines.push('We stopped by today but the shop was closed. Will reconnect shortly.');
    } else if (visit.shopStatus === 'owner_unavailable') {
      lines.push("We visited today while you were away. Please let me know a good time to review this month's iPhone plan.");
    } else {
      const jul = outlet.metrics.julUnits;
      const jun = outlet.metrics.junUnits;
      lines.push('• Billing check: ' + jun + ' units (Jun) → ' + jul + ' units (Jul, ' + formatINRShort(outlet.metrics.julValue) + ')');
      if (visit.primaryBlocker && visit.primaryBlocker !== 'None' && visit.primaryBlocker !== 'On track') {
        lines.push('• Key blocker noted: ' + visit.primaryBlocker);
      }
      if (visit.supportAgreed && visit.supportAgreed !== 'None needed') {
        lines.push('• Our support action: ' + visit.supportAgreed);
      }
      if (visit.collectionPromised && visit.collectionPromised > 0) {
        lines.push('• Payment plan: ' + formatINRShort(visit.collectionPromised) + (visit.collectionDate ? ' by ' + visit.collectionDate : ''));
      }
      if (visit.orderUnits && visit.orderUnits > 0) {
        lines.push('• Next order target: ' + visit.orderUnits + ' units' + (visit.orderValue ? ' (' + formatINRShort(visit.orderValue) + ')' : ''));
      }
      if (visit.notes) {
        lines.push('• Note: ' + visit.notes);
      }
    }
    lines.push('', '— ' + bdm.name + ' (' + bdm.territory + ')');
    return lines.join('\\n');
  }

  const store = {
    engine: STORE_ENGINE,
    listVisits({ bdmCode, outletCode } = {}) {
      let items = loadState().visits;
      if (bdmCode) items = items.filter((v) => v.bdmCode === bdmCode);
      if (outletCode) items = items.filter((v) => v.outletCode === outletCode);
      return items;
    },
    listFollowUps({ bdmCode, status } = {}) {
      let items = loadState().followUps;
      if (bdmCode) items = items.filter((f) => f.bdmCode === bdmCode);
      if (status) items = items.filter((f) => f.status === status);
      return items;
    },
    saveVisit(payload) {
      const state = loadState();
      if (payload.clientOfflineId) {
        const dup = state.visits.find((v) => v.clientOfflineId === payload.clientOfflineId);
        if (dup) return dup;
      }
      const record = { ...payload, id: uid('NV') };
      state.visits.unshift(record);
      const addFu = (title, dueDate) => {
        state.followUps.unshift({
          id: uid('FU'),
          visitId: record.id,
          bdmCode: record.bdmCode,
          outletCode: record.outletCode,
          outletName: record.outletName,
          title,
          dueDate: dueDate || null,
          status: 'open',
          createdAt: new Date().toISOString(),
        });
      };
      if (record.collectionPromised && record.collectionPromised > 0) {
        addFu('Collect ₹' + Math.round(record.collectionPromised).toLocaleString('en-IN') + ' promised payment', record.collectionDate || null);
      } else if (record.supportAgreed && record.supportAgreed !== 'None needed') {
        addFu('Deliver support: ' + record.supportAgreed, null);
      } else if (record.primaryBlocker && record.primaryBlocker !== 'None' && record.primaryBlocker !== 'On track') {
        addFu('Resolve blocker: ' + record.primaryBlocker, null);
      } else if (record.shopStatus !== 'open') {
        addFu('Re-attempt visit (' + (record.shopStatus === 'closed' ? 'Shop was closed' : 'Owner unavailable') + ')', null);
      }
      saveState(state);
      return record;
    },
    toggleFollowUp(id, status) {
      const state = loadState();
      const hit = state.followUps.find((f) => f.id === id);
      if (!hit) return null;
      hit.status = status === 'done' ? 'done' : 'open';
      saveState(state);
      return hit;
    },
  };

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

  function makeResponse(status, payload) {
    const body = JSON.stringify(payload);
    return Promise.resolve({
      ok: status >= 200 && status < 300,
      status,
      json: () => Promise.resolve(JSON.parse(body)),
      text: () => Promise.resolve(body),
    });
  }

  function handleLocalApi(method, urlObj, rawBody) {
    const pathname = urlObj.pathname;

    if (method === 'GET' && pathname === '/api/health') {
      return makeResponse(200, {
        status: 'ok',
        storeEngine: store.engine,
        outlets: data.hygiene.totalOutletRows,
        legacyVisits: data.hygiene.totalLegacyVisits,
        verifiedVisits: store.listVisits().length,
      });
    }

    if (method === 'GET' && pathname === '/api/meta') {
      const allVerified = store.listVisits();
      const verifiedCountByBdm = new Map();
      for (const v of allVerified) verifiedCountByBdm.set(v.bdmCode, (verifiedCountByBdm.get(v.bdmCode) || 0) + 1);
      return makeResponse(200, {
        storeEngine: store.engine,
        months: data.months,
        monthlyTotals: data.monthlyTotals,
        hygiene: data.hygiene,
        anomalyCounts: data.anomalyCounts,
        checklists: CHECKLISTS,
        totalVerifiedVisits: allVerified.length,
        bdms: data.bdmSummaries.map((b) => ({ ...b, newVerifiedVisits: verifiedCountByBdm.get(b.code) || 0 })),
      });
    }

    const beatMatch = pathname.match(/^\\/api\\/bdm\\/([^/]+)\\/beat$/);
    if (method === 'GET' && beatMatch) {
      const bdmCode = decodeURIComponent(beatMatch[1]);
      const bdm = data.bdmSummaries.find((b) => b.code === bdmCode);
      if (!bdm) return makeResponse(404, { error: 'Unknown BDM code: ' + bdmCode });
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
      if (dedup) list = list.filter((o) => !o.duplicateOf);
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
        list = list.filter((o) =>
          o.code.toLowerCase().includes(search) ||
          o.name.toLowerCase().includes(search) ||
          o.ownerName.toLowerCase().includes(search) ||
          o.type.toLowerCase().includes(search) ||
          o.rawTown.toLowerCase().includes(search)
        );
      }
      list.sort((a, b) => b.priorityScore - a.priorityScore || b.metrics.totalValue - a.metrics.totalValue);
      return makeResponse(200, {
        bdm: { ...bdm, newVerifiedVisits: bdmVerified.length },
        counts,
        outlets: list.map((o) => compactOutlet(o, verifiedByOutlet)),
        followUps,
        recentVerifiedVisits: bdmVerified.slice(0, 15),
      });
    }

    const outletMatch = pathname.match(/^\\/api\\/outlet\\/([^/]+)$/);
    if (method === 'GET' && outletMatch) {
      const code = decodeURIComponent(outletMatch[1]);
      const outlet = data.outletByCode.get(code);
      if (!outlet) return makeResponse(404, { error: 'Unknown outlet code: ' + code });
      const verifiedVisits = store.listVisits({ outletCode: code });
      const legacyVisits = [...(data.visitsByOutlet.get(code) || [])].sort((a, b) => b.visitDate.localeCompare(a.visitDate));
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
      return makeResponse(200, {
        outlet: { ...outlet, verifiedVisitCount: verifiedVisits.length },
        checklist: getChecklistForType(outlet.type),
        duplicatePeers,
        legacyVisits,
        verifiedVisits,
        followUps,
      });
    }

    if (method === 'GET' && pathname === '/api/nearby') {
      const code = urlObj.searchParams.get('outlet') || '';
      const refOutlet = data.outletByCode.get(code);
      if (!refOutlet) return makeResponse(404, { error: 'Outlet not found' });
      const radius = Math.min(2000, Math.max(50, Number(urlObj.searchParams.get('radius')) || 500));
      if (!refOutlet.hasGps) {
        return makeResponse(200, {
          hasGps: false,
          note: 'This outlet has no GPS coordinates in outlets.csv. Use owner + billing-history confirmation instead.',
          candidates: [{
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
          }],
        });
      }
      const candidates = data.outlets
        .filter((o) => o.hasGps && o.town === refOutlet.town)
        .map((o) => ({
          code: o.code,
          name: o.name,
          ownerName: o.ownerName,
          type: o.type,
          distanceM: Math.round(__engineMod.haversineMeters(refOutlet.lat, refOutlet.lon, o.lat, o.lon)),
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
      return makeResponse(200, { hasGps: true, radius, candidates });
    }

    if (method === 'POST' && pathname === '/api/visits') {
      const body = rawBody ? JSON.parse(rawBody) : {};
      const bdm = data.bdms.find((b) => b.code === body.bdmCode);
      const outlet = data.outletByCode.get(body.outletCode);
      if (!bdm) return makeResponse(400, { error: 'Valid bdmCode is required' });
      if (!outlet) return makeResponse(400, { error: 'Valid outletCode is required' });
      const shopStatus = ['open', 'closed', 'owner_unavailable'].includes(body.shopStatus) ? body.shopStatus : 'open';
      const isQuickExit = shopStatus !== 'open';
      const checklistDef = getChecklistForType(outlet.type);
      let checklistEntries = [];
      if (!isQuickExit) {
        const incoming = Array.isArray(body.checklist) ? body.checklist : [];
        if (incoming.length > 5) return makeResponse(400, { error: 'Checklist cannot exceed 5 items.' });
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
      const collectionPromised = body.collectionPromised != null ? Number(body.collectionPromised) : collectionEntry?.amount ? Number(collectionEntry.amount) : null;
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
      return makeResponse(201, { visit: store.saveVisit(draft) });
    }

    if (method === 'GET' && pathname === '/api/visits/verified') {
      const bdmCode = urlObj.searchParams.get('bdm') || undefined;
      return makeResponse(200, { visits: store.listVisits({ bdmCode }) });
    }

    const fuMatch = pathname.match(/^\\/api\\/followups\\/([^/]+)$/);
    if (method === 'PATCH' && fuMatch) {
      const body = rawBody ? JSON.parse(rawBody) : {};
      const updated = store.toggleFollowUp(decodeURIComponent(fuMatch[1]), body.status);
      if (!updated) return makeResponse(404, { error: 'Follow-up not found' });
      return makeResponse(200, { followUp: updated });
    }

    if (method === 'GET' && pathname === '/api/manager/overview') {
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
      for (const v of allVerified) verifiedCountByBdm.set(v.bdmCode, (verifiedCountByBdm.get(v.bdmCode) || 0) + 1);
      let flaggedVisits = data.visits.filter((v) => v.severity !== 'clean');
      if (bdmFilter !== 'all') flaggedVisits = flaggedVisits.filter((v) => v.bdmCode === bdmFilter);
      if (anomalyFilter !== 'ALL') flaggedVisits = flaggedVisits.filter((v) => v.flags.some((f) => f.code === anomalyFilter));
      flaggedVisits.sort((a, b) => {
        const rank = { high: 0, warn: 1, clean: 2 };
        return rank[a.severity] - rank[b.severity] || b.flags.length - a.flags.length || b.visitDate.localeCompare(a.visitDate);
      });
      const statusMismatches = data.outlets
        .filter((o) => o.statusMismatch)
        .sort((a, b) => Math.max(b.metrics.julValue, b.metrics.totalValue) - Math.max(a.metrics.julValue, a.metrics.totalValue))
        .slice(0, 60)
        .map((o) => ({
          code: o.code, name: o.name, town: o.town, type: o.type, masterStatus: o.masterStatus,
          julUnits: o.metrics.julUnits, julValue: o.metrics.julValue, totalValue: o.metrics.totalValue,
          note: o.statusMismatchNote, segment: o.segment,
        }));
      const townOutlets = data.outlets
        .filter((o) => o.town === mapTown && o.hasGps)
        .map((o) => ({
          code: o.code, name: o.name, lat: o.lat, lon: o.lon, type: o.type, segment: o.segment,
          julValue: o.metrics.julValue, wallSharer: o.wallSharer, nearbyCount: o.nearbyOutlets.length,
          hasDuplicatePin: o.duplicateGroup.length > 1, duplicateGroup: o.duplicateGroup,
        }));
      const townPairs = data.nearbyPairs.filter((p) => p.town === mapTown).sort((a, b) => a.distanceM - b.distanceM);
      const revenueAtRisk = data.outlets
        .filter((o) => o.segment === 'At Risk' || o.segment === 'Dormant Bleeder')
        .reduce((s, o) => s + o.metrics.totalValue, 0);
      const dupCodeSet = new Set(data.duplicatePairs.map((p) => p.duplicateCode));
      const billingMonthlyDedup = data.months.map((m) => {
        let billingOutlets = 0, value = 0, units = 0;
        for (const o of data.outlets) {
          if (dupCodeSet.has(o.code)) continue;
          const entry = o.billingSeries.find((x) => x.month === m);
          if (entry && entry.units > 0) { billingOutlets++; value += entry.value; units += entry.units; }
        }
        return { month: m, billingOutlets, units, value };
      });
      const missingNames = data.outlets
        .filter((o) => o.nameMissing)
        .map((o) => ({ code: o.code, town: o.town, ownerName: o.ownerName, rawVisitCount: o.visitStats.rawCount, _rawLine: o._rawLine }));
      return makeResponse(200, {
        storeEngine: store.engine,
        hygiene: data.hygiene,
        anomalyCounts: data.anomalyCounts,
        monthlyTotals: data.monthlyTotals,
        billingMonthlyDedup,
        revenueAtRisk,
        bdms: data.bdmSummaries.map((b) => ({ ...b, newVerifiedVisits: verifiedCountByBdm.get(b.code) || 0 })),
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

    return makeResponse(404, { error: 'Not found: ' + pathname });
  }

  const origFetch = typeof window.fetch === 'function' ? window.fetch.bind(window) : null;
  window.fetch = function(input, init) {
    const rawUrl = typeof input === 'string' ? input : (input && input.url) || '';
    if (rawUrl.startsWith('/api/')) {
      const urlObj = new URL(rawUrl, 'http://standalone.local');
      const method = ((init && init.method) || 'GET').toUpperCase();
      const body = init && init.body ? String(init.body) : '';
      return handleLocalApi(method, urlObj, body);
    }
    if (origFetch) return origFetch(input, init);
    return Promise.reject(new Error('Network unavailable in standalone mode'));
  };
})();
`;

let outputHtml = rawHtml
  .replace('<link rel="stylesheet" href="/styles.css" />', `<style>\n${rawCss}\n</style>`)
  .replace(
    '<script src="/app.js"></script>',
    `<script>\n${escapeScriptTag(browserBackendShim)}\n</script>\n<script>\n${escapeScriptTag(rawAppJs)}\n</script>`
  );

if (!outputHtml.includes('__EMBEDDED_CSVS__') || outputHtml.includes('href="/styles.css"') || outputHtml.includes('src="/app.js"')) {
  throw new Error('Standalone HTML assembly failed — external asset reference still present.');
}

fs.mkdirSync(DIST_DIR, { recursive: true });
const outPath = path.join(DIST_DIR, 'index.html');
fs.writeFileSync(outPath, outputHtml, 'utf8');

// Mirror into docs/ so GitHub Pages serves directly without requiring Actions workflow scope
const DOCS_DIR = path.join(ROOT, 'docs');
fs.mkdirSync(DOCS_DIR, { recursive: true });
fs.writeFileSync(path.join(DOCS_DIR, 'index.html'), outputHtml, 'utf8');
fs.writeFileSync(path.join(DOCS_DIR, '.nojekyll'), '', 'utf8');

const sizeKb = (Buffer.byteLength(outputHtml, 'utf8') / 1024).toFixed(1);
console.log(`Built standalone self-contained app: ${outPath} & docs/index.html (${sizeKb} KB)`);
