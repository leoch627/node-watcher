const express = require('express');
const router = express.Router();
const config = require('../utils/config');
const schedulerService = require('../services/scheduler');

// Get system status
router.get('/status', (req, res) => {
  try {
    const status = schedulerService.getStatus();
    res.json({
      success: true,
      status
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// Get configuration
router.get('/config', (req, res) => {
  try {
    const cfg = config.getConfig();
    
    // Don't expose sensitive data
    const safeConfig = {
      server: cfg.server,
      monitoring: cfg.monitoring
    };

    res.json({
      success: true,
      config: safeConfig
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// Update monitoring settings. Every provided field is validated first; nothing is applied unless all are valid.
const INTEGER_FIELDS = [
  ['checkIntervalMinutes', 1, 1440, '检测间隔'],
  // miaospeed accepts per-request timeouts up to 10 s.
  ['timeoutSeconds', 1, 10, '等待时间'],
  ['retryAttempts', 0, 3, '重试次数'],
  ['failureThreshold', 1, 10, '判定连不上的次数'],
  ['recoveryThreshold', 1, 10, '判定恢复的次数'],
  ['flapCount', 2, 10, '时好时坏的断开次数'],
  ['flapWindowMinutes', 10, 1440, '时好时坏的统计时间'],
  ['subscriptionRefreshMinutes', 1, 1440, '订阅更新间隔']
];

router.put('/monitoring', (req, res) => {
  try {
    const body = req.body || {};
    const updates = {};

    for (const [key, min, max, label] of INTEGER_FIELDS) {
      if (body[key] === undefined || body[key] === null || body[key] === '') continue;
      const value = Number(body[key]);
      if (!Number.isInteger(value) || value < min || value > max) {
        return res.status(400).json({
          success: false,
          error: `${label}要填 ${min} 到 ${max} 之间的整数`
        });
      }
      updates[key] = value;
    }

    if (body.customHealthCheckUrl !== undefined) {
      const url = String(body.customHealthCheckUrl || '').trim();
      if (url) {
        let parsed;
        try { parsed = new URL(url); } catch (_) { parsed = null; }
        if (!parsed || !['http:', 'https:'].includes(parsed.protocol)) {
          return res.status(400).json({
            success: false,
            error: '检测网址要以 http:// 或 https:// 开头'
          });
        }
      }
      updates.customHealthCheckUrl = url;
    }

    if (body.unifiedDelay !== undefined) {
      if (typeof body.unifiedDelay !== 'boolean') {
        return res.status(400).json({ success: false, error: '延迟算法只能选开或关' });
      }
      updates.unifiedDelay = body.unifiedDelay;
    }

    for (const [key, label] of [['pruneRemovedNodes', '自动移除节点'], ['notifyRecovery', '恢复提醒'], ['flapDetection', '时好时坏判断']]) {
      if (body[key] === undefined) continue;
      if (typeof body[key] !== 'boolean') {
        return res.status(400).json({ success: false, error: `${label}只能选开或关` });
      }
      updates[key] = body[key];
    }

    const cfg = config.getConfig();
    const pruneChanged = updates.pruneRemovedNodes !== undefined && updates.pruneRemovedNodes !== (cfg.monitoring?.pruneRemovedNodes === true);
    cfg.monitoring = { ...(cfg.monitoring || {}), ...updates };
    config.updateConfig(cfg);
    // Turning pruning on drops the nodes kept from earlier fetches right away.
    if (pruneChanged) schedulerService.rebuildNodes().catch(() => {});

    // Restart the timers when either interval changed
    if (updates.checkIntervalMinutes !== undefined || updates.subscriptionRefreshMinutes !== undefined) {
      schedulerService.startMonitoring();
    }

    res.json({
      success: true,
      message: 'Monitoring settings updated'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

module.exports = router;
