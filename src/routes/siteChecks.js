const express = require('express');
const siteMonitor = require('../services/siteMonitor');

const router = express.Router();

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
    res.status(400).json({ success: false, error: error.message });
  }
});

router.patch('/:id', (req, res) => {
  try {
    const site = siteMonitor.update(req.params.id, req.body);
    if (!site) return res.status(404).json({ success: false, error: 'Site not found' });
    res.json({ success: true, site });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

router.delete('/:id', (req, res) => {
  try {
    if (!siteMonitor.remove(req.params.id)) return res.status(404).json({ success: false, error: 'Site not found' });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;
