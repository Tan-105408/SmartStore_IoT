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