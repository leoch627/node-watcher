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
  ['checkIntervalMinutes', 1, 1440, '巡检周期（分钟）'],
  // miaospeed accepts per-request timeouts up to 10 s.
  ['timeoutSeconds', 1, 10, '超时（秒）'],
  ['retryAttempts', 0, 3, '重试次数'],
  ['failureThreshold', 1, 10, '失败阈值'],
  ['recoveryThreshold', 1, 10, '恢复阈值'],
  ['flapCount', 2, 10, '抖动次数'],
  ['flapWindowMinutes', 10, 1440, '抖动窗口（分钟）'],
  ['subscriptionRefreshMinutes', 1, 1440, '订阅刷新间隔（分钟）']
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
          error: `${label}必须是 ${min}–${max} 的整数`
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
            error: '探测 URL 必须以 http:// 或 https:// 开头'
          });
        }
      }
      updates.customHealthCheckUrl = url;
    }

    if (body.unifiedDelay !== undefined) {
      if (typeof body.unifiedDelay !== 'boolean') {
        return res.status(400).json({ success: false, error: '延迟口径（unifiedDelay）必须是布尔值' });
      }
      updates.unifiedDelay = body.unifiedDelay;
    }

    if (body.mutedHosts !== undefined) {
      const hosts = Array.isArray(body.mutedHosts) ? body.mutedHosts.map(host => String(host).trim().toLowerCase()) : null;
      if (!hosts || hosts.length > 100 || hosts.some(host => !/^[a-z0-9._:-]{1,253}$/.test(host))) {
        return res.status(400).json({ success: false, error: '静音入口必须是域名或 IP 列表（不带端口和协议，最多 100 个）' });
      }
      updates.mutedHosts = [...new Set(hosts)];
    }

    for (const [key, label] of [['pruneRemovedNodes', '自动删除已移出订阅的节点'], ['notifyRecovery', '恢复通知'], ['flapDetection', '抖动抑制']]) {
      if (body[key] === undefined) continue;
      if (typeof body[key] !== 'boolean') {
        return res.status(400).json({ success: false, error: `${label}必须是布尔值` });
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
