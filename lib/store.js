'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/**
 * Zero-dependency persistence store for NEW verified counter visits & follow-up actions.
 * Prefers Node 22.5+/24 built-in `node:sqlite` (DatabaseSync), and gracefully falls back
 * to an atomic JSON file store on older Node 18/20 runtimes so `npm start` works everywhere.
 */
function createStore(dataDir) {
  let sqliteDb = null;
  const dbPath = path.join(dataDir, 'counterpulse.db');
  const jsonPath = path.join(dataDir, 'counterpulse-store.json');

  try {
    // eslint-disable-next-line global-require
    const { DatabaseSync } = require('node:sqlite');
    sqliteDb = new DatabaseSync(dbPath);
    sqliteDb.exec(`
      CREATE TABLE IF NOT EXISTS verified_visits (
        id TEXT PRIMARY KEY,
        bdm_code TEXT NOT NULL,
        bdm_name TEXT NOT NULL,
        outlet_code TEXT NOT NULL,
        outlet_name TEXT NOT NULL,
        outlet_type TEXT NOT NULL,
        outlet_town TEXT NOT NULL,
        visit_mode TEXT NOT NULL,
        verification_method TEXT NOT NULL,
        gps_distance_m REAL,
        disambiguation_note TEXT,
        owner_present INTEGER NOT NULL,
        shop_status TEXT NOT NULL,
        check_in_at TEXT NOT NULL,
        submitted_at TEXT NOT NULL,
        duration_mins INTEGER NOT NULL,
        checklist_json TEXT NOT NULL,
        checklist_done_count INTEGER NOT NULL,
        checklist_total_count INTEGER NOT NULL,
        primary_blocker TEXT,
        support_agreed TEXT,
        order_units INTEGER,
        order_value REAL,
        collection_promised REAL,
        collection_date TEXT,
        whatsapp_summary TEXT,
        notes TEXT,
        client_offline_id TEXT UNIQUE
      );
      CREATE TABLE IF NOT EXISTS follow_ups (
        id TEXT PRIMARY KEY,
        visit_id TEXT NOT NULL,
        bdm_code TEXT NOT NULL,
        outlet_code TEXT NOT NULL,
        outlet_name TEXT NOT NULL,
        title TEXT NOT NULL,
        due_date TEXT,
        status TEXT NOT NULL DEFAULT 'open',
        created_at TEXT NOT NULL
      );
    `);
    try {
      sqliteDb.exec('ALTER TABLE verified_visits ADD COLUMN support_agreed TEXT');
    } catch {
      // column already exists
    }
  } catch {
    sqliteDb = null;
  }

  function loadJson() {
    if (!fs.existsSync(jsonPath)) return { visits: [], followUps: [] };
    try {
      return JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
      try {
      sqliteDb.exec('ALTER TABLE verified_visits ADD COLUMN support_agreed TEXT');
    } catch {
      // column already exists
    }
  } catch {
      return { visits: [], followUps: [] };
    }
  }

  function saveJson(state) {
    const tmp = `${jsonPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmp, jsonPath);
  }

  function rowToVisit(r) {
    return {
      id: r.id,
      bdmCode: r.bdm_code,
      bdmName: r.bdm_name,
      outletCode: r.outlet_code,
      outletName: r.outlet_name,
      outletType: r.outlet_type,
      outletTown: r.outlet_town,
      visitMode: r.visit_mode,
      verificationMethod: r.verification_method,
      gpsDistanceM: r.gps_distance_m,
      disambiguationNote: r.disambiguation_note,
      ownerPresent: Boolean(r.owner_present),
      shopStatus: r.shop_status,
      checkInAt: r.check_in_at,
      submittedAt: r.submitted_at,
      durationMins: r.duration_mins,
      checklist: JSON.parse(r.checklist_json || '[]'),
      checklistDoneCount: r.checklist_done_count,
      checklistTotalCount: r.checklist_total_count,
      primaryBlocker: r.primary_blocker,
      supportAgreed: r.support_agreed || '',
      orderUnits: r.order_units,
      orderValue: r.order_value,
      collectionPromised: r.collection_promised,
      collectionDate: r.collection_date,
      whatsappSummary: r.whatsapp_summary,
      notes: r.notes,
      clientOfflineId: r.client_offline_id,
    };
  }

  function rowToFollowUp(r) {
    return {
      id: r.id,
      visitId: r.visit_id,
      bdmCode: r.bdm_code,
      outletCode: r.outlet_code,
      outletName: r.outlet_name,
      title: r.title,
      dueDate: r.due_date,
      status: r.status,
      createdAt: r.created_at,
    };
  }

  function saveVisit(payload) {
    const id = `NV-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const record = {
      id,
      bdmCode: payload.bdmCode,
      bdmName: payload.bdmName,
      outletCode: payload.outletCode,
      outletName: payload.outletName,
      outletType: payload.outletType,
      outletTown: payload.outletTown,
      visitMode: payload.visitMode || 'full',
      verificationMethod: payload.verificationMethod || 'owner_confirmed',
      gpsDistanceM: payload.gpsDistanceM ?? null,
      disambiguationNote: payload.disambiguationNote || '',
      ownerPresent: Boolean(payload.ownerPresent),
      shopStatus: payload.shopStatus || 'open',
      checkInAt: payload.checkInAt,
      submittedAt: payload.submittedAt,
      durationMins: payload.durationMins ?? 0,
      checklist: payload.checklist || [],
      checklistDoneCount: payload.checklistDoneCount ?? 0,
      checklistTotalCount: payload.checklistTotalCount ?? 0,
      primaryBlocker: payload.primaryBlocker || '',
      supportAgreed: payload.supportAgreed || '',
      orderUnits: payload.orderUnits ?? null,
      orderValue: payload.orderValue ?? null,
      collectionPromised: payload.collectionPromised ?? null,
      collectionDate: payload.collectionDate || '',
      whatsappSummary: payload.whatsappSummary || '',
      notes: payload.notes || '',
      clientOfflineId: payload.clientOfflineId || null,
    };

    if (sqliteDb) {
      if (record.clientOfflineId) {
        const existing = sqliteDb
          .prepare('SELECT * FROM verified_visits WHERE client_offline_id = ?')
          .get(record.clientOfflineId);
        if (existing) return rowToVisit(existing);
      }
      sqliteDb
        .prepare(
          `INSERT INTO verified_visits (
            id, bdm_code, bdm_name, outlet_code, outlet_name, outlet_type, outlet_town,
            visit_mode, verification_method, gps_distance_m, disambiguation_note,
            owner_present, shop_status, check_in_at, submitted_at, duration_mins,
            checklist_json, checklist_done_count, checklist_total_count,
            primary_blocker, support_agreed, order_units, order_value, collection_promised,
            collection_date, whatsapp_summary, notes, client_offline_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          record.id,
          record.bdmCode,
          record.bdmName,
          record.outletCode,
          record.outletName,
          record.outletType,
          record.outletTown,
          record.visitMode,
          record.verificationMethod,
          record.gpsDistanceM,
          record.disambiguationNote,
          record.ownerPresent ? 1 : 0,
          record.shopStatus,
          record.checkInAt,
          record.submittedAt,
          record.durationMins,
          JSON.stringify(record.checklist),
          record.checklistDoneCount,
          record.checklistTotalCount,
          record.primaryBlocker,
          record.supportAgreed,
          record.orderUnits,
          record.orderValue,
          record.collectionPromised,
          record.collectionDate,
          record.whatsappSummary,
          record.notes,
          record.clientOfflineId
        );
    } else {
      const state = loadJson();
      if (record.clientOfflineId) {
        const dup = state.visits.find((v) => v.clientOfflineId === record.clientOfflineId);
        if (dup) return dup;
      }
      state.visits.unshift(record);
      saveJson(state);
    }

    // Automatically create a follow-up item if collection date or blocker action exists
    const followUpsToAdd = [];
    if (record.collectionPromised && record.collectionPromised > 0) {
      followUpsToAdd.push({
        title: `Collect ₹${Math.round(record.collectionPromised).toLocaleString('en-IN')} promised payment`,
        dueDate: record.collectionDate || null,
      });
    } else if (record.supportAgreed && record.supportAgreed !== 'None needed') {
      followUpsToAdd.push({
        title: `Deliver support: ${record.supportAgreed}`,
        dueDate: null,
      });
    } else if (record.primaryBlocker && record.primaryBlocker !== 'None' && record.primaryBlocker !== 'On track') {
      followUpsToAdd.push({
        title: `Resolve blocker: ${record.primaryBlocker}`,
        dueDate: null,
      });
    } else if (record.shopStatus !== 'open') {
      followUpsToAdd.push({
        title: `Re-attempt visit (${record.shopStatus === 'closed' ? 'Shop was closed' : 'Owner unavailable'})`,
        dueDate: null,
      });
    }

    for (const fu of followUpsToAdd) {
      addFollowUp({
        visitId: record.id,
        bdmCode: record.bdmCode,
        outletCode: record.outletCode,
        outletName: record.outletName,
        title: fu.title,
        dueDate: fu.dueDate,
      });
    }

    return record;
  }

  function addFollowUp({ visitId, bdmCode, outletCode, outletName, title, dueDate }) {
    const fu = {
      id: `FU-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      visitId,
      bdmCode,
      outletCode,
      outletName,
      title,
      dueDate: dueDate || null,
      status: 'open',
      createdAt: new Date().toISOString(),
    };
    if (sqliteDb) {
      sqliteDb
        .prepare(
          `INSERT INTO follow_ups (id, visit_id, bdm_code, outlet_code, outlet_name, title, due_date, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(fu.id, fu.visitId, fu.bdmCode, fu.outletCode, fu.outletName, fu.title, fu.dueDate, fu.status, fu.createdAt);
    } else {
      const state = loadJson();
      state.followUps.unshift(fu);
      saveJson(state);
    }
    return fu;
  }

  function listVisits({ bdmCode, outletCode } = {}) {
    if (sqliteDb) {
      if (bdmCode && outletCode) {
        return sqliteDb
          .prepare('SELECT * FROM verified_visits WHERE bdm_code = ? AND outlet_code = ? ORDER BY submitted_at DESC')
          .all(bdmCode, outletCode)
          .map(rowToVisit);
      }
      if (bdmCode) {
        return sqliteDb
          .prepare('SELECT * FROM verified_visits WHERE bdm_code = ? ORDER BY submitted_at DESC')
          .all(bdmCode)
          .map(rowToVisit);
      }
      if (outletCode) {
        return sqliteDb
          .prepare('SELECT * FROM verified_visits WHERE outlet_code = ? ORDER BY submitted_at DESC')
          .all(outletCode)
          .map(rowToVisit);
      }
      return sqliteDb.prepare('SELECT * FROM verified_visits ORDER BY submitted_at DESC').all().map(rowToVisit);
    }
    let items = loadJson().visits;
    if (bdmCode) items = items.filter((v) => v.bdmCode === bdmCode);
    if (outletCode) items = items.filter((v) => v.outletCode === outletCode);
    return items;
  }

  function listFollowUps({ bdmCode, status } = {}) {
    if (sqliteDb) {
      let sql = 'SELECT * FROM follow_ups WHERE 1=1';
      const params = [];
      if (bdmCode) {
        sql += ' AND bdm_code = ?';
        params.push(bdmCode);
      }
      if (status) {
        sql += ' AND status = ?';
        params.push(status);
      }
      sql += ' ORDER BY created_at DESC';
      return sqliteDb.prepare(sql).all(...params).map(rowToFollowUp);
    }
    let items = loadJson().followUps;
    if (bdmCode) items = items.filter((f) => f.bdmCode === bdmCode);
    if (status) items = items.filter((f) => f.status === status);
    return items;
  }

  function toggleFollowUp(id, status) {
    const next = status === 'done' ? 'done' : 'open';
    if (sqliteDb) {
      const res = sqliteDb.prepare('UPDATE follow_ups SET status = ? WHERE id = ?').run(next, id);
      if (res.changes === 0) return null;
      const row = sqliteDb.prepare('SELECT * FROM follow_ups WHERE id = ?').get(id);
      return rowToFollowUp(row);
    }
    const state = loadJson();
    const hit = state.followUps.find((f) => f.id === id);
    if (!hit) return null;
    hit.status = next;
    saveJson(state);
    return hit;
  }

  function close() {
    if (sqliteDb && typeof sqliteDb.close === 'function') {
      sqliteDb.close();
      sqliteDb = null;
    }
  }

  return {
    engine: sqliteDb ? 'node:sqlite (counterpulse.db)' : 'json-file (counterpulse-store.json)',
    saveVisit,
    listVisits,
    listFollowUps,
    toggleFollowUp,
    close,
  };
}

module.exports = { createStore };
