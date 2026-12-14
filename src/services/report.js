// PNG matrix of the current node status on one probe: latency, unlock results (miaospeed-scripts,
// coloured like the scripts colour them in Koipy) and the exit region.
const svg = require('./render/svg');
const scripts = require('../miaospeed/scripts');
const {
  ROW, MUTED, INK, protocolLabel, cell, pill, rowBackground, nameCell, latencyCell, header, verticals, rowLine, title, footer, nameWidth, toPng, formatTime
} = require('./render/table');

// Soft fill and text colour per unlock status (the scripts' own colours map onto these statuses).
const STATUS_STYLE = {
  unlocked: ['#dcfce7', '#166534'], limited: ['#ffedd5', '#9a3412'], blocked: ['#fee2e2', '#991b1b'],
  na: ['#f4f4f5', '#71717a'], error: ['#e0f2fe', '#075985']
};
const STATUS_FILL = Object.fromEntries(Object.entries(STATUS_STYLE).map(([key, [fill]]) => [key, fill]));

function serviceCell(x, y, width, value) {
  if (!value) return cell(x, y, width, '-', { color: MUTED });
  const [fill, color] = STATUS_STYLE[value.status] || STATUS_STYLE.na;
  const label = svg.truncate(value.text || value.status, width - 24, 14);
  return pill(x, y, width, label, { fill, color, size: 14 });
}

// "解锁占比" cell: percentage plus a thin bar along the bottom edge.
function ratioCell(x, y, width, ratio) {
  const track = width - 24;
  const bar = Math.round(track * ratio);
  return `${svg.text(x + width / 2, y + ROW / 2 - 4, `${(ratio * 100).toFixed(1)}%`, { size: 14, color: INK, anchor: 'middle', weight: 600 })}`
    + `<rect x="${x + 12}" y="${y + ROW - 11}" width="${track}" height="4" rx="2" fill="#e4e4e7"/>`
    + (bar > 0 ? `<rect x="${x + 12}" y="${y + ROW - 11}" width="${bar}" height="4" rx="2" fill="#22c55e"/>` : '');
}

function regionLabel(status) {
  const claimed = status.node?.region;
  const actual = status.media?.exit?.region;
  if (!claimed && !actual) return '-';
  if (claimed && actual && claimed !== actual) return `${claimed}≠${actual}`;
  return claimed || actual;
}

class ReportService {
  // columns: script ids to show (defaults to the configured unlock columns). title / footerLines
  // replace the defaults; ratioRow adds the "解锁占比" summary row.
  async render(statuses, { probeName = null, columns = scripts.DEFAULT_SCRIPTS, appVersion = '', title: heading = null, footerLines = null, ratioRow = false } = {}) {
    const services = columns.map(id => ({ id, label: scripts.meta(id)?.name || id }));
    const regionalIds = [...new Set(statuses.flatMap(status => Object.entries(status.media?.services || {})
      .filter(([id, value]) => value?.regional && !columns.includes(id)).map(([id]) => id)))];
    const table = [
      { key: 'index', label: '序号', width: 64 },
      { key: 'name', label: '节点名称', width: nameWidth(statuses.map(status => status.node?.name || '')) },
      { key: 'type', label: '类型', width: 130 },
      { key: 'http', label: 'HTTP延迟', width: 110 },
      { key: 'rtt', label: '延迟RTT', width: 110 },
      ...services.map(service => ({ key: `s:${service.id}`, label: service.label, width: Math.max(120, Math.round(svg.textWidth(service.label, 16) + 32)) })),
      ...(regionalIds.length ? [{ key: 'regional', label: '区域服务', width: 320 }] : []),
      { key: 'region', label: '地区', width: 100 }
    ];
    const width = table.reduce((sum, column) => sum + column.width, 0);
    const rows = statuses.length ? statuses : [];
    let body = title(width, heading || `Node Watcher 检测报告${probeName ? ` | ${probeName}` : ''}`) + header(table, 44, width);
    let y = 44 + ROW;
    rows.forEach((status, position) => {
      let x = 0;
      body += rowBackground(y, width, position);
      for (const column of table) {
        const w = column.width;
        if (column.key === 'index') body += cell(x, y, w, String(position + 1), { color: MUTED });
        else if (column.key === 'name') body += nameCell(x, y, w, status.node?.name || '', { region: status.node?.region });
        else if (column.key === 'type') body += cell(x, y, w, protocolLabel(status.node?.protocol));
        else if (column.key === 'http') body += status.online === false ? cell(x, y, w, '离线', { color: '#b91c1c' }) : latencyCell(x, y, w, status.responseTime ?? null);
        else if (column.key === 'rtt') body += latencyCell(x, y, w, status.online === false ? null : status.rtt ?? null);
        else if (column.key === 'region') body += cell(x, y, w, regionLabel(status));
        else if (column.key === 'regional') {
          const text = Object.values(status.media?.services || {}).filter(value => value?.regional)
            .map(value => `${value.label} ${value.text || value.status}`).join(' · ');
          body += cell(x, y, w, svg.truncate(text || '-', w - 24, 14), { anchor: 'start', size: 14, color: text ? INK : MUTED });
        } else body += serviceCell(x, y, w, status.media?.services?.[column.key.slice(2)]);
        x += w;
      }
      body += rowLine(y + ROW, width);
      y += ROW;
    });
    if (rows.length === 0) {
      body += cell(0, y, width, '暂无检测结果', { color: MUTED });
      y += ROW;
    }
    if (ratioRow && rows.length) {
      let x = 0;
      body += svg.rect(0, y, width, ROW, '#f4f4f5') + `<line x1="0" y1="${y}" x2="${width}" y2="${y}" stroke="#d4d4d8"/>`;
      for (const column of table) {
        if (column.key === 'name') body += cell(x, y, column.width, '解锁占比', { anchor: 'start', color: INK, weight: 600 });
        if (column.key.startsWith('s:')) {
          const id = column.key.slice(2);
          const unlocked = rows.filter(status => status.media?.services?.[id]?.status === 'unlocked').length;
          body += ratioCell(x, y, column.width, unlocked / rows.length);
        }
        x += column.width;
      }
      body += rowLine(y + ROW, width);
      y += ROW;
    }
    body += verticals(table, 44, y);
    const foot = footer(footerLines || [
      `版本=${appVersion}  节点=${statuses.length}  在线=${statuses.filter(item => item.online === true).length}  离线=${statuses.filter(item => item.online === false).length}`,
      `生成时间=${formatTime(new Date().toISOString())}  解锁结果来自 miaospeed-scripts，受目标平台策略与网络波动影响，仅供参考`
    ], y, width);
    body += foot.body;
    const height = y + foot.height;
    return toPng(svg.document(width, height, body), width, height);
  }
}

module.exports = new ReportService();
module.exports.STATUS_FILL = STATUS_FILL;
