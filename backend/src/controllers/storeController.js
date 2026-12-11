const { sql, getPool } = require('../config/db');
const {
  TOPICS,
  VALID_DEVICES,
  sendCommandWithAck,
  pushFullSyncToEsp,
  getSystemState
} = require('../services/mqttBridge');

const ALLOWED_DEVICES = VALID_DEVICES || ['door', 'fan', 'light', 'cooler', 'sprinkler', 'alarm'];

// GET /api/health
exports.getHealth = async (req, res) => {
  let dbConnected = false;
  try {
    await getPool();
    dbConnected = true;
  } catch {}
  const sys = getSystemState();
  res.json({
    status: dbConnected && sys.brokerConnected ? 'HEALTHY' : 'DEGRADED',
    sqlServer: dbConnected,
    hiveMqBroker: sys.brokerConnected,
    esp32Online: sys.espOnline,
    topics: sys.topics,
    serverTime: new Date().toISOString()
  });
};

// GET /api/dashboard
exports.getDashboard = async (req, res) => {
  try {
    const pool = await getPool();
    const [devicesRes, rulesRes, alertsRes, logsRes, sensorHistoryRes] = await Promise.all([
      pool.request().query('SELECT * FROM Devices ORDER BY DeviceCode'),
      pool.request().query('SELECT TOP 1 * FROM AutomationRules WHERE Id = 1'),
      pool.request().query('SELECT TOP 30 * FROM Alerts ORDER BY Id DESC'),
      pool.request().query('SELECT TOP 50 * FROM CommandLogs ORDER BY Id DESC'),
      pool.request().query('SELECT TOP 16 * FROM SensorLogs ORDER BY Id DESC')
    ]);

    const sys = getSystemState();
    const history = sensorHistoryRes.recordset.reverse();
    const s = history[history.length - 1] || {};
    const telemetry = sys.latestTelemetry || {
      rtcTime: s.RtcTime || '--:--:--',
      temperature: s.Temperature ?? 0,
      humidity: s.Humidity ?? 0,
      fridgeTemp: s.FridgeTemp ?? 4.5,
      powerWatts: s.PowerWatts ?? 1200,
      shelfWeightKg: s.ShelfWeightKg ?? 3.2,
      vaultOpen: !!s.VaultOpen,
      smokeLevel: s.SmokeLevel ?? 0,
      flameLevel: s.FlameLevel ?? 0,
      soundLevel: s.SoundLevel ?? 0,
      lightLevel: s.LightLevel ?? 0,
      shelfStockPercent: s.ShelfStockPercent ?? 100,
      visitorCount: s.VisitorCount ?? 0,
      motionDetected: !!s.MotionDetected,
      isFireDanger: false,
      sensorHealth: { dhtOk: s.DhtOk !== false, ultrasonicOk: s.UltrasonicOk !== false, rtcOk: true }
    };

    res.json({
      system: {
        hiveMqBroker: sys.brokerConnected,
        esp32Online: sys.espOnline,
        topics: sys.topics
      },
      telemetry,
      sensorHistory: history,
      devices: devicesRes.recordset,
      rules: rulesRes.recordset[0],
      alerts: alertsRes.recordset,
      commandLogs: logsRes.recordset
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

// POST /api/devices/:code/control
exports.controlDevice = async (req, res) => {
  try {
    const { code } = req.params;
    const { mode, isOn, reason } = req.body;
    if (!ALLOWED_DEVICES.includes(code)) {
      return res.status(400).json({ success: false, error: `Ma thiet bi '${code}' khong hop le` });
    }

    const actionType = mode && isOn === undefined ? 'SET_MODE' : 'SET_STATE';
    const result = await sendCommandWithAck({
      deviceCode: code,
      actionType,
      payload: {
        action: 'CONTROL_DEVICE',
        deviceCode: code,
        ...(mode ? { mode } : {}),
        ...(isOn !== undefined ? { isOn, forceManual: true } : {})
      },
      source: 'WEB_MANUAL',
      reason: reason || (mode ? `Chuyen che do ${mode}` : `Dieu khien tay -> ${isOn ? 'BAT' : 'TAT'}`)
    });

    res.status(result.success ? 200 : 202).json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

// POST /api/devices/bulk-mode
exports.setBulkMode = async (req, res) => {
  try {
    const mode = req.body.mode === 'MANUAL' ? 'MANUAL' : 'AUTO';
    const pool = await getPool();
    await pool.request()
      .input('mode', sql.NVarChar(10), mode)
      .query(`UPDATE Devices SET Mode = @mode, LastSource = 'WEB_MANUAL', UpdatedAt = GETDATE()`);

    const result = await sendCommandWithAck({
      deviceCode: 'all',
      actionType: 'BULK_MODE',
      payload: { action: 'BULK_MODE', mode },
      source: 'WEB_MANUAL',
      reason: `Chuyen toan bo 6 thiet bi sang ${mode}`
    });

    res.status(result.success ? 200 : 202).json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

// POST /api/emergency/reset
exports.resetEmergency = async (req, res) => {
  try {
    const result = await sendCommandWithAck({
      deviceCode: 'emergency',
      actionType: 'RESET_EMERGENCY',
      payload: { action: 'RESET_EMERGENCY' },
      source: 'WEB_MANUAL',
      reason: 'Quan tri vien xac nhan tat bao dong khan cap'
    });
    res.status(result.success ? 200 : 202).json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

// PUT /api/rules
exports.updateRules = async (req, res) => {
  try {
    const r = req.body;
    const pool = await getPool();
    await pool.request()
      .input('maxTemp', sql.Float, Number(r.maxTemp))
      .input('maxHumidity', sql.Float, Number(r.maxHumidity ?? 75))
      .input('maxFridgeTemp', sql.Float, Number(r.maxFridgeTemp ?? 8))
      .input('maxPowerWatts', sql.Int, Number(r.maxPowerWatts ?? 3500))
      .input('minShelfWeightKg', sql.Float, Number(r.minShelfWeightKg ?? 1.0))
      .input('maxSmoke', sql.Int, Number(r.maxSmoke))
      .input('maxFlame', sql.Int, Number(r.maxFlame))
      .input('maxSound', sql.Int, Number(r.maxSound))
      .input('minLight', sql.Int, Number(r.minLight))
      .input('minShelfStock', sql.Int, Number(r.minShelfStock))
      .input('night', sql.Bit, r.securityNightMode ? 1 : 0)
      .query(`
        UPDATE AutomationRules
        SET MaxTemp=@maxTemp,
            MaxHumidity=@maxHumidity,
            MaxFridgeTemp=@maxFridgeTemp,
            MaxPowerWatts=@maxPowerWatts,
            MinShelfWeightKg=@minShelfWeightKg,
            MaxSmoke=@maxSmoke,
            MaxFlame=@maxFlame,
            MaxSound=@maxSound,
            MinLight=@minLight,
            MinShelfStock=@minShelfStock,
            SecurityNightMode=@night,
            UpdatedAt=GETDATE()
        WHERE Id = 1
      `);

    const result = await sendCommandWithAck({
      topic: TOPICS.RULES,
      deviceCode: 'rules',
      actionType: 'UPDATE_RULES',
      payload: {
        maxTemp: Number(r.maxTemp),
        maxHumidity: Number(r.maxHumidity ?? 75),
        maxFridgeTemp: Number(r.maxFridgeTemp ?? 8),
        maxPowerWatts: Number(r.maxPowerWatts ?? 3500),
        minShelfWeightKg: Number(r.minShelfWeightKg ?? 1.0),
        maxSmoke: Number(r.maxSmoke),
        maxFlame: Number(r.maxFlame),
        maxSound: Number(r.maxSound),
        minLight: Number(r.minLight),
        minShelfStock: Number(r.minShelfStock),
        securityNightMode: !!r.securityNightMode
      },
      source: 'WEB_MANUAL',
      reason: 'Cap nhat bo nguong V3 & an ninh'
    });

    res.status(result.success ? 200 : 202).json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

// POST /api/system/sync
exports.forceSync = async (req, res) => {
  try {
    await pushFullSyncToEsp();
    res.json({ success: true, message: 'Da gui goi dong bo SQL Server -> MQTT -> ESP32' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

// GET /api/logs/commands
exports.getCommandLogs = async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit || '60', 10), 200);
    const source = req.query.source;
    const pool = await getPool();
    const request = pool.request().input('limit', sql.Int, limit);
    let query = 'SELECT TOP (@limit) * FROM CommandLogs';
    if (source && source !== 'ALL') {
      request.input('source', sql.NVarChar(30), source);
      query += ' WHERE Source = @source';
    }
    query += ' ORDER BY Id DESC';
    const result = await request.query(query);
    res.json({ success: true, count: result.recordset.length, data: result.recordset });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

// GET /api/logs/sensors
exports.getSensorLogs = async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit || '40', 10), 200);
    const pool = await getPool();
    const result = await pool.request()
      .input('limit', sql.Int, limit)
      .query('SELECT TOP (@limit) * FROM SensorLogs ORDER BY Id DESC');
    res.json({ success: true, count: result.recordset.length, data: result.recordset });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

// PATCH /api/alerts/resolve-all
exports.resolveAllAlerts = async (req, res) => {
  try {
    const pool = await getPool();
    const result = await pool.request().query(`
      UPDATE Alerts SET IsResolved = 1, ResolvedAt = GETDATE()
      WHERE IsResolved = 0
    `);
    res.json({ success: true, resolvedCount: result.rowsAffected[0] || 0 });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

// PATCH /api/alerts/:id/resolve
exports.resolveAlert = async (req, res) => {
  try {
    const pool = await getPool();
    const result = await pool.request()
      .input('id', sql.Int, parseInt(req.params.id, 10))
      .query(`
        UPDATE Alerts SET IsResolved = 1, ResolvedAt = GETDATE()
        OUTPUT INSERTED.*
        WHERE Id = @id
      `);
    res.json({ success: true, alert: result.recordset[0] });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};