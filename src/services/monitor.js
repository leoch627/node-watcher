const fs = require('fs');
const path = require('path');
const logger = require('../utils/logger');
const { writeFileAtomic } = require('../utils/atomicWrite');

const HOUR = 3600000;
const RETENTION_MS = 31 * 24 * HOUR;
const SAVE_DEBOUNCE_MS = 2000;
// Latency history: 30-minute buckets kept for a little over 7 days (the dashboard's chart window).
const LATENCY_STEP_MS = 30 * 60000;
const LATENCY_RETENTION_MS = 7 * 24 * HOUR + 2 * LATENCY_STEP_MS;
// Bucket layout: [onlineChecks, totalChecks, sum, sumOfSquares, min, max] of the main delay (ms).
const [L_OK, L_TOTAL, L_SUM, L_SQ, L_MIN, L_MAX] = [0, 1, 2, 3, 4, 5];
const round1 = value => Math.round(value * 10) / 10;

class MonitorService {
  constructor(options = {}) {
    this.nodeStatus = new Map();
    // Ids of the current node list (set by syncNodes); null until the first sync.
    this.trackedIds = null;
    // nodeId -> { firstCheck, buckets: { "<hour start ms>": [onlineChecks, totalChecks] },
    //            latency: { "<30-min start ms>": [ok, total, sum, sumSq, min, max] } }
    this.nodeHistory = new Map();
    this.historyPath = options.historyPath || process.env.HISTORY_FILE || path.join(process.cwd(), 'data', 'history.json');
    this.saveTimer = null;
    this.loadHistory();
  }

  // ---- history (hourly buckets; ~744 small entries per node for 31 days regardless of check frequency) ----

  loadHistory() {
    let raw;
    try {
      if (!fs.existsSync(this.historyPath)) return;
      raw = fs.readFileSync(this.historyPath, 'utf8');
      const data = JSON.parse(raw);
      const current = data && data.version === 2;
      const source = current ? data.nodes : data;
      const loaded = new Map();
      for (const [id, entry] of Object.entries(source || {})) {
        const history = entry && entry.buckets
          ? { firstCheck: entry.firstCheck || null, buckets: { ...entry.buckets }, latency: { ...(entry.latency || {}) } }
          : this.migrateLegacyEntry(entry);
        if (history) loaded.set(id, history);
      }
      this.nodeHistory = loaded;
      this.pruneHistory();
      if (!current) {
        // Keep the old per-check file once, then persist the new compact format.
        try { fs.copyFileSync(this.historyPath, `${this.historyPath}.v1.bak`); } catch (_) { /* best effort */ }
        this.scheduleSave();
      }
    } catch (error) {
      logger.warn(`Could not load history: ${error.message}`);
      if (raw !== undefined) {
        try { fs.renameSync(this.historyPath, `${this.historyPath}.corrupt-${Date.now()}`); } catch (_) { /* best effort */ }
      }
    }
  }

  migrateLegacyEntry(entry) {
    if (!entry || !Array.isArray(entry.checks)) return null;
    const buckets = {};
    for (const check of entry.checks) {
      const time = new Date(check?.timestamp).getTime();
      if (!Number.isFinite(time)) continue;
      const key = String(Math.floor(time / HOUR) * HOUR);
      const bucket = buckets[key] || (buckets[key] = [0, 0]);
      if (check.online) bucket[0] += 1;
      bucket[1] += 1;
    }
    return { firstCheck: entry.firstCheck || null, buckets, latency: {} };
  }

  pruneHistory(now = Date.now()) {
    const cutoff = Math.floor((now - RETENTION_MS) / HOUR) * HOUR;
    const latencyCutoff = Math.floor((now - LATENCY_RETENTION_MS) / LATENCY_STEP_MS) * LATENCY_STEP_MS;
    for (const [id, history] of this.nodeHistory) {
      for (const key of Object.keys(history.buckets)) {
        if (Number(key) < cutoff) delete history.buckets[key];
      }
      for (const key of Object.keys(history.latency || {})) {
        if (Number(key) < latencyCutoff) delete history.latency[key];
      }
      // Entries that no longer receive checks (renamed or removed nodes) disappear once they age out.
      if (Object.keys(history.buckets).length === 0) this.nodeHistory.delete(id);
    }
  }

  scheduleSave() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => this.saveNow(), SAVE_DEBOUNCE_MS);
    this.saveTimer.unref?.();
  }

  saveNow() {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    try {
      this.pruneHistory();
      writeFileAtomic(this.historyPath, JSON.stringify({ version: 2, nodes: Object.fromEntries(this.nodeHistory) }));
    } catch (error) {
      logger.warn(`Could not save history: ${error.message}`);
    }
  }

  // Called on shutdown so a pending debounced save is not lost.
  flushSync() {
    if (this.saveTimer) this.saveNow();
  }

  // delay: the main delay of an online check (ms), recorded for the latency chart.
  recordHistory(node, online, now = Date.now(), delay = null) {
    const history = this.nodeHistory.get(node.id) || { firstCheck: new Date(now).toISOString(), buckets: {}, latency: {} };
    const key = String(Math.floor(now / HOUR) * HOUR);
    const bucket = history.buckets[key] || (history.buckets[key] = [0, 0]);
    if (online) bucket[0] += 1;
    bucket[1] += 1;
    const latency = history.latency || (history.latency = {});
    const latencyKey = String(Math.floor(now / LATENCY_STEP_MS) * LATENCY_STEP_MS);
    const slot = latency[latencyKey] || (latency[latencyKey] = [0, 0, 0, 0, null, null]);
    slot[L_TOTAL] += 1;
    const value = Number(delay);
    if (online && Number.isFinite(value) && value > 0) {
      slot[L_OK] += 1;
      slot[L_SUM] += value;
      slot[L_SQ] += value * value;
      slot[L_MIN] = slot[L_MIN] == null ? value : Math.min(slot[L_MIN], value);
      slot[L_MAX] = slot[L_MAX] == null ? value : Math.max(slot[L_MAX], value);
    }
    this.nodeHistory.set(node.id, history);
    this.scheduleSave();
  }

  // Latency of one node over the last `hours`, oldest bucket first. Every bucket is null (no checks)
  // or { ok, total, avg, min, max, sd }; checks without a delay count as lost.
  latencySeries(nodeId, hours = 168, now = Date.now()) {
    const count = Math.max(1, Math.round((hours * HOUR) / LATENCY_STEP_MS));
    const end = Math.floor(now / LATENCY_STEP_MS) * LATENCY_STEP_MS;
    const start = end - (count - 1) * LATENCY_STEP_MS;
    const source = this.nodeHistory.get(nodeId)?.latency || {};
    const series = [];
    const total = { ok: 0, total: 0, sum: 0, sq: 0, min: null, max: null };
    for (let index = 0; index < count; index += 1) {
      const slot = source[String(start + index * LATENCY_STEP_MS)];
      if (!slot || !slot[L_TOTAL]) { series.push(null); continue; }
      const ok = slot[L_OK];
      const avg = ok ? slot[L_SUM] / ok : null;
      series.push({
        ok, total: slot[L_TOTAL], avg: avg == null ? null : round1(avg), min: slot[L_MIN], max: slot[L_MAX],
        sd: ok ? round1(Math.sqrt(Math.max(0, slot[L_SQ] / ok - avg * avg))) : null
      });
      total.ok += ok;
      total.total += slot[L_TOTAL];
      total.sum += slot[L_SUM];
      total.sq += slot[L_SQ];
      if (slot[L_MIN] != null) total.min = total.min == null ? slot[L_MIN] : Math.min(total.min, slot[L_MIN]);
      if (slot[L_MAX] != null) total.max = total.max == null ? slot[L_MAX] : Math.max(total.max, slot[L_MAX]);
    }
    const avg = total.ok ? total.sum / total.ok : null;
    return {
      start, step: LATENCY_STEP_MS, count, series,
      summary: {
        sent: total.total,
        lost: total.total - total.ok,
        loss: total.total ? round1(((total.total - total.ok) / total.total) * 100) : null,
        avg: avg == null ? null : round1(avg),
        best: total.min,
        worst: total.max,
        sd: total.ok ? round1(Math.sqrt(Math.max(0, total.sq / total.ok - avg * avg))) : null
      }
    };
  }

  calculateUptime(nodeId, hours, now = Date.now()) {
    const history = this.nodeHistory.get(nodeId);
    if (!history) return null;
    const cutoff = Math.floor((now - hours * HOUR) / HOUR) * HOUR;
    let onlineChecks = 0;
    let totalChecks = 0;
    for (const [key, [ok, total]] of Object.entries(history.buckets)) {
      if (Number(key) >= cutoff) {
        onlineChecks += ok;
        totalChecks += total;
      }
    }
    if (totalChecks === 0) return null;
    return {
      uptimePercentage: Math.round((onlineChecks / totalChecks) * 10000) / 100,
      totalChecks,
      onlineChecks,
      offlineChecks: totalChecks - onlineChecks,
      period: `${hours}h`
    };
  }

  // ---- probing ----

  publicNode(node) {
    const { proxy, ...safe } = node;
    return safe;
  }

  // Records one probe result from a miaospeed backend. Results without a definite online/offline
  // verdict (the backend could not test) must not touch state or history.
  // Results for a node that left the node list (its subscription was refreshed while the check that
  // produced them was still running) are dropped too, or the node would reappear until the next refresh.
  applyProbeResult(node, result, options = {}) {
    if (!result || result.skipped || typeof result.online !== 'boolean') return null;
    if (this.trackedIds && !this.trackedIds.has(node.id)) return null;
    const status = {
      online: result.online,
      responseTime: Number.isFinite(result.latency) ? result.latency : null,
      rtt: Number.isFinite(result.rtt) ? result.rtt : null,
      lastCheck: result.lastCheck || new Date().toISOString(),
      error: result.error || null,
      checkMethod: options.checkMethod || 'miaospeed'
    };
    const updated = this.updateNodeStatus(node, status, options);
    // The chart follows the dashboard's delay setting: 1-RTT when measured, else the HTTP delay.
    const delay = options.oneRtt !== false && status.rtt ? status.rtt : status.responseTime;
    this.recordHistory(node, result.online, Date.now(), delay);
    return updated;
  }

  // ---- status & alert state ----
  //
  // statusChanged   : raw online/offline flip, used for display (unchanged semantics).
  // alertEvent      : 'offline'   once a node has failed `failureThreshold` consecutive checks;
  //                   'recovered' once it passed `recoveryThreshold` consecutive checks after an
  //                               offline alert was actually sent (a node that comes back for one
  //                               check and drops again stays "down" and sends nothing);
  //                   'flapping'  instead of 'offline' when the node went down `flap.count` times
  //                               within `flap.windowMs`: one notice, then silence;
  //                   'stable'    once a flapping node has not changed state for `flap.windowMs`.
  //                   The scheduler commits alert state with markAlertSent(), so alerts that are
  //                   suppressed (e.g. during a monitor-side outage) or undelivered are not lost.
  updateNodeStatus(node, status, options = {}) {
    const threshold = Math.max(1, Number(options.failureThreshold) || 1);
    const recoveryThreshold = Math.max(1, Number(options.recoveryThreshold) || 1);
    const flap = options.flap?.enabled ? options.flap : null;
    const previous = this.nodeStatus.get(node.id) || {};
    const checkedAt = Date.parse(status.lastCheck);
    const now = Number.isFinite(options.now) ? options.now : Number.isFinite(checkedAt) ? checkedAt : Date.now();
    const nowIso = new Date(now).toISOString();
    const online = status.online;
    const flipped = typeof previous.online === 'boolean' && previous.online !== online;
    const consecutiveFailures = online === false ? (previous.consecutiveFailures || 0) + 1 : 0;
    const consecutiveSuccesses = online === true ? (previous.consecutiveSuccesses || 0) + 1 : 0;
    const confirmedDown = online === false && consecutiveFailures >= threshold;
    const newlyDown = confirmedDown && previous.confirmedDown !== true;
    const seenOnline = online === true || previous.seenOnline === true;
    let offlineAlertSent = previous.offlineAlertSent === true;
    // First failure of the current failing streak, and of the outage being reported.
    const downSince = online === false ? (previous.online === false && previous.downSince ? previous.downSince : nowIso) : null;
    let outageStart = previous.outageStart || null;
    if (newlyDown && !offlineAlertSent && !outageStart) outageStart = downSince;
    const lastChangeAt = flipped || !previous.lastChangeAt ? nowIso : previous.lastChangeAt;

    let downEvents = flap ? (previous.downEvents || []).filter(time => now - time < flap.windowMs) : [];
    if (flap && newlyDown && seenOnline) downEvents = [...downEvents, now];
    let flapping = Boolean(flap) && previous.flapping === true;
    let flappingSince = flapping ? previous.flappingSince || nowIso : null;
    let flapNotified = flapping && previous.flapNotified === true;
    if (flap && !flapping && downEvents.length >= flap.count) {
      flapping = true;
      flappingSince = nowIso;
      flapNotified = false;
    }

    let alertEvent = null;
    if (flapping) {
      const stable = now - Date.parse(lastChangeAt) >= flap.windowMs;
      if (!stable) alertEvent = flapNotified ? null : 'flapping';
      else if (flapNotified) alertEvent = 'stable';
      else {
        // Calmed down before the notice ever got out: leave flapping quietly, normal rules apply.
        flapping = false;
        flappingSince = null;
        downEvents = [];
      }
    }
    if (!flapping) {
      if (confirmedDown && !offlineAlertSent && seenOnline) alertEvent = 'offline';
      else if (online === true && offlineAlertSent && consecutiveSuccesses >= recoveryThreshold) alertEvent = 'recovered';
    }
    if (online === true && !offlineAlertSent && !flapping) outageStart = null;

    const value = {
      node: this.publicNode(node),
      ...status,
      media: previous.media || null,
      diagnosis: online === false ? previous.diagnosis || null : null,
      statusChanged: flipped,
      previousStatus: previous.online ?? null,
      consecutiveFailures,
      consecutiveSuccesses,
      confirmedDown,
      seenOnline,
      offlineAlertSent,
      downSince,
      outageStart,
      lastChangeAt,
      lastOnlineAt: online === true ? nowIso : previous.lastOnlineAt || null,
      lastResponseTime: online === true ? status.responseTime ?? null : previous.lastResponseTime ?? null,
      lastRtt: online === true ? status.rtt ?? null : previous.lastRtt ?? null,
      downEvents,
      flapping,
      flappingSince,
      flapNotified,
      alertEvent
    };
    this.nodeStatus.set(node.id, value);
    if (value.statusChanged) logger.info(`${node.name}: ${value.online ? 'online' : 'offline'}`);
    return value;
  }

  markAlertSent(nodeId, event) {
    const status = this.nodeStatus.get(nodeId);
    if (!status) return;
    const next = { ...status, alertEvent: null };
    if (event === 'offline') next.offlineAlertSent = true;
    if (event === 'recovered') Object.assign(next, { offlineAlertSent: false, outageStart: null });
    if (event === 'flapping') next.flapNotified = true;
    if (event === 'stable') {
      // The notice states where the node settled: if that is "down", its return is reported later.
      const down = status.online === false;
      Object.assign(next, {
        flapping: false, flappingSince: null, flapNotified: false, downEvents: [],
        offlineAlertSent: down, outageStart: down ? status.outageStart || status.downSince : null
      });
    }
    this.nodeStatus.set(nodeId, next);
  }

  setDiagnosis(nodeId, diagnosis) {
    const status = this.nodeStatus.get(nodeId);
    if (status && status.online === false) this.nodeStatus.set(nodeId, { ...status, diagnosis });
  }

  // Keep the last good result for a service when the latest attempt only produced an error.
  mergeMedia(previous, next) {
    if (!next?.services || !previous?.services) return next;
    const services = { ...next.services };
    for (const [key, value] of Object.entries(next.services)) {
      const old = previous.services[key];
      if (value?.status === 'error' && old && old.status !== 'error') {
        services[key] = { ...old, stale: true, staleSince: old.staleSince || previous.checkedAt || null, lastError: value.text || value.detail };
      }
    }
    return { ...next, exit: next.exit?.ip ? next.exit : (previous.exit || next.exit), services };
  }

  setMediaResult(nodeId, media) {
    const status = this.nodeStatus.get(nodeId);
    if (status) this.nodeStatus.set(nodeId, { ...status, media: this.mergeMedia(status.media, media) });
  }

  getNodeStatus(nodeOrId) {
    return this.nodeStatus.get(typeof nodeOrId === 'string' ? nodeOrId : nodeOrId.id);
  }

  getAllStatus() { return Array.from(this.nodeStatus.values()); }
  // Without nodes that left their subscription (kept for display, no longer checked).
  getActiveStatus() { return this.getAllStatus().filter(status => !status.node.retired); }
  getOfflineNodes() { return this.getActiveStatus().filter(status => status.online === false); }
  getOnlineNodes() { return this.getActiveStatus().filter(status => status.online === true); }
  getPendingNodes() { return this.getActiveStatus().filter(status => status.online == null); }

  getPublicStats() {
    return this.getAllStatus().map(status => ({
      ...status,
      uptime: {
        '24h': this.calculateUptime(status.node.id, 24),
        '7d': this.calculateUptime(status.node.id, 168),
        '30d': this.calculateUptime(status.node.id, 720)
      }
    }));
  }

  syncNodes(nodes) {
    const ids = new Set(nodes.map(node => node.id));
    this.trackedIds = ids;
    for (const id of this.nodeStatus.keys()) if (!ids.has(id)) this.nodeStatus.delete(id);
    for (const node of nodes) {
      const previous = this.nodeStatus.get(node.id);
      if (previous) {
        this.nodeStatus.set(node.id, { ...previous, node: this.publicNode(node) });
        continue;
      }
      this.nodeStatus.set(node.id, {
        node: this.publicNode(node),
        online: null,
        responseTime: null,
        rtt: null,
        lastCheck: null,
        error: null,
        checkMethod: null,
        media: null,
        statusChanged: false,
        previousStatus: null,
        consecutiveFailures: 0,
        confirmedDown: false,
        seenOnline: false,
        offlineAlertSent: false,
        alertEvent: null
      });
    }
  }
}

module.exports = new MonitorService();
module.exports.MonitorService = MonitorService;
module.exports.LATENCY_STEP_MS = LATENCY_STEP_MS;
