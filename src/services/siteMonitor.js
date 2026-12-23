// Website checks: is a site (for example another panel that sends its own alerts, and so cannot report
// its own death) still answering? Runs on the master only, every minute, separate from node checks.
const crypto = require('crypto');
const axios = require('axios');
const logger = require('../utils/logger');
const config = require('../utils/config');
const eventLog = require('./eventLog');
const notificationService = require('./notification');

const INTERVAL_MS = 60000;
const TIMEOUT_MS = 15000;
const MAX_BODY = 2 * 1024 * 1024;
const MAX_SITES = 20;
// Consecutive failures before an alert and successes before the all-clear: a restart or a deploy of
// the site takes less than this.
const DOWN_AFTER = 3;
const UP_AFTER = 2;

const REASONS = {
  ENOTFOUND: '域名解析失败', EAI_AGAIN: '域名解析超时', ECONNREFUSED: '拒绝连接', ECONNRESET: '连接被重置',
  ECONNABORTED: `${TIMEOUT_MS / 1000} 秒内没有响应`, ETIMEDOUT: '连接超时', CERT_HAS_EXPIRED: 'HTTPS 证书已过期',
  ERR_TLS_CERT_ALTNAME_INVALID: 'HTTPS 证书与域名不符', ERR_FR_TOO_MANY_REDIRECTS: '重定向次数过多'
};

function validate({ name, url, keyword, enabled } = {}) {
  let parsed;
  try { parsed = new URL(String(url || '').trim()); } catch (_) { parsed = null; }
  if (!parsed || !['http:', 'https:'].includes(parsed.protocol)) throw new Error('请输入完整的 http:// 或 https:// 地址');
  if (parsed.username || parsed.password) throw new Error('地址里不能带账号密码');
  return {
    name: String(name || '').trim().slice(0, 40) || parsed.host, url: parsed.toString(),
    keyword: String(keyword || '').trim().slice(0, 200), enabled: enabled !== false
  };
}

class SiteMonitor {
  constructor({ store = config, http = axios, events = eventLog, notifier = notificationService } = {}) {
    this.store = store;
    this.http = http;
    this.events = events;
    this.notifier = notifier;
    // id -> { online, failures, successes, since, error, lastCheck, ms, confirmedDown, alerted }
    this.states = new Map();
    this.timer = null;
    this.running = null;
  }

  records() {
    const cfg = this.store.getConfig();
    if (!Array.isArray(cfg.siteChecks)) cfg.siteChecks = [];
    return cfg.siteChecks;
  }

  list() {
    return this.records().map(site => {
      const state = this.states.get(site.id);
      return {
        ...site, online: state?.online ?? null, confirmedDown: state?.confirmedDown === true, error: state?.error || null,
        since: state?.since || null, lastCheck: state?.lastCheck || null, ms: state?.ms ?? null
      };
    });
  }

  // Saves the new list or leaves everything as it was.
  commit(sites) {
    const cfg = this.store.getConfig();
    const previous = cfg.siteChecks;
    cfg.siteChecks = sites;
    if (this.store.saveConfig()) return;
    cfg.siteChecks = previous;
    throw new Error('Could not save configuration');
  }

  create(input) {
    if (this.records().length >= MAX_SITES) throw new Error(`最多添加 ${MAX_SITES} 个网站`);
    const site = { id: crypto.randomUUID(), ...validate(input) };
    this.commit([...this.records(), site]);
    return site;
  }

  update(id, patch = {}) {
    const current = this.records().find(item => item.id === id);
    if (!current) return null;
    const next = { id, ...validate({ ...current, ...patch }) };
    this.commit(this.records().map(item => (item.id === id ? next : item)));
    // What was measured belongs to the old target.
    if (next.url !== current.url || next.keyword !== current.keyword || !next.enabled) this.states.delete(id);
    return next;
  }

  remove(id) {
    if (!this.records().some(item => item.id === id)) return false;
    this.commit(this.records().filter(item => item.id !== id));
    this.states.delete(id);
    return true;
  }

  start() {
    this.stop();
    const tick = () => this.checkAll().catch(error => logger.error(`Site check failed: ${error.message}`));
    tick();
    this.timer = setInterval(tick, INTERVAL_MS);
    this.timer.unref?.();
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
  }

  // One round at a time: a slow round is not overtaken by the next one.
  checkAll() {
    if (!this.running) {
      this.running = Promise.all(this.records().filter(site => site.enabled).map(site => this.check(site)))
        .finally(() => { this.running = null; });
    }
    return this.running;
  }

  async probe(site) {
    const started = Date.now();
    try {
      const response = await this.http.get(site.url, {
        timeout: TIMEOUT_MS, signal: AbortSignal.timeout(TIMEOUT_MS), maxRedirects: 5, maxContentLength: MAX_BODY,
        responseType: 'text', transformResponse: [body => body], validateStatus: () => true,
        headers: { 'User-Agent': 'node-watcher site check', 'Cache-Control': 'no-cache' }
      });
      const ms = Date.now() - started;
      if (response.status < 200 || response.status >= 300) return { online: false, ms, error: `返回 HTTP ${response.status}` };
      if (site.keyword && !String(response.data ?? '').includes(site.keyword)) {
        return { online: false, ms, error: `页面里没有“${site.keyword}”` };
      }
      return { online: true, ms, error: null };
    } catch (error) {
      // Answering with a large page is still answering; only the keyword cannot be looked up.
      if (/maxContentLength/.test(error.message)) {
        return site.keyword ? { online: false, ms: null, error: '页面超过 2 MB，无法查找指定文字' } : { online: true, ms: Date.now() - started, error: null };
      }
      const code = error.code === 'ERR_CANCELED' ? 'ECONNABORTED' : error.code;
      return { online: false, ms: null, error: REASONS[code] || error.message };
    }
  }

  async check(site, now = Date.now()) {
    const result = await this.probe(site);
    // Edited, disabled or deleted while the request was running.
    const current = this.records().find(item => item.id === site.id);
    if (!current?.enabled || current.url !== site.url || current.keyword !== site.keyword) return;
    const at = new Date(now).toISOString();
    const previous = this.states.get(site.id) || { failures: 0, successes: 0, since: null, confirmedDown: false, alerted: false };
    const state = {
      ...previous, ...result, lastCheck: at,
      failures: result.online ? 0 : previous.failures + 1,
      successes: result.online ? previous.successes + 1 : 0,
      // Start of the outage; a site that answers once and drops again is still in the same one.
      since: result.online && !previous.confirmedDown ? null : previous.since || at
    };
    this.states.set(site.id, state);
    if (!state.confirmedDown && state.failures >= DOWN_AFTER) {
      state.confirmedDown = true;
      this.events.add({ category: 'site', level: 'error', title: `${site.name} 打不开`, detail: `${site.url}\n${state.error}` });
    }
    if (state.confirmedDown && !state.online && !state.alerted) {
      // Undelivered (this machine may be the one that is offline): tried again next minute.
      state.alerted = await this.notify(site, state);
    } else if (state.confirmedDown && state.successes >= UP_AFTER) {
      if (state.alerted && !await this.notify(site, { ...state, recovered: true })) return;
      this.events.add({ category: 'site', title: `${site.name} 已恢复`, detail: site.url });
      Object.assign(state, { confirmedDown: false, alerted: false, since: null });
    }
  }

  async notify(site, state) {
    const outcome = await this.notifier.sendSiteNotification(site, state);
    return Array.isArray(outcome) && outcome.some(item => item?.success === true);
  }
}

module.exports = new SiteMonitor();
module.exports.SiteMonitor = SiteMonitor;
