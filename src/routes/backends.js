const express = require('express');
const backends = require('../miaospeed/backends');
const registry = require('../services/probes');
const { peekCertificate } = require('../miaospeed/session');
const { generateMtlsBundle } = require('../utils/certs');

const router = express.Router();
const SAFE_IMAGE = /^[A-Za-z0-9._\/:@-]+$/;
const MIAOSPEED_IMAGE = SAFE_IMAGE.test(process.env.MIAOSPEED_IMAGE || '') ? process.env.MIAOSPEED_IMAGE : 'airportr/miaospeed:4.7.8';
const installScript = require('../services/installScript');
// Optional custom location of the one-click installer; by default the panel serves its own copy.
const CUSTOM_SCRIPT_URL = process.env.PROBE_SCRIPT_URL || '';
const GITHUB_SCRIPT_URL = 'https://raw.githubusercontent.com/leoch627/node-watcher/main/node-watcher.sh';

// POSIX single-quoting: the commands below are pasted into a root shell.
const sq = value => `'${String(value).replace(/'/g, "'\\''")}'`;

// Downloads the installer from GitHub: mirrors first on a mainland China IP, otherwise direct first with
// the mirrors as fallback (the country lookup may be blocked too). No wget -t: BusyBox lacks it.
const FROM_GITHUB = `{ M='https://gh-proxy.com/ https://ghproxy.net/'; O="'' $M"; case "$(wget -qO- -T 4 https://www.cloudflare.com/cdn-cgi/trace 2>/dev/null || wget -qO- -T 4 https://ipinfo.io/country 2>/dev/null)" in `
  + `*loc=CN*|CN) O="$M ''";; esac; `
  + `for m in $O; do [ "$m" = "''" ] && m=; wget -T 15 -O node-watcher.sh "$m"${GITHUB_SCRIPT_URL} && break; done; }`;

// Shell snippet that leaves a freshly downloaded node-watcher.sh behind or fails. The panel copy must
// match the checksum in the command (which only a signed-in admin sees); otherwise GitHub is used.
function fetchScript(base, source) {
  if (CUSTOM_SCRIPT_URL) return `wget -T 15 -O node-watcher.sh ${sq(CUSTOM_SCRIPT_URL)}`;
  if (source === 'github' || !installScript.installer) return FROM_GITHUB;
  const url = `${base.replace(/^ws/, 'http')}${installScript.PATH}`;
  return `{ { wget -T 15 -O node-watcher.sh ${sq(url)} && echo '${installScript.installer.sha256}  node-watcher.sh' | sha256sum -c - ; } || ${FROM_GITHUB}; }`;
}

// Base URL miaospeed backends dial for reverse links. Behind an HTTPS reverse proxy this is
// wss://<domain>; MIAOSPEED_PUBLIC_URL overrides what the request suggests. The Host header is
// client-controlled, so it is parsed and only a plain host[:port] is accepted.
function reverseBase(req) {
  const configured = String(process.env.MIAOSPEED_PUBLIC_URL || '').trim().replace(/\/+$/, '');
  const candidate = configured ? configured.replace(/^http/, 'ws') : `${req.protocol === 'https' ? 'wss' : 'ws'}://${req.get('host') || ''}`;
  try {
    const url = new URL(candidate);
    if (['ws:', 'wss:'].includes(url.protocol) && /^[A-Za-z0-9.:[\]-]+$/.test(url.host)) {
      return `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, '')}`;
    }
  } catch (_) { /* fall through */ }
  return 'ws://localhost';
}

// Everything a new reverse backend needs: its URL plus ready-to-run commands per platform.
function connectInfo(req, record) {
  const base = reverseBase(req);
  const url = `${base}${backends.REVERSE_PREFIX}${encodeURIComponent(record.id)}`;
  // -upload: miaospeed refuses upload speed tests unless it is started with it.
  const args = `server -connect ${sq(url)} -token ${sq(record.token)} -upload`;
  const probe = (mode, source) => `${fetchScript(base, source)} && bash node-watcher.sh probe${mode ? ` --mode ${mode}` : ''} --connect ${sq(url)} --token ${sq(record.token)}`;
  return {
    url,
    token: record.token,
    secure: url.startsWith('wss://'),
    script: probe(null),
    scriptBinary: probe('binary'),
    scriptGithub: probe(null, 'github'),
    scriptBinaryGithub: probe('binary', 'github'),
    docker: `docker run -d --name miaospeed --restart unless-stopped ${MIAOSPEED_IMAGE} ${args}`,
    binary: `./miaospeed ${args}`,
    // url (validated above) and token (base64url) contain no characters cmd.exe treats specially.
    windows: `miaospeed.exe server -connect "${url}" -token "${record.token}" -upload`
  };
}

const publicRecord = record => ({ id: record.id, name: record.name, type: record.type });

router.get('/', (req, res) => {
  res.json({ success: true, backends: backends.list(), reverseBase: reverseBase(req) });
});

router.post('/', (req, res) => {
  try {
    const record = backends.create(req.body || {});
    res.status(201).json({ success: true, backend: publicRecord(record), ...(record.type === 'reverse' ? connectInfo(req, record) : {}) });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

// A matching set for one forward backend: CA + server pair to install on the backend, client pair
// for the dashboard. Nothing is stored here; the form saves the CA and client pair with the backend.
router.post('/mtls', (req, res) => {
  try {
    const { url, hosts, name } = req.body || {};
    const list = Array.isArray(hosts) ? hosts.map(String) : [];
    if (!list.length && url) {
      try { list.push(new URL(String(url)).hostname); } catch (_) { /* reported below */ }
    }
    res.json({ success: true, ...generateMtlsBundle({ hosts: list, name: String(name || 'miaospeed').slice(0, 40) }) });
  } catch (error) {
    res.status(400).json({ success: false, error: backends.plainError(error.message) });
  }
});

// The certificate a wss:// backend serves, so it can be pinned (trust on first use, confirmed by the admin).
router.post('/peek-cert', async (req, res) => {
  try {
    const { url, servername } = req.body || {};
    res.json({ success: true, certificate: await peekCertificate(url, { servername: servername ? String(servername) : null }) });
  } catch (error) {
    res.status(400).json({ success: false, error: backends.plainError(error.message) });
  }
});

router.patch('/:id', (req, res) => {
  try {
    const record = backends.update(req.params.id, req.body || {});
    if (!record) return res.status(404).json({ success: false, error: '找不到这个检测点，可能已经删掉了' });
    res.json({ success: true });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

router.post('/:id/rotate', (req, res) => {
  try {
    const record = backends.rotateToken(req.params.id);
    if (!record) return res.status(404).json({ success: false, error: '找不到这个检测点，可能已经删掉了' });
    res.json({ success: true, backend: publicRecord(record), ...connectInfo(req, record) });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

router.post('/:id/check', async (req, res) => {
  const record = backends.find(req.params.id);
  if (!record || record.type !== 'forward') return res.status(404).json({ success: false, error: '找不到这个检测点，可能已经删掉了' });
  const state = await backends.checkForward(record);
  res.json({ success: state.online, ...state, error: state.error || undefined });
});

router.delete('/:id', (req, res) => {
  try {
    if (!backends.remove(req.params.id)) return res.status(404).json({ success: false, error: '找不到这个检测点，可能已经删掉了' });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
  registry.forget(req.params.id);
  res.json({ success: true });
});

module.exports = router;
module.exports.connectInfo = connectInfo;
