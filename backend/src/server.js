const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const express = require('express');
const http = require('http');
const cors = require('cors');
const { Server } = require('socket.io');

const { getPool } = require('./config/db');
const { initMqttBridge, getSystemState } = require('./services/mqttBridge');
const apiRoutes = require('./routes/api');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST', 'PUT', 'PATCH'] }
});

app.use(cors());
app.use(express.json());
app.get('/', (req, res) => {
  const webUrl = process.env.FRONTEND_URL || '';
  const apkUrl = process.env.APK_DOWNLOAD_URL || '';
  const qrUrl = webUrl
    ? `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(webUrl)}`
    : '';

  res.type('html').send(`<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>SmartStore IoT V3 Pro</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: system-ui, -apple-system, sans-serif;
      background: #070b14; color: #f8fafc;
      min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 24px;
    }
    .card {
      background: #0f172a; border: 1px solid #1e293b; border-radius: 20px;
      padding: 32px; max-width: 520px; width: 100%; text-align: center;
    }
    .badge {
      display: inline-block; background: #064e3b; color: #34d399;
      border: 1px solid #10b98155; border-radius: 999px;
      padding: 4px 12px; font-size: 12px; font-weight: 700; margin-bottom: 14px;
    }
    h1 { font-size: 24px; margin-bottom: 8px; }
    p { color: #94a3b8; font-size: 14px; margin-bottom: 24px; }
    .qr { background: #fff; padding: 10px; border-radius: 12px; display: inline-block; margin-bottom: 18px; }
    .qr img { display: block; width: 180px; height: 180px; }
    .actions { display: flex; flex-direction: column; gap: 12px; margin-bottom: 22px; }
    a.btn {
      display: block; padding: 14px; border-radius: 12px; font-weight: 800;
      text-decoration: none; font-size: 14px;
    }
    .btn-web { background: #10b981; color: #022c22; }
    .btn-apk { background: #0284c7; color: #fff; }
    .btn-disabled { background: #1e293b; color: #64748b; pointer-events: none; }
    .links { font-size: 13px; color: #64748b; display: flex; justify-content: center; gap: 18px; }
    .links a { color: #38bdf8; text-decoration: none; }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">● BACKEND ONLINE</div>
    <h1>SmartStore IoT V3 Pro</h1>
    <p>Hệ thống giám sát &amp; điều khiển cửa hàng thông minh (MQTT ↔ SQL Server).</p>

    ${qrUrl ? `<div class="qr"><img src="${qrUrl}" alt="QR Web App" /></div>` : ''}

    <div class="actions">
      <a class="btn ${webUrl ? 'btn-web' : 'btn-disabled'}" href="${webUrl || '#'}">
        ${webUrl ? '🌐 Mở Web App' : '🌐 Web App (chưa cấu hình FRONTEND_URL)'}
      </a>
      <a class="btn ${apkUrl ? 'btn-apk' : 'btn-disabled'}" href="${apkUrl || '#'}" ${apkUrl ? 'download="SmartStore-IoT.apk"' : ''}>
        ${apkUrl ? '📱 Tải Android APK' : '📱 Android APK (chưa cấu hình APK_DOWNLOAD_URL)'}
      </a>
    </div>

    <div class="links">
      <a href="/api/health">API Health</a>
      <a href="/api/dashboard">API Dashboard</a>
    </div>
  </div>
</body>
</html>`);
});
app.use('/api', apiRoutes);

initMqttBridge(io);

io.on('connection', (socket) => {
  const sys = getSystemState();
  socket.emit('system_health', {
    brokerConnected: sys.brokerConnected,
    espOnline: sys.espOnline,
    topicPrefix: process.env.MQTT_TOPIC_PREFIX
  });
  if (sys.latestTelemetry) socket.emit('telemetry', sys.latestTelemetry);
});

const PORT = process.env.PORT || 5000;
server.listen(PORT,'0.0.0.0', async () => {
  console.log(`[Backend V3 Pro] Dang chay tai http://localhost:${PORT}`);
  try {
    await getPool();
  } catch {
    console.error('[Backend V3 Pro] Chua ket noi duoc SQL Server - kiem tra TCP/IP 1433 & sa/123456');
  }
});