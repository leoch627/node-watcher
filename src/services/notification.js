const axios = require('axios');
const nodemailer = require('nodemailer');
const logger = require('../utils/logger');
const config = require('../utils/config');

const MAX_LISTED_NODES = 15;

function clip(value, length) {
  const text = String(value ?? '');
  return text.length > length ? `${text.slice(0, length - 1)}…` : text;
}

// Alert times are read on a phone, not on the server: the Docker image runs in UTC, so default to
// China time unless TZ says otherwise.
const TIME_ZONE = process.env.TZ || 'Asia/Shanghai';

function makeFormatter(options) {
  try {
    return new Intl.DateTimeFormat('zh-CN', { ...options, timeZone: TIME_ZONE, hourCycle: 'h23' });
  } catch (_) {
    return new Intl.DateTimeFormat('zh-CN', { ...options, hourCycle: 'h23' });
  }
}
const dayFormat = makeFormatter({ month: '2-digit', day: '2-digit' });
const timeFormat = makeFormatter({ hour: '2-digit', minute: '2-digit' });

// "10:56" today, "12/11 10:56" otherwise.
function clock(value, now = Date.now()) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  const day = dayFormat.format(date);
  return day === dayFormat.format(new Date(now)) ? timeFormat.format(date) : `${day} ${timeFormat.format(date)}`;
}

// "离线 12 分钟" but "离线不到 1 分钟".
const spaced = (label, text) => (text.startsWith('不到') ? `${label}${text}` : `${label} ${text}`);

function duration(ms) {
  const minutes = Math.max(0, Math.round(ms / 60000));
  if (minutes < 1) return '不到 1 分钟';
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours < 24) return rest ? `${hours} 小时 ${rest} 分钟` : `${hours} 小时`;
  const days = Math.floor(hours / 24);
  return hours % 24 ? `${days} 天 ${hours % 24} 小时` : `${days} 天`;
}

// Main latency as shown on the dashboard: 1-RTT when that setting is on and measured, else HTTP.
function delayText(status, oneRtt, { last = false } = {}) {
  if (!status) return null;
  const rtt = last ? status.lastRtt : status.rtt;
  const http = last ? status.lastResponseTime : status.responseTime;
  const value = oneRtt && rtt > 0 ? rtt : http;
  return Number.isFinite(value) && value > 0 ? `${value} ms` : null;
}

const entryOf = node => `${node.server || node.address || '-'}:${node.port || '-'}`;
const sinceOf = status => status?.outageStart || status?.downSince || status?.lastCheck;

// Other probes' view of the node ("本机 离线；上海联通 在线 120 ms"); empty with a single probe.
function probeView(item) {
  if (!item.others?.length) return '';
  return item.others.map(other => `${other.name} ${other.online === true ? `在线${other.delay ? ` ${other.delay}` : ''}` : other.online === false ? '离线' : '无数据'}`).join('；');
}

function uptimeText(value) {
  return Number.isFinite(value) ? `24h 在线率 ${value}%` : '';
}

// --- digest: every alert of one check round in one message -------------------------------------
//
// item: { kind: offline | recovered | flapping | stable, node, status, others, diagnosis,
//         uptime24h, sourceIssue }

function offlineDetails(item, { now }) {
  const { status } = item;
  const since = sinceOf(status);
  const lines = [];
  if (since) {
    const failures = status.consecutiveFailures > 1 ? `，连续 ${status.consecutiveFailures} 次检测失败` : '';
    lines.push(`离线：${clock(since, now)} 起，已 ${duration(now - Date.parse(since))}${failures}`);
  }
  if (item.diagnosis) {
    lines.push(`诊断：${item.diagnosis.summary}`);
    if (item.diagnosis.detail) lines.push(`　　${item.diagnosis.detail}`);
  }
  return lines;
}

function contextLine(item, oneRtt, prefix) {
  const before = delayText(item.status, oneRtt, { last: true });
  return [before ? `${prefix}${before}` : '', uptimeText(item.uptime24h)].filter(Boolean).join(' · ');
}

function singleAlert(item, { oneRtt, flapWindowMinutes, now }) {
  const { node, status } = item;
  const name = node.name;
  const source = node.source?.name || node.subscription;
  const header = [`入口：${entryOf(node)}${node.protocol ? `（${node.protocol}）` : ''}`, ...(source ? [`来源：${source}`] : [])];
  const probes = probeView(item);
  const tail = [...(probes ? [`探针：${probes}`] : []), ...(item.sourceIssue ? [`⚠️ ${item.sourceIssue}`] : [])];
  if (item.kind === 'offline') {
    const context = contextLine(item, oneRtt, '离线前延迟 ');
    return {
      online: false, icon: item.blocked ? '🧱' : '🔴', title: `${item.blocked ? '疑似被墙' : '节点离线'}：${name}`,
      message: [...header, ...offlineDetails(item, { now }), ...tail, ...(context ? [context] : [])].join('\n')
    };
  }
  if (item.kind === 'recovered') {
    const since = sinceOf(status);
    const current = delayText(status, oneRtt);
    return {
      online: true, icon: '🟢', title: `节点恢复：${name}`,
      message: [
        ...(since ? [`${spaced('离线', duration(now - Date.parse(since)))}（${clock(since, now)} – ${clock(now, now)}）`] : []),
        ...(current ? [`当前延迟：${current}`] : []),
        ...(item.blocked ? [`⚠️ ${item.blocked.summary}`] : []),
        ...header, ...tail
      ].join('\n')
    };
  }
  if (item.kind === 'flapping') {
    const state = status.online === false ? '当前离线' : `当前在线${delayText(status, oneRtt) ? ` ${delayText(status, oneRtt)}` : ''}`;
    return {
      online: false, icon: '🟠', title: `节点频繁掉线：${name}`,
      message: [
        `${flapWindowMinutes} 分钟内掉线 ${status.downEvents?.length || 0} 次，${state}${Number.isFinite(item.uptime24h) ? `，${uptimeText(item.uptime24h)}` : ''}`,
        ...header,
        ...(status.online === false && item.diagnosis ? [`诊断：${item.diagnosis.summary}`] : []),
        ...tail,
        `已暂停这个节点的掉线 / 恢复提醒；连续 ${flapWindowMinutes} 分钟没有状态变化后，再通知一次它的最终状态。`
      ].join('\n')
    };
  }
  // stable
  const down = status.online === false;
  const steady = duration(now - Date.parse(status.lastChangeAt || status.lastCheck));
  const current = delayText(status, oneRtt);
  return {
    online: !down, icon: down ? '🔴' : '🔵', title: `${down ? '节点持续离线' : '节点已稳定'}：${name}`,
    message: [
      down ? `已持续离线 ${steady}，恢复正常提醒（恢复上线时会通知）` : `已连续 ${steady} 没有掉线${current ? `，当前延迟 ${current}` : ''}，恢复正常提醒`,
      ...header, ...(down ? offlineDetails(item, { now }).filter(line => line.startsWith('诊断') || line.startsWith('　')) : []), ...tail
    ].join('\n')
  };
}

function nodeLine(item, text) {
  const probes = probeView(item);
  return ` · ${item.node.name}${text ? ` — ${text}` : ''}${probes ? `（${probes}）` : ''}`;
}

function offlineSection(items, { oneRtt, now }) {
  const blocked = items.filter(item => item.blocked).length;
  const lines = [`🔴 离线（${items.length}${blocked ? `，其中 ${blocked} 个疑似被墙` : ''}）`];
  // Nodes behind the same entry host usually fail together: show the entry and its verdict once.
  const groups = new Map();
  for (const item of items) {
    const host = item.node.server || item.node.address || '-';
    if (!groups.has(host)) groups.set(host, []);
    groups.get(host).push(item);
  }
  let listed = 0;
  for (const [host, group] of groups) {
    if (listed >= MAX_LISTED_NODES) break;
    const several = group.length > 1;
    const kinds = new Set(group.map(item => item.diagnosis?.kind || null));
    // A verdict every node of the entry shares is printed once under the entry.
    const shared = several && kinds.size === 1 && group[0].diagnosis ? group[0].diagnosis.summary : null;
    if (several) {
      lines.push(`入口 ${host} — ${group.length} 个节点同时离线`);
      if (shared) lines.push(`　诊断：${shared}`);
    }
    for (const item of group) {
      if (listed >= MAX_LISTED_NODES) break;
      const since = sinceOf(item.status);
      const before = delayText(item.status, oneRtt, { last: true });
      lines.push(nodeLine(item, [
        several ? `:${item.node.port}` : entryOf(item.node),
        since ? `${clock(since, now)} 起` : '',
        before ? `离线前 ${before}` : ''
      ].filter(Boolean).join(' · ')));
      if (!shared && item.diagnosis) lines.push(`　诊断：${item.diagnosis.summary}`);
      listed += 1;
    }
  }
  if (items.length > listed) lines.push(`…另有 ${items.length - listed} 个节点`);
  return lines;
}

function listSection(title, items, describe) {
  const lines = [`${title}（${items.length}）`];
  for (const item of items.slice(0, MAX_LISTED_NODES)) lines.push(nodeLine(item, describe(item)));
  if (items.length > MAX_LISTED_NODES) lines.push(`…另有 ${items.length - MAX_LISTED_NODES} 个节点`);
  return lines;
}

function digestAlert(items, options = {}) {
  const settings = { oneRtt: true, flapWindowMinutes: 60, ...options, now: options.now || Date.now() };
  const { oneRtt, flapWindowMinutes, now } = settings;
  if (items.length === 1) return singleAlert(items[0], settings);
  const of = kind => items.filter(item => item.kind === kind);
  const offline = of('offline');
  const flapping = of('flapping');
  const stable = of('stable');
  const recovered = of('recovered');
  const stableDown = stable.filter(item => item.status.online === false);
  const bad = offline.length + flapping.length + stableDown.length;
  const parts = [
    offline.length ? `${offline.length} 个离线` : '', flapping.length ? `${flapping.length} 个频繁掉线` : '',
    stable.length ? `${stable.length} 个已稳定` : '', recovered.length ? `${recovered.length} 个恢复` : ''
  ].filter(Boolean);
  const sections = [];
  if (offline.length) sections.push(offlineSection(offline, settings));
  if (flapping.length) {
    sections.push([...listSection('🟠 频繁掉线，已暂停提醒', flapping, item => [
      `${flapWindowMinutes} 分钟内掉线 ${item.status.downEvents?.length || 0} 次`,
      item.status.online === false ? '当前离线' : `当前在线${delayText(item.status, oneRtt) ? ` ${delayText(item.status, oneRtt)}` : ''}`
    ].join(' · ')), `　连续 ${flapWindowMinutes} 分钟无状态变化后再通知最终状态`]);
  }
  if (stable.length) {
    sections.push(listSection('🔵 抖动结束', stable, item => {
      const steady = duration(now - Date.parse(item.status.lastChangeAt || item.status.lastCheck));
      return item.status.online === false
        ? `持续离线 ${steady}${item.diagnosis ? ` · ${item.diagnosis.summary}` : ''}`
        : `稳定在线 ${steady}${delayText(item.status, oneRtt) ? ` · ${delayText(item.status, oneRtt)}` : ''}`;
    }));
  }
  if (recovered.length) {
    sections.push(listSection('🟢 恢复', recovered, item => {
      const since = sinceOf(item.status);
      const current = delayText(item.status, oneRtt);
      return [since ? spaced('离线', duration(now - Date.parse(since))) : '', current ? `当前 ${current}` : ''].filter(Boolean).join(' · ');
    }));
  }
  const issues = [...new Set(items.map(item => item.sourceIssue).filter(Boolean))];
  if (issues.length) sections.push(issues.map(issue => `⚠️ ${issue}`));
  return {
    online: bad === 0,
    icon: offline.length || stableDown.length ? '🔴' : flapping.length ? '🟠' : '🟢',
    title: `节点状态：${parts.join(' · ')}`,
    message: [...sections.map(lines => lines.join('\n')), `检测时间：${clock(now, now)}`].join('\n\n')
  };
}

class NotificationService {
  constructor(dependencies = {}) {
    this.http = dependencies.http || axios;
    this.mailer = dependencies.mailer || nodemailer;
    this.config = dependencies.config || config;
    this.emailTransporter = null;
    this.initEmailTransporter();
  }

  initEmailTransporter() {
    const emailConfig = this.config.getConfig().notifications.email;
    this.emailTransporter = null;

    if (emailConfig.enabled && emailConfig.auth.user) {
      try {
        this.emailTransporter = this.mailer.createTransport({
          host: emailConfig.host,
          port: emailConfig.port,
          secure: emailConfig.secure,
          auth: {
            user: emailConfig.auth.user,
            pass: emailConfig.auth.pass
          }
        });
        logger.info('Email transporter initialized');
      } catch (error) {
        logger.error(`Error initializing email transporter: ${error.message}`);
      }
    }
  }

  hasEnabledChannel() {
    const notifications = this.config.getConfig().notifications || {};
    return ['bark', 'email', 'telegram'].some(key => notifications[key]?.enabled);
  }

  // Every node alert of one check round (all probes) as a single message.
  async sendAlertDigest(items, options = {}) {
    if (!items?.length) return [];
    const label = items.length === 1 ? items[0].node.name : `${items.length} nodes`;
    return this.dispatchAlert(this.getDigestAlert(items, options), label);
  }

  getDigestAlert(items, options = {}) {
    const alert = digestAlert(items, options);
    return { ...alert, subject: `[Node Watcher] ${alert.title}` };
  }

  // Sends one alert to every enabled channel concurrently. Channel senders never reject.
  async dispatchAlert(alert, label) {
    const notifications = this.config.getConfig().notifications;
    const tasks = [];
    if (notifications.bark.enabled) tasks.push(this.pushBark(alert, label));
    if (notifications.email.enabled) tasks.push(this.pushEmail(alert, label));
    if (notifications.telegram.enabled) tasks.push(this.pushTelegram(alert, label));
    return Promise.all(tasks);
  }

  // A watched website went down or came back (services/siteMonitor.js).
  async sendSiteNotification(site, state, now = Date.now()) {
    return this.dispatchAlert(this.getSiteAlert(site, state, now), `site ${site.name}`);
  }

  getSiteAlert(site, state, now = Date.now()) {
    const down = !state.recovered;
    const title = `${down ? '网站打不开' : '网站已恢复'}：${site.name}`;
    const lasted = duration(now - Date.parse(state.since));
    const message = down
      ? [`地址：${site.url}`, `${clock(state.since, now)} 起，已 ${lasted}，连续 ${state.failures} 次检查失败`, `原因：${state.error}`]
      : [`地址：${site.url}`, `${spaced('中断', lasted)}（${clock(state.since, now)} – ${clock(now, now)}）`];
    return { online: !down, icon: down ? '🔴' : '🟢', title, subject: `[Node Watcher] ${title}`, message: message.join('\n') };
  }

  // Sent instead of per-node alerts when (almost) every node fails at once: that points at the
  // probe's own network or its miaospeed, not at the nodes.
  async sendIncidentNotification({ failing, total, since = null, blocked = 0 }, resolved = false, probeName = null) {
    return this.dispatchAlert(this.getIncidentAlert({ failing, total, since, blocked }, resolved, probeName), 'incident');
  }

  getIncidentAlert({ failing, total, since = null, blocked = 0 }, resolved, probeName = null) {
    const where = probeName ? `探针 ${probeName}` : '监控主机';
    const title = `${resolved ? '检测已恢复正常' : '大量节点同时检测失败'}${probeName ? ` @ ${probeName}` : ''}`;
    const now = Date.now();
    const lasted = since ? `（持续 ${duration(now - Date.parse(since))}）` : '';
    const message = resolved
      ? `${where}的失败节点已降至 ${failing}/${total}${lasted}，逐节点告警恢复。`
      : [
        `${where}上 ${failing}/${total} 个节点连续两轮同时检测失败${since ? `，${clock(since, now)} 起` : ''}。`,
        `更可能是${where}${probeName ? ' 的' : ''}网络、DNS 或 miaospeed 异常，而不是这些节点本身故障；已暂停该处的逐节点告警，恢复后会通知。`,
        ...(blocked ? [`⚠️ 其中 ${blocked} 个从海外探针能正常连接：如果${probeName || '该探针'}自身网络正常，就是这些节点被墙了。`] : [])
      ].join('\n');
    return { online: resolved, icon: resolved ? '🟢' : '🔴', title, subject: `[Node Watcher] ${title}`, message };
  }

  async pushBark(alert, label) {
    try {
      const barkConfig = this.config.getConfig().notifications.bark;

      if (!barkConfig.url) {
        throw new Error('Bark URL not configured');
      }

      const baseUrl = barkConfig.url.replace(/\/$/, '');
      const url = `${baseUrl}/${encodeURIComponent(alert.title)}/${encodeURIComponent(clip(alert.message, 800))}`;
      await this.http.get(url, { timeout: 10000, params: { group: 'Node Watcher' } });

      logger.info(`Bark notification sent: ${label}`);
      return { service: 'bark', success: true };
    } catch (error) {
      logger.error(`Error sending Bark notification (${label}): ${error.message}`);
      return { service: 'bark', success: false, error: error.message };
    }
  }

  async pushEmail(alert, label) {
    try {
      const emailConfig = this.config.getConfig().notifications.email;

      if (!this.emailTransporter) {
        this.initEmailTransporter();
      }

      if (!this.emailTransporter) {
        throw new Error('Email transporter not initialized');
      }

      const color = alert.online ? '#047857' : '#b91c1c';
      const mailOptions = {
        from: emailConfig.from,
        to: emailConfig.to,
        subject: alert.subject || `[Node Watcher] ${alert.title}`,
        html: `
          <h2 style="color:${color}">${escapeHtml(alert.title)}</h2>
          ${alert.message.split('\n').map(line => `<p>${escapeHtml(line)}</p>`).join('')}
          <hr>
          <p style="color:#666;font-size:12px">Node Watcher 自动通知</p>
        `
      };

      await this.emailTransporter.sendMail(mailOptions);

      logger.info(`Email notification sent: ${label}`);
      return { service: 'email', success: true };
    } catch (error) {
      logger.error(`Error sending email notification (${label}): ${error.message}`);
      return { service: 'email', success: false, error: error.message };
    }
  }

  async pushTelegram(alert, label) {
    try {
      const telegramConfig = this.config.getConfig().notifications.telegram;

      if (!telegramConfig.botToken || !telegramConfig.chatId) {
        throw new Error('Telegram bot token or chat ID not configured');
      }

      const message = clip(
        `<b>${alert.icon || (alert.online ? '🟢' : '🔴')} ${escapeHtml(alert.title)}</b>\n\n${escapeHtml(alert.message)}`, 3900
      );

      const url = `https://api.telegram.org/bot${telegramConfig.botToken}/sendMessage`;

      await this.http.post(url, {
        chat_id: telegramConfig.chatId,
        text: message,
        parse_mode: 'HTML'
      }, { timeout: 10000 });

      logger.info(`Telegram notification sent: ${label}`);
      return { service: 'telegram', success: true };
    } catch (error) {
      logger.error(`Error sending Telegram notification (${label}): ${error.message}`);
      return { service: 'telegram', success: false, error: error.message };
    }
  }

  // A sample of what a real offline alert looks like, so the format can be checked on the phone.
  sampleAlert(now = Date.now()) {
    const minutes = value => new Date(now - value * 60000).toISOString();
    const alert = this.getDigestAlert([{
      kind: 'offline',
      node: { name: '🇭🇰 示例节点 01', server: 'hk.example.com', port: 443, protocol: 'vless', source: { name: '示例订阅' } },
      status: {
        online: false, downSince: minutes(6), outageStart: minutes(6), consecutiveFailures: 3,
        lastResponseTime: 312, lastRtt: 68, lastCheck: new Date(now).toISOString()
      },
      diagnosis: {
        kind: 'timeout', summary: '入口端口无响应（服务器宕机、IP 被封或防火墙拦截）',
        detail: '203.0.113.10:443 连接超时；DNS 正常 → 203.0.113.10'
      },
      uptime24h: 97.9,
      others: []
    }], { now });
    return { ...alert, title: `测试通知 · ${alert.title}`, subject: `[Node Watcher] 测试通知 · ${alert.title}` };
  }

  async testNotification(service) {
    const alert = this.sampleAlert();
    switch (service) {
      case 'bark':
        return await this.pushBark(alert, 'test');
      case 'email':
        return await this.pushEmail(alert, 'test');
      case 'telegram':
        return await this.pushTelegram(alert, 'test');
      default:
        return { success: false, error: 'Unknown service' };
    }
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
}

const notificationService = new NotificationService();
module.exports = notificationService;
module.exports.NotificationService = NotificationService;
module.exports.escapeHtml = escapeHtml;
