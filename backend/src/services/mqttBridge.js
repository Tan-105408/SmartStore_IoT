const mqtt = require('mqtt');
const crypto = require('crypto');
const { sql, getPool } = require('../config/db');

const PREFIX = process.env.MQTT_TOPIC_PREFIX || 'smartstore/shop2204';
const TOPICS = {
  STATUS: `${PREFIX}/status`,
  TELEMETRY: `${PREFIX}/telemetry`,
  COMMAND: `${PREFIX}/command`,
  ACK: `${PREFIX}/ack`,
  EVENT: `${PREFIX}/event`,
  RULES: `${PREFIX}/rules`,
  ALERT: `${PREFIX}/alert`,
  SYNC_REQ: `${PREFIX}/sync-request`
};

const VALID_DEVICES = ['door', 'fan', 'light', 'cooler', 'sprinkler', 'alarm'];

let client = null;
let ioRef = null;
let brokerConnected = false;
let espOnline = false;
let latestTelemetry = null;
let lastSensorSaveMs = 0;
const alertCooldowns = {};
const pendingAcks = new Map();

function initMqttBridge(io) {
  ioRef = io;
  const options = {
    clientId: `SmartStoreBridgeV3_${crypto.randomBytes(3).toString('hex')}`,
    clean: true,
    reconnectPeriod: 3000
  };
  if (process.env.MQTT_USERNAME) {
    options.username = process.env.MQTT_USERNAME;
    options.password = process.env.MQTT_PASSWORD || '';
  }

  client = mqtt.connect(process.env.MQTT_BROKER_URL, options);

  client.on('connect', () => {
    brokerConnected = true;
    console.log('[MQTT Bridge V3] Ket noi thanh cong:', process.env.MQTT_BROKER_URL);
    client.subscribe(Object.values(TOPICS), (err) => {
      if (!err) console.log('[MQTT Bridge V3] Da subscribe toan bo 8 topics:', PREFIX);
    });
    emitSystemHealth();
  });

  client.on('offline', () => {
    brokerConnected = false;
    emitSystemHealth();
  });

  client.on('error', (err) => {
    console.error('[MQTT Bridge V3] Loi ket noi Broker:', err.message);
  });

  client.on('message', async (topic, rawMsg) => {
    let data;
    try {
      data = JSON.parse(rawMsg.toString());
    } catch {
      return;
    }

    try {
      if (topic === TOPICS.STATUS) {
        await handleStatus(data);
      } else if (topic === TOPICS.TELEMETRY) {
        await handleTelemetry(data);
      } else if (topic === TOPICS.ACK) {
        await handleAck(data);
      } else if (topic === TOPICS.EVENT) {
        await handleAutoEvent(data);
      } else if (topic === TOPICS.ALERT) {
        await handleAlert(data);
      } else if (topic === TOPICS.SYNC_REQ) {
        await pushFullSyncToEsp();
      } else if (topic === TOPICS.COMMAND && !data._fromBackend) {
        await logExternalCommand(data);
      }
    } catch (err) {
      console.error(`[MQTT Bridge V3] Loi xu ly ${topic}:`, err.message);
    }
  });
}

function emitSystemHealth() {
  if (ioRef) {
    ioRef.emit('system_health', {
      brokerConnected,
      espOnline,
      topicPrefix: PREFIX,
      timestamp: new Date().toISOString()
    });
  }
}

async function handleStatus(data) {
  espOnline = !!data.online;
  const pool = await getPool();
  await pool.request()
    .input('nodeId', sql.NVarChar(50), data.nodeId || 'ESP32-STORE-01')
    .input('online', sql.Bit, espOnline ? 1 : 0)
    .query(`
      IF EXISTS (SELECT 1 FROM SystemNodes WHERE NodeId = @nodeId)
        UPDATE SystemNodes SET IsOnline = @online, LastSeen = GETDATE() WHERE NodeId = @nodeId
      ELSE
        INSERT INTO SystemNodes (NodeId, IsOnline) VALUES (@nodeId, @online)
    `);
  emitSystemHealth();
}

async function handleTelemetry(data) {
  espOnline = true;
  latestTelemetry = {
    rtcTime: data.rtcTime || new Date().toLocaleTimeString('vi-VN', { hour12: false }),
    temperature: Number(data.temperature ?? 0),
    humidity: Number(data.humidity ?? 0),
    fridgeTemp: Number(data.fridgeTemp ?? 4.5),
    powerWatts: Number(data.powerWatts ?? 0),
    shelfWeightKg: Number(data.shelfWeightKg ?? 0),
    vaultOpen: !!data.vaultOpen,
    smokeLevel: Number(data.smokeLevel ?? 0),
    flameLevel: Number(data.flameLevel ?? 0),
    soundLevel: Number(data.soundLevel ?? 0),
    lightLevel: Number(data.lightLevel ?? 0),
    shelfStockPercent: Number(data.shelfStockPercent ?? 0),
    visitorCount: Number(data.visitorCount ?? 0),
    motionDetected: !!data.motionDetected,
    securityNightMode: !!data.securityNightMode,
    isFireDanger: !!data.isFireDanger,
    sensorHealth: data.sensorHealth || { dhtOk: true, ultrasonicOk: true, rtcOk: true },
    devices: data.devices || {},
    timestamp: new Date().toISOString()
  };

  if (ioRef) ioRef.emit('telemetry', latestTelemetry);

  const pool = await getPool();

  // Đồng bộ 6 thiết bị từ phần cứng về SQL Server
  if (data.devices) {
    for (const [code, state] of Object.entries(data.devices)) {
      if (!VALID_DEVICES.includes(code)) continue;
      await pool.request()
        .input('code', sql.NVarChar(30), code)
        .input('mode', sql.NVarChar(10), state.mode || 'AUTO')
        .input('isOn', sql.Bit, state.isOn ? 1 : 0)
        .query(`
          UPDATE Devices SET Mode = @mode, IsOn = @isOn, UpdatedAt = GETDATE()
          WHERE DeviceCode = @code
        `);
    }
  }

  // Lưu SensorLogs mỗi 5 giây
  const now = Date.now();
  if (now - lastSensorSaveMs >= 5000) {
    lastSensorSaveMs = now;
    await pool.request()
      .input('temp', sql.Float, latestTelemetry.temperature)
      .input('hum', sql.Float, latestTelemetry.humidity)
      .input('fridge', sql.Float, latestTelemetry.fridgeTemp)
      .input('power', sql.Int, Math.round(latestTelemetry.powerWatts))
      .input('weight', sql.Float, latestTelemetry.shelfWeightKg)
      .input('vault', sql.Bit, latestTelemetry.vaultOpen ? 1 : 0)
      .input('rtc', sql.NVarChar(20), latestTelemetry.rtcTime)
      .input('smoke', sql.Int, Math.round(latestTelemetry.smokeLevel))
      .input('flame', sql.Int, Math.round(latestTelemetry.flameLevel))
      .input('sound', sql.Int, Math.round(latestTelemetry.soundLevel))
      .input('light', sql.Int, Math.round(latestTelemetry.lightLevel))
      .input('shelf', sql.Int, Math.round(latestTelemetry.shelfStockPercent))
      .input('visitors', sql.Int, Math.round(latestTelemetry.visitorCount))
      .input('motion', sql.Bit, latestTelemetry.motionDetected ? 1 : 0)
      .input('dhtOk', sql.Bit, latestTelemetry.sensorHealth.dhtOk !== false ? 1 : 0)
      .input('ultraOk', sql.Bit, latestTelemetry.sensorHealth.ultrasonicOk !== false ? 1 : 0)
      .query(`
        INSERT INTO SensorLogs
        (Temperature, Humidity, FridgeTemp, PowerWatts, ShelfWeightKg, VaultOpen, RtcTime,
         SmokeLevel, FlameLevel, SoundLevel, LightLevel, ShelfStockPercent, VisitorCount, MotionDetected, DhtOk, UltrasonicOk)
        VALUES (@temp, @hum, @fridge, @power, @weight, @vault, @rtc,
                @smoke, @flame, @sound, @light, @shelf, @visitors, @motion, @dhtOk, @ultraOk)
      `);
  }
}

async function handleAck(ack) {
  const { commandId, deviceCode, ackStatus, mode, isOn, note } = ack;
  const pool = await getPool();

  const pending = pendingAcks.get(commandId);
  const latencyMs = pending ? Date.now() - pending.startedAt : null;

  const res = await pool.request()
    .input('cmdId', sql.NVarChar(64), commandId)
    .input('status', sql.NVarChar(20), ackStatus || 'EXECUTED')
    .input('latency', sql.Int, latencyMs)
    .input('mode', sql.NVarChar(10), mode || null)
    .input('isOn', sql.Bit, isOn !== undefined ? (isOn ? 1 : 0) : null)
    .query(`
      UPDATE CommandLogs
      SET AckStatus = @status,
          LatencyMs = @latency,
          ModeApplied = COALESCE(@mode, ModeApplied),
          StateApplied = COALESCE(@isOn, StateApplied),
          AckedAt = GETDATE()
      OUTPUT INSERTED.*
      WHERE CommandId = @cmdId
    `);

  const updatedLog = res.recordset[0] || { commandId, deviceCode, ackStatus, latencyMs, note };

  if (ackStatus === 'EXECUTED' && VALID_DEVICES.includes(deviceCode)) {
    await pool.request()
      .input('code', sql.NVarChar(30), deviceCode)
      .input('mode', sql.NVarChar(10), mode)
      .input('isOn', sql.Bit, isOn ? 1 : 0)
      .input('src', sql.NVarChar(30), updatedLog.Source || 'WEB_MANUAL')
      .query(`
        UPDATE Devices
        SET Mode = @mode, IsOn = @isOn, LastSource = @src, UpdatedAt = GETDATE()
        WHERE DeviceCode = @code
      `);
  }

  if (ioRef) ioRef.emit('command_log', updatedLog);

  if (pending) {
    clearTimeout(pending.timer);
    pendingAcks.delete(commandId);
    pending.resolve({
      ackStatus: ackStatus || 'EXECUTED',
      latencyMs,
      note,
      mode,
      isOn,
      log: updatedLog
    });
  }
}

async function handleAutoEvent(evt) {
  const pool = await getPool();
  const cmdId = `AUTO-${Date.now()}-${crypto.randomBytes(1).toString('hex')}`;
  const res = await pool.request()
    .input('cmdId', sql.NVarChar(64), cmdId)
    .input('code', sql.NVarChar(30), evt.deviceCode)
    .input('action', sql.NVarChar(30), 'AUTO_TRIGGER')
    .input('mode', sql.NVarChar(10), 'AUTO')
    .input('state', sql.Bit, evt.isOn ? 1 : 0)
    .input('src', sql.NVarChar(30), 'ESP32_AUTO')
    .input('reason', sql.NVarChar(255), evt.reason || 'Cam bien tu dong kich hoat')
    .query(`
      INSERT INTO CommandLogs (CommandId, DeviceCode, ActionType, ModeApplied, StateApplied, Source, Reason, AckStatus, LatencyMs, AckedAt)
      OUTPUT INSERTED.*
      VALUES (@cmdId, @code, @action, @mode, @state, @src, @reason, 'EXECUTED', 0, GETDATE())
    `);

  if (VALID_DEVICES.includes(evt.deviceCode)) {
    await pool.request()
      .input('code', sql.NVarChar(30), evt.deviceCode)
      .input('isOn', sql.Bit, evt.isOn ? 1 : 0)
      .query(`UPDATE Devices SET IsOn = @isOn, LastSource = 'ESP32_AUTO', UpdatedAt = GETDATE() WHERE DeviceCode = @code`);
  }

  if (ioRef) ioRef.emit('command_log', res.recordset[0]);
}

async function handleAlert(a) {
  const now = Date.now();
  const key = a.alertType || 'GENERAL';
  if (alertCooldowns[key] && now - alertCooldowns[key] < 15000) return;
  alertCooldowns[key] = now;

  const pool = await getPool();
  const res = await pool.request()
    .input('type', sql.NVarChar(40), a.alertType)
    .input('sev', sql.NVarChar(20), a.severity || 'WARNING')
    .input('msg', sql.NVarChar(300), a.message)
    .query(`
      INSERT INTO Alerts (AlertType, Severity, Message)
      OUTPUT INSERTED.*
      VALUES (@type, @sev, @msg)
    `);
  if (ioRef) ioRef.emit('alert', res.recordset[0]);
}

async function logExternalCommand(data) {
  const pool = await getPool();
  const cmdId = data.commandId || `MQTT-${Date.now()}`;
  const res = await pool.request()
    .input('cmdId', sql.NVarChar(64), cmdId)
    .input('code', sql.NVarChar(30), data.deviceCode || data.action || 'unknown')
    .input('action', sql.NVarChar(30), data.action || 'CONTROL_DEVICE')
    .input('mode', sql.NVarChar(10), data.mode || null)
    .input('state', sql.Bit, data.isOn !== undefined ? (data.isOn ? 1 : 0) : null)
    .input('src', sql.NVarChar(30), 'HIVEMQ_EXTERNAL')
    .input('reason', sql.NVarChar(255), 'Lenh gui truc tiep tu MQTT Board')
    .query(`
      INSERT INTO CommandLogs (CommandId, DeviceCode, ActionType, ModeApplied, StateApplied, Source, Reason, AckStatus)
      OUTPUT INSERTED.*
      VALUES (@cmdId, @code, @action, @mode, @state, @src, @reason, 'PENDING')
    `);
  if (ioRef) ioRef.emit('command_log', res.recordset[0]);
}

async function pushFullSyncToEsp() {
  if (!client || !brokerConnected) return;
  const pool = await getPool();
  const devRes = await pool.request().query('SELECT DeviceCode, Mode, IsOn FROM Devices');
  const ruleRes = await pool.request().query('SELECT TOP 1 * FROM AutomationRules WHERE Id = 1');

  const devicesMap = {};
  for (const row of devRes.recordset) {
    devicesMap[row.DeviceCode] = { mode: row.Mode, isOn: !!row.IsOn };
  }

  client.publish(TOPICS.COMMAND, JSON.stringify({
    _fromBackend: true,
    commandId: `SYNC-${Date.now()}`,
    action: 'SYNC_STATE',
    devices: devicesMap
  }));

  if (ruleRes.recordset[0]) {
    const r = ruleRes.recordset[0];
    client.publish(TOPICS.RULES, JSON.stringify({
      commandId: `SYNC-RULES-${Date.now()}`,
      maxTemp: r.MaxTemp,
      maxHumidity: r.MaxHumidity,
      maxFridgeTemp: r.MaxFridgeTemp,
      maxPowerWatts: r.MaxPowerWatts,
      minShelfWeightKg: r.MinShelfWeightKg,
      maxSmoke: r.MaxSmoke,
      maxFlame: r.MaxFlame,
      maxSound: r.MaxSound,
      minLight: r.MinLight,
      minShelfStock: r.MinShelfStock,
      securityNightMode: !!r.SecurityNightMode
    }));
  }
  console.log('[SYNC] Da day cau hinh SQL Server (6 thiet bi + 10 nguong) -> ESP32');
}

async function sendCommandWithAck({ topic = TOPICS.COMMAND, deviceCode, actionType, payload, source = 'WEB_MANUAL', reason = '' }) {
  const commandId = `CMD-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
  const pool = await getPool();

  const insertRes = await pool.request()
    .input('cmdId', sql.NVarChar(64), commandId)
    .input('code', sql.NVarChar(30), deviceCode)
    .input('action', sql.NVarChar(30), actionType)
    .input('mode', sql.NVarChar(10), payload.mode || null)
    .input('state', sql.Bit, payload.isOn !== undefined ? (payload.isOn ? 1 : 0) : null)
    .input('src', sql.NVarChar(30), source)
    .input('reason', sql.NVarChar(255), reason)
    .query(`
      INSERT INTO CommandLogs (CommandId, DeviceCode, ActionType, ModeApplied, StateApplied, Source, Reason, AckStatus)
      OUTPUT INSERTED.*
      VALUES (@cmdId, @code, @action, @mode, @state, @src, @reason, 'PENDING')
    `);

  const createdLog = insertRes.recordset[0];
  if (ioRef) ioRef.emit('command_log', createdLog);

  if (!client || !brokerConnected) {
    await pool.request().input('cmdId', sql.NVarChar(64), commandId)
      .query(`UPDATE CommandLogs SET AckStatus = 'TIMEOUT' WHERE CommandId = @cmdId`);
    return {
      success: false,
      commandId,
      ackStatus: 'BROKER_OFFLINE',
      espOnline: false,
      message: 'Backend chua ket noi duoc MQTT Broker!',
      log: { ...createdLog, AckStatus: 'TIMEOUT' }
    };
  }

  const ackPromise = new Promise((resolve) => {
    const timer = setTimeout(async () => {
      pendingAcks.delete(commandId);
      await pool.request()
        .input('cmdId', sql.NVarChar(64), commandId)
        .query(`UPDATE CommandLogs SET AckStatus = 'TIMEOUT' WHERE CommandId = @cmdId`);
      resolve({
        ackStatus: 'TIMEOUT',
        latencyMs: 4000,
        note: 'ESP32 khong phan hoi ACK trong 4 giay',
        log: { ...createdLog, AckStatus: 'TIMEOUT' }
      });
    }, 4000);

    pendingAcks.set(commandId, { resolve, timer, startedAt: Date.now() });
  });

  client.publish(topic, JSON.stringify({ ...payload, commandId, _fromBackend: true }));

  const ackResult = await ackPromise;
  return {
    success: ackResult.ackStatus === 'EXECUTED',
    commandId,
    deviceCode,
    espOnline,
    ...ackResult
  };
}

function getSystemState() {
  return { brokerConnected, espOnline, latestTelemetry, topics: TOPICS };
}

module.exports = {
  TOPICS,
  VALID_DEVICES,
  initMqttBridge,
  sendCommandWithAck,
  pushFullSyncToEsp,
  getSystemState
};