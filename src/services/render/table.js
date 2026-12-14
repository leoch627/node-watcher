// Table cells shared by the PNG reports (40 px rows, 16 px text).
const sharp = require('sharp');
const svg = require('./svg');

const ROW = 40;
const FONT = 16;
const BORDER = '#ececef';
const HEAD_FILL = '#f4f4f5';
const STRIPE = '#fafafa';
const MUTED = '#71717a';
const INK = '#18181b';
const FAILED_FILL = '#f4f4f5';
const TITLE_FILL = '#18181b';

// Latency (ms) as [limit, fill, text]: green when fast, through yellow and orange, red when slow.
const LATENCY_SCALE = [[100, '#dcfce7', '#166534'], [200, '#ecfccb', '#3f6212'], [300, '#fef9c3', '#854d0e'], [500, '#ffedd5', '#9a3412'], [Infinity, '#fee2e2', '#991b1b']];
// Speed (Mbps): pale blue for slow, through blue to cyan for fast (also used by the speed sparkline).
const SPEED_SCALE = [[1, '#eef3fb'], [10, '#e2ecfb'], [50, '#c7dbf8'], [100, '#a9c8f6'], [200, '#86b1f3'], [300, '#6aa3f2'], [500, '#4f9df0'], [800, '#38b7ee'], [Infinity, '#22d0ea']];

const pick = (scale, value) => scale.find(([limit]) => value <= limit)[1];
const pickEntry = (scale, value) => scale.find(([limit]) => value <= limit);

const PROTOCOLS = {
  ss: 'Shadowsocks', ssr: 'ShadowsocksR', vmess: 'VMess', vless: 'VLESS', trojan: 'Trojan',
  hysteria: 'Hysteria', hysteria2: 'Hysteria2', tuic: 'TUIC', wireguard: 'WireGuard', anytls: 'AnyTLS',
  socks5: 'SOCKS5', http: 'HTTP', snell: 'Snell', ssh: 'SSH', mieru: 'Mieru'
};
const protocolLabel = value => PROTOCOLS[String(value || '').toLowerCase()] || String(value || '-').toUpperCase();

function cell(x, y, width, value, { fill = null, color = INK, anchor = 'middle', size = FONT, weight = 400 } = {}) {
  const tx = anchor === 'middle' ? x + width / 2 : x + 12;
  return `${fill ? svg.rect(x, y, width, ROW, fill) : ''}${svg.text(tx, y + ROW / 2, value, { size, color, anchor, weight })}`;
}

// A rounded, softly coloured label centred in the cell.
function pill(x, y, width, value, { fill, color = INK, size = FONT - 1, weight = 500 } = {}) {
  const inset = 7;
  return `<rect x="${x + inset}" y="${y + inset}" width="${Math.max(0, width - inset * 2)}" height="${ROW - inset * 2}" rx="6" fill="${fill}"/>${svg.text(x + width / 2, y + ROW / 2, value, { size, color, anchor: 'middle', weight })}`;
}

// Zebra stripe behind every other row.
const rowBackground = (y, width, index) => (index % 2 ? svg.rect(0, y, width, ROW, STRIPE) : '');

// Node name with its flag drawn as an image; falls back to the region's flag.
function nameCell(x, y, width, name, { region = null } = {}) {
  const { flag, text } = svg.splitFlag(name);
  const code = flag && svg.hasFlag(flag) ? flag : (!flag && region && svg.hasFlag(region) ? region : null);
  const iconSize = 22;
  let out = '';
  let tx = x + 12;
  if (code) {
    out += svg.flag(code, tx, y + (ROW - iconSize) / 2, iconSize);
    tx += iconSize + 8;
  }
  out += svg.text(tx, y + ROW / 2, svg.truncate(text || name, x + width - tx - 10, FONT), { size: FONT, color: INK });
  return out;
}

function latencyCell(x, y, width, value) {
  if (value == null) return cell(x, y, width, '-', { color: MUTED });
  if (!(value > 0)) return cell(x, y, width, '超时', { color: '#b91c1c' });
  const [, fill, color] = pickEntry(LATENCY_SCALE, value);
  return pill(x, y, width, `${value}ms`, { fill, color });
}

function header(columns, y, width) {
  let out = svg.rect(0, y, width, ROW, HEAD_FILL) + `<line x1="0" y1="${y + ROW}" x2="${width}" y2="${y + ROW}" stroke="#d4d4d8"/>`;
  let x = 0;
  for (const column of columns) {
    out += svg.text(x + column.width / 2, y + ROW / 2, column.label, { size: FONT - 1, anchor: 'middle', color: '#3f3f46', weight: 600 });
    x += column.width;
  }
  return out;
}

function verticals(columns, top, bottom) {
  let out = '';
  let x = 0;
  for (const column of columns.slice(0, -1)) {
    x += column.width;
    out += `<line x1="${x}" y1="${top}" x2="${x}" y2="${bottom}" stroke="${BORDER}"/>`;
  }
  return out;
}

const rowLine = (y, width) => `<line x1="0" y1="${y}" x2="${width}" y2="${y}" stroke="${BORDER}"/>`;

// Dark title bar: "Node Watcher" as a brand mark on the left, the report title after it.
function title(width, value) {
  const text = String(value || '').replace(/^Node Watcher\s*[-|]?\s*/, '');
  const brand = 'Node Watcher';
  const brandWidth = svg.textWidth(brand, 15) + 22;
  return svg.rect(0, 0, width, 44, TITLE_FILL)
    + `<rect x="14" y="11" width="${brandWidth}" height="22" rx="5" fill="#ffffff" fill-opacity="0.12"/>`
    + svg.text(25, 22, brand, { size: 15, color: '#ffffff', weight: 600 })
    + svg.text(14 + brandWidth + 14, 22, svg.truncate(text, width - brandWidth - 60, 18), { size: 18, color: '#ffffff', weight: 600 });
}

function footer(lines, y, width) {
  const height = lines.length * 26 + 18;
  let out = svg.rect(0, y, width, height, '#fafafa') + `<line x1="0" y1="${y}" x2="${width}" y2="${y}" stroke="#d4d4d8"/>`;
  lines.forEach((line, index) => {
    out += svg.text(16, y + 22 + index * 26, svg.truncate(line, width - 32, 14), { size: 14, color: index === 0 ? '#3f3f46' : MUTED });
  });
  return { body: out, height };
}

function nameWidth(names, { min = 240, max = 460 } = {}) {
  return Math.round(Math.min(max, Math.max(min, ...names.map(name => svg.textWidth(svg.splitFlag(name).text, FONT) + 64))));
}

async function toPng(document, width, height) {
  // 2x for crisp text unless the image would exceed librsvg's size limits.
  const scale = height * 2 < 30000 && width * 2 < 30000 ? 2 : 1;
  const png = await sharp(Buffer.from(document), { density: 72 * scale, limitInputPixels: false }).png({ compressionLevel: 9 }).toBuffer();
  // The dashboard shows the image at 1 / scale so "original size" means the designed size.
  return Object.assign(png, { scale });
}

const formatTime = iso => new Date(iso).toLocaleString('zh-CN', { hour12: false });

module.exports = {
  ROW, FONT, BORDER, HEAD_FILL, MUTED, INK, FAILED_FILL, LATENCY_SCALE, SPEED_SCALE,
  pick, protocolLabel, cell, pill, rowBackground, nameCell, latencyCell, header, verticals, rowLine, title, footer, nameWidth, toPng, formatTime
};
