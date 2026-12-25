// The installer shipped with this panel, so probe machines can fetch it here instead of from GitHub.
// Read once: the bytes served and the checksum in the generated commands always match.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function load(file = path.join(__dirname, '../../node-watcher.sh')) {
  try {
    const content = fs.readFileSync(file);
    return { content, sha256: crypto.createHash('sha256').update(content).digest('hex') };
  } catch (_) {
    return null;
  }
}

const installer = load();

function serve(req, res) {
  if (!installer) return res.status(404).type('text/plain').send('installer not available\n');
  return res.set('Cache-Control', 'no-cache').type('text/x-shellscript').send(installer.content);
}

module.exports = { PATH: '/install/node-watcher.sh', installer, serve };
