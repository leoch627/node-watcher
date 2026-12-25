const express = require('express');
const config = require('../utils/config');
const subscriptionService = require('../services/subscription');
const schedulerService = require('../services/scheduler');

const router = express.Router();

router.get('/', (req, res) => {
  const imports = (config.getConfig().imports || []).map(({ content, ...item }) => item);
  res.json({ success: true, imports });
});

router.get('/:id', (req, res) => {
  const item = (config.getConfig().imports || []).find(entry => entry.id === req.params.id);
  if (!item) return res.status(404).json({ success: false, error: '找不到这组节点，可能已经删除了' });
  return res.json({ success: true, import: item });
});

router.post('/preview', (req, res) => {
  const { content } = req.body;
  if (typeof content !== 'string' || !content.trim()) {
    return res.status(400).json({ success: false, error: '请贴上节点链接或 Clash 配置' });
  }
  const parsed = subscriptionService.parseContent(content);
  return res.json({
    success: true,
    format: parsed.format,
    nodeCount: parsed.proxies.length,
    nodes: parsed.proxies.slice(0, 20).map(item => ({ name: item.name, type: item.type, server: item.server })),
    errors: parsed.errors.slice(0, 20)
  });
});

router.post('/', async (req, res) => {
  const { name, content } = req.body;
  if (!name || typeof content !== 'string' || !content.trim()) {
    return res.status(400).json({ success: false, error: '请填写名字和节点内容' });
  }
  const parsed = subscriptionService.parseContent(content);
  if (parsed.proxies.length === 0) {
    return res.status(400).json({ success: false, error: '没有识别到能用的节点，请检查贴的内容' });
  }
  const item = config.addImport({ name: String(name).trim(), content, nodeCount: parsed.proxies.length });
  await schedulerService.rebuildNodes();
  return res.status(201).json({ success: true, import: { ...item, content: undefined }, errors: parsed.errors });
});

router.patch('/:id', async (req, res) => {
  const current = (config.getConfig().imports || []).find(entry => entry.id === req.params.id);
  if (!current) return res.status(404).json({ success: false, error: '找不到这组节点，可能已经删除了' });
  const updates = {};
  if (req.body.name !== undefined) {
    const name = String(req.body.name).trim();
    if (!name) return res.status(400).json({ success: false, error: '请填写名字' });
    updates.name = name;
  }
  if (req.body.enabled !== undefined) {
    updates.enabled = Boolean(req.body.enabled);
  }
  let errors = [];
  if (req.body.content !== undefined) {
    const content = String(req.body.content);
    if (!content.trim()) return res.status(400).json({ success: false, error: '请贴上节点链接或 Clash 配置' });
    const parsed = subscriptionService.parseContent(content);
    if (parsed.proxies.length === 0) {
      return res.status(400).json({ success: false, error: '没有识别到能用的节点，请检查贴的内容' });
    }
    updates.content = content;
    updates.nodeCount = parsed.proxies.length;
    errors = parsed.errors;
  }
  const updated = config.updateImport(req.params.id, updates);
  await schedulerService.rebuildNodes();
  return res.json({ success: true, import: { ...updated, content: undefined }, errors });
});

router.delete('/:id', async (req, res) => {
  if (!config.removeImport(req.params.id)) {
    return res.status(404).json({ success: false, error: '找不到这组节点，可能已经删除了' });
  }
  await schedulerService.rebuildNodes();
  return res.json({ success: true });
});

module.exports = router;
