const express = require('express');
const router = express.Router();
const schedulerService = require('../services/scheduler');
const config = require('../utils/config');
const registry = require('../services/probes');

// The probe a request is about (?probe=<id>); defaults to the first listed probe.
function probeFrom(req) {
  const id = String(req.query.probe || req.body?.probeId || registry.defaultProbeId());
  const monitor = registry.monitorFor(id);
  if (!monitor) return null;
  const listed = registry.list().find(item => item.id === id);
  return { id, name: listed?.name || id, monitor };
}

function withProbes(statuses) {
  if (registry.list().length < 2) return statuses;
  return statuses.map(status => ({
    ...status, probes: registry.nodeAcrossProbes(status.node.id),
    blocked: status.node.retired ? null : schedulerService.blockedVerdict(status.node.id)
  }));
}

// Counts leave out nodes that left their subscription (listed, but no longer checked).
function summarize(statuses) {
  const active = statuses.filter(item => !item.node.retired);
  return {
    total: active.length,
    online: active.filter(item => item.online === true).length,
    offline: active.filter(item => item.online === false).length,
    pending: active.filter(item => item.online == null).length,
    retired: statuses.length - active.length
  };
}

// Get all node status
router.get('/', (req, res) => {
  try {
    const probe = probeFrom(req);
    if (!probe) return res.status(404).json({ success: false, error: 'Probe not found' });
    const status = withProbes(probe.monitor.getAllStatus());
    res.json({
      success: true,
      probe: { id: probe.id, name: probe.name },
      nodes: status,
      summary: summarize(status)
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// Get public statistics (for visitors)
router.get('/public', (req, res) => {
  try {
    const probe = probeFrom(req);
    if (!probe) return res.status(404).json({ success: false, error: 'Probe not found' });
    const stats = withProbes(probe.monitor.getPublicStats());
    res.json({
      success: true,
      probe: { id: probe.id, name: probe.name },
      stats: stats,
      summary: summarize(stats)
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

const latencyHours = req => Math.max(1, Math.min(168, Number(req.query.hours) || 168));

// Latency chart of every node on one probe: summary plus per-bucket average and loss (%), compact.
router.get('/latency', (req, res) => {
  try {
    const probe = probeFrom(req);
    if (!probe) return res.status(404).json({ success: false, error: 'Probe not found' });
    const hours = latencyHours(req);
    const now = Date.now();
    const nodes = {};
    let frame = null;
    for (const status of probe.monitor.getAllStatus()) {
      const { start, step, count, series, summary } = probe.monitor.latencySeries(status.node.id, hours, now);
      frame = { start, step, count };
      nodes[status.node.id] = {
        summary,
        avg: series.map(item => (item?.avg == null ? null : Math.round(item.avg))),
        loss: series.map(item => (item ? Math.round(((item.total - item.ok) / item.total) * 100) : null))
      };
    }
    if (!frame) {
      const { start, step, count } = probe.monitor.latencySeries('', hours, now);
      frame = { start, step, count };
    }
    res.json({
      success: true,
      probe: { id: probe.id, name: probe.name },
      oneRtt: config.getConfig().monitoring?.unifiedDelay !== false,
      ...frame,
      nodes
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Full latency series of one node (min / max / standard deviation per bucket) for the detail chart.
router.get('/:id/latency', (req, res) => {
  try {
    const probe = probeFrom(req);
    if (!probe) return res.status(404).json({ success: false, error: 'Probe not found' });
    const status = probe.monitor.getNodeStatus(req.params.id);
    if (!status) return res.status(404).json({ success: false, error: 'Node not found' });
    res.json({
      success: true,
      probe: { id: probe.id, name: probe.name },
      oneRtt: config.getConfig().monitoring?.unifiedDelay !== false,
      ...probe.monitor.latencySeries(req.params.id, latencyHours(req))
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Trigger manual health check
router.post('/check', async (req, res) => {
  try {
    const nodeIds = Array.isArray(req.body?.nodeIds) && req.body.nodeIds.length > 0
      ? req.body.nodeIds.map(String)
      : null;
    const only = typeof req.body?.probeId === 'string' && req.body.probeId
      ? [req.body.probeId]
      : null;
    const job = await schedulerService.runHealthCheck({
      reload: req.body?.reload === true,
      only,
      nodeIds
    });
    res.json({
      success: true,
      message: 'Health check completed',
      job
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

router.post('/media-check', (req, res) => {
  try {
    const nodeIds = Array.isArray(req.body?.nodeIds) ? req.body.nodeIds : [];
    const probeId = typeof req.body?.probeId === 'string' ? req.body.probeId : null;
    const job = schedulerService.startMediaCheck(nodeIds, probeId);
    res.status(202).json({ success: true, job });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

router.get('/jobs', (req, res) => {
  res.json({ success: true, jobs: schedulerService.getStatus().jobs });
});

// Reload subscriptions
router.post('/reload', async (req, res) => {
  try {
    const nodes = await schedulerService.reloadSubscriptions();
    res.json({
      success: true,
      message: 'Subscriptions reloaded',
      nodeCount: nodes.length
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

function findNodeLabel(id) {
  const all = [...(schedulerService.nodes || []), ...(schedulerService.retiredNodes || [])];
  const node = all.find(item => item.id === id || item.name === id);
  if (!node) return null;
  return node.subscription ? `${node.name} (${node.subscription})` : node.name;
}

// Excluded nodes management
router.get('/excluded', (req, res) => {
  res.json({ success: true, excluded: config.getExcludedNodes() });
});

router.post('/batch-exclude', async (req, res) => {
  try {
    const ids = Array.isArray(req.body?.nodeIds) ? req.body.nodeIds.map(String).filter(Boolean) : [];
    if (ids.length === 0) {
      return res.status(400).json({ success: false, error: 'nodeIds array is required' });
    }
    for (const id of ids) {
      config.addNodeExclusion(id, findNodeLabel(id));
    }
    const nodes = await schedulerService.rebuildNodes();
    return res.json({
      success: true,
      excludedCount: ids.length,
      nodeCount: nodes.length
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

router.delete('/excluded', async (req, res) => {
  try {
    config.clearNodeExclusions();
    const nodes = await schedulerService.rebuildNodes();
    res.json({ success: true, nodeCount: nodes.length });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

router.delete('/excluded/:id', async (req, res) => {
  try {
    if (!config.removeNodeExclusion(req.params.id)) {
      return res.status(404).json({ success: false, error: 'Excluded node not found' });
    }
    const nodes = await schedulerService.rebuildNodes();
    return res.json({ success: true, nodeCount: nodes.length });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

// Delete (Exclude) a node
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    config.addNodeExclusion(id, findNodeLabel(id));
    
    // Rebuild the node list to apply the exclusion
    const nodes = await schedulerService.rebuildNodes();
    
    res.json({
      success: true,
      message: 'Node excluded successfully',
      nodeCount: nodes.length
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

module.exports = router;
