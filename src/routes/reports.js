const express = require('express');
const registry = require('../services/probes');
const reportService = require('../services/report');
const schedulerService = require('../services/scheduler');
const { version } = require('../../package.json');

const router = express.Router();

router.get('/latest.png', async (req, res, next) => {
  try {
    const id = String(req.query.probe || registry.defaultProbeId());
    const monitor = registry.monitorFor(id);
    if (!monitor) return res.status(404).json({ success: false, error: '找不到这个检测点，可能已经删除了' });
    const probeName = registry.list().length > 1 ? registry.list().find(item => item.id === id)?.name : null;
    const png = await reportService.render(monitor.getPublicStats().filter(item => !item.node.retired), {
      probeName, columns: schedulerService.unlockSettings().scripts, appVersion: version
    });
    const name = `node-watcher-report-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '')}.png`;
    res.set({
      'Content-Type': 'image/png',
      'Content-Disposition': `${req.query.download ? 'attachment' : 'inline'}; filename="${name}"`,
      'Cache-Control': 'no-store',
      'X-Image-Scale': String(png.scale || 2)
    });
    res.send(png);
  } catch (error) {
    next(error);
  }
});

module.exports = router;
