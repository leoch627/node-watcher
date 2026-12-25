const express = require('express');
const siteMonitor = require('../services/siteMonitor');

const router = express.Router();
const wording = error => (error.message === 'Could not save configuration' ? '设置没有保存成功，请检查磁盘空间和文件权限' : error.message);

router.get('/', (req, res) => {
  res.json({ success: true, sites: siteMonitor.list() });
});

router.post('/', (req, res) => {
  try {
    const site = siteMonitor.create(req.body);
    res.status(201).json({ success: true, site });
    // Only the new one: an extra round would shorten the time to an alert for the others.
    siteMonitor.check(site).catch(() => {});
  } catch (error) {
    res.status(400).json({ success: false, error: wording(error) });
  }
});

router.patch('/:id', (req, res) => {
  try {
    const site = siteMonitor.update(req.params.id, req.body);
    if (!site) return res.status(404).json({ success: false, error: '找不到这个网站，可能已经删除了' });
    res.json({ success: true, site });
  } catch (error) {
    res.status(400).json({ success: false, error: wording(error) });
  }
});

router.delete('/:id', (req, res) => {
  try {
    if (!siteMonitor.remove(req.params.id)) return res.status(404).json({ success: false, error: '找不到这个网站，可能已经删除了' });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, error: wording(error) });
  }
});

module.exports = router;
