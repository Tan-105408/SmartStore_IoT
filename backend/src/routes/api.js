const express = require('express');
const ctrl = require('../controllers/storeController');
const router = express.Router();

router.get('/health', ctrl.getHealth);
router.get('/dashboard', ctrl.getDashboard);

router.post('/devices/bulk-mode', ctrl.setBulkMode);
router.post('/devices/:code/control', ctrl.controlDevice);
router.post('/emergency/reset', ctrl.resetEmergency);

router.put('/rules', ctrl.updateRules);
router.post('/system/sync', ctrl.forceSync);

router.get('/logs/commands', ctrl.getCommandLogs);
router.get('/logs/sensors', ctrl.getSensorLogs);
router.patch('/alerts/resolve-all', ctrl.resolveAllAlerts);
router.patch('/alerts/:id/resolve', ctrl.resolveAlert);

module.exports = router;