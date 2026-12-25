const express = require('express');
const config = require('../utils/config');
const scripts = require('../miaospeed/scripts');
const schedulerService = require('../services/scheduler');

const router = express.Router();

// Script catalogue (miaospeed-scripts) and the current column selection.
router.get('/', (req, res) => {
  res.json({ success: true, scripts: scripts.list(), settings: schedulerService.unlockSettings(), defaults: scripts.DEFAULT_SCRIPTS });
});

router.put('/', (req, res) => {
  const body = req.body || {};
  const chosen = Array.isArray(body.scripts) ? [...new Set(body.scripts.map(String))] : null;
  if (chosen && chosen.some(id => !scripts.meta(id))) {
    return res.status(400).json({ success: false, error: '选中的解锁项目里有不认识的，请刷新页面再试' });
  }
  if (chosen && chosen.length > 30) return res.status(400).json({ success: false, error: '最多选 30 个解锁项目' });
  // Scheduled unlock check every N hours (0 = off).
  const scheduleHours = body.scheduleHours === undefined ? undefined : Number(body.scheduleHours);
  if (scheduleHours !== undefined && (!Number.isInteger(scheduleHours) || scheduleHours < 0 || scheduleHours > 720)) {
    return res.status(400).json({ success: false, error: '自动测试的间隔要填 0 到 720 之间的整数（小时）' });
  }
  const cfg = config.getConfig();
  cfg.unlock = {
    ...(cfg.unlock || {}),
    ...(chosen ? { scripts: chosen } : {}),
    ...(typeof body.regional === 'boolean' ? { regional: body.regional } : {}),
    ...(scheduleHours !== undefined ? { scheduleHours } : {})
  };
  if (!config.updateConfig(cfg)) return res.status(500).json({ success: false, error: '设置没有保存成功，请检查磁盘空间和文件权限' });
  res.json({ success: true, settings: schedulerService.unlockSettings() });
});

module.exports = router;
