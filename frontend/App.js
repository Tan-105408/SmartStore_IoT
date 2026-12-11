import React, { useEffect, useState } from 'react';
import {
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from 'react-native';
import { createSocket, storeApi } from './src/services/api';
import KpiCard from './src/components/KpiCard';
import TrendChart from './src/components/TrendChart';
import SensorCard from './src/components/SensorCard';
import DeviceControlCard from './src/components/DeviceControlCard';
import LogPanel from './src/components/LogPanel';

const DEVICE_META = {
  door:      { icon: '🚪', name: 'Cửa kéo tự động',       subtitle: 'Servo SG90 • Cảm biến thân nhiệt PIR', danger: false },
  fan:       { icon: '❄️', name: 'Điều hòa / Quạt mát',   subtitle: 'Làm mát không gian bán hàng (DHT22)',  danger: false },
  light:     { icon: '💡', name: 'Hệ thống Đèn cửa hàng', subtitle: 'Tự bật/tắt theo ánh sáng LDR',         danger: false },
  cooler:    { icon: '🧊', name: 'Relay Máy nén Tủ mát',  subtitle: 'Bảo quản thực phẩm 2°C – 8°C (NTC)',   danger: false },
  sprinkler: { icon: '🧯', name: 'Phun nước PCCC',        subtitle: 'Kích hoạt khẩn cấp theo Khói & Lửa',   danger: true  },
  alarm:     { icon: '🚨', name: 'Còi báo động An ninh',  subtitle: 'PCCC, Đột nhập đêm & Két thu ngân',    danger: true  }
};

export default function App() {
  const [activeTab, setActiveTab] = useState('MONITOR');
  const [health, setHealth] = useState({ wsConnected: false, hiveMqBroker: false, esp32Online: false });
  const [telemetry, setTelemetry] = useState({
    rtcTime: '--:--:--',
    temperature: 0,
    humidity: 0,
    fridgeTemp: 4.5,
    powerWatts: 0,
    shelfWeightKg: 0,
    vaultOpen: false,
    smokeLevel: 0,
    flameLevel: 0,
    soundLevel: 0,
    lightLevel: 0,
    shelfStockPercent: 100,
    visitorCount: 0,
    motionDetected: false,
    isFireDanger: false,
    sensorHealth: { dhtOk: true, ultrasonicOk: true, rtcOk: true }
  });
  const [devices, setDevices] = useState({
    door:      { mode: 'AUTO', isOn: false, lastSource: 'SYSTEM' },
    fan:       { mode: 'AUTO', isOn: false, lastSource: 'SYSTEM' },
    light:     { mode: 'AUTO', isOn: false, lastSource: 'SYSTEM' },
    cooler:    { mode: 'AUTO', isOn: false, lastSource: 'SYSTEM' },
    sprinkler: { mode: 'AUTO', isOn: false, lastSource: 'SYSTEM' },
    alarm:     { mode: 'AUTO', isOn: false, lastSource: 'SYSTEM' }
  });
  const [rules, setRules] = useState({
    maxTemp: '28',
    maxHumidity: '75',
    maxFridgeTemp: '8',
    maxPowerWatts: '3500',
    minShelfWeightKg: '1.0',
    maxSmoke: '60',
    maxFlame: '70',
    maxSound: '80',
    minLight: '40',
    minShelfStock: '20',
    securityNightMode: false
  });

  const [history, setHistory] = useState([]);
  const [commandLogs, setCommandLogs] = useState([]);
  const [sensorLogs, setSensorLogs] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [loadingMap, setLoadingMap] = useState({});
  const [lastApiResponse, setLastApiResponse] = useState(null);
  const [toast, setToast] = useState(null);

  const showToast = (msg, ok = true) => {
    setToast({ msg, ok });
    setTimeout(() => setToast(null), 4000);
  };

  const loadAll = async () => {
    try {
      const [dash, sLogs] = await Promise.all([storeApi.getDashboard(), storeApi.getSensorLogs()]);
      if (dash.system) setHealth((h) => ({ ...h, ...dash.system }));
      if (dash.telemetry) setTelemetry((prev) => ({ ...prev, ...dash.telemetry }));
      if (dash.sensorHistory) setHistory(dash.sensorHistory);
      if (dash.devices) {
        const mapped = {};
        dash.devices.forEach((d) => {
          mapped[d.DeviceCode] = { mode: d.Mode, isOn: !!d.IsOn, lastSource: d.LastSource };
        });
        setDevices((prev) => ({ ...prev, ...mapped }));
      }
      if (dash.rules) {
        setRules({
          maxTemp: String(dash.rules.MaxTemp ?? 28),
          maxHumidity: String(dash.rules.MaxHumidity ?? 75),
          maxFridgeTemp: String(dash.rules.MaxFridgeTemp ?? 8),
          maxPowerWatts: String(dash.rules.MaxPowerWatts ?? 3500),
          minShelfWeightKg: String(dash.rules.MinShelfWeightKg ?? 1.0),
          maxSmoke: String(dash.rules.MaxSmoke ?? 60),
          maxFlame: String(dash.rules.MaxFlame ?? 70),
          maxSound: String(dash.rules.MaxSound ?? 80),
          minLight: String(dash.rules.MinLight ?? 40),
          minShelfStock: String(dash.rules.MinShelfStock ?? 20),
          securityNightMode: !!dash.rules.SecurityNightMode
        });
      }
      if (dash.alerts) setAlerts(dash.alerts);
      if (dash.commandLogs) setCommandLogs(dash.commandLogs);
      if (sLogs.data) setSensorLogs(sLogs.data);
    } catch {
      showToast('Không kết nối được Backend Node.js (http://localhost:5000)', false);
    }
  };

  useEffect(() => {
    loadAll();
    const socket = createSocket();

    socket.on('connect', () => setHealth((h) => ({ ...h, wsConnected: true })));
    socket.on('disconnect', () => setHealth((h) => ({ ...h, wsConnected: false })));
    socket.on('system_health', (sys) =>
      setHealth((h) => ({ ...h, hiveMqBroker: sys.brokerConnected, esp32Online: sys.espOnline }))
    );

    socket.on('telemetry', (t) => {
      setTelemetry((prev) => ({ ...prev, ...t }));
      setHealth((h) => ({ ...h, esp32Online: true }));
      setHistory((prev) => [
        ...prev.slice(-15),
        { Temperature: t.temperature, PowerWatts: t.powerWatts, RtcTime: t.rtcTime }
      ]);
      if (t.devices) {
        setDevices((prev) => {
          const next = { ...prev };
          Object.entries(t.devices).forEach(([k, v]) => {
            if (next[k]) next[k] = { ...next[k], mode: v.mode, isOn: v.isOn };
          });
          return next;
        });
      }
    });

    socket.on('command_log', (log) => {
      setCommandLogs((prev) => {
        const idx = prev.findIndex((item) => item.CommandId === log.CommandId);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = log;
          return copy;
        }
        return [log, ...prev].slice(0, 60);
      });
    });

    socket.on('alert', (a) => setAlerts((prev) => [a, ...prev].slice(0, 30)));
    return () => socket.disconnect();
  }, []);

  const handleControl = async (code, payload) => {
    setLoadingMap((m) => ({ ...m, [code]: true }));
    try {
      const res = await storeApi.controlDevice(code, payload);
      setLastApiResponse(res);
      if (res.success) {
        setDevices((prev) => ({
          ...prev,
          [code]: {
            mode: res.mode || prev[code].mode,
            isOn: res.isOn !== undefined ? res.isOn : prev[code].isOn,
            lastSource: 'WEB_MANUAL'
          }
        }));
        showToast(`[ACK ${res.latencyMs}ms] ${DEVICE_META[code]?.name || code}: ${res.mode} • ${res.isOn ? 'BẬT' : 'TẮT'}`, true);
      } else {
        showToast(`[${res.ackStatus}] ${res.note || res.message || 'ESP32 không phản hồi'}`, false);
      }
    } finally {
      setLoadingMap((m) => ({ ...m, [code]: false }));
    }
  };

  const handleBulkMode = async (mode) => {
    const res = await storeApi.setBulkMode(mode);
    setLastApiResponse(res);
    if (res.success) {
      setDevices((prev) => {
        const next = { ...prev };
        Object.keys(next).forEach((k) => { next[k] = { ...next[k], mode }; });
        return next;
      });
      showToast(`Đã chuyển toàn bộ 6 thiết bị sang ${mode} (ACK ${res.latencyMs}ms)`, true);
    } else {
      showToast(`Lỗi đổi chế độ: ${res.ackStatus}`, false);
    }
  };

  const handleSaveRules = async () => {
    const res = await storeApi.updateRules({
      maxTemp: Number(rules.maxTemp),
      maxHumidity: Number(rules.maxHumidity),
      maxFridgeTemp: Number(rules.maxFridgeTemp),
      maxPowerWatts: Number(rules.maxPowerWatts),
      minShelfWeightKg: Number(rules.minShelfWeightKg),
      maxSmoke: Number(rules.maxSmoke),
      maxFlame: Number(rules.maxFlame),
      maxSound: Number(rules.maxSound),
      minLight: Number(rules.minLight),
      minShelfStock: Number(rules.minShelfStock),
      securityNightMode: rules.securityNightMode
    });
    setLastApiResponse(res);
    showToast(
      res.success
        ? `Đã lưu SQL Server & đồng bộ ESP32 (${res.latencyMs}ms)`
        : `Đã lưu SQL Server nhưng ESP32 chưa ACK (${res.ackStatus})`,
      res.success
    );
  };

  const unresolvedCount = alerts.filter((a) => !a.IsResolved).length;
  const activeDevicesCount = Object.values(devices).filter((d) => d.isOn).length;

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scroll}>
        {/* TOP NAVBAR */}
        <View style={styles.navbar}>
          <View style={styles.brand}>
            <View style={styles.logoBox}>
              <Text style={styles.logoText}>S</Text>
            </View>
            <View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={styles.title}>SMART STORE IoT</Text>
                <View style={styles.proPill}>
                  <Text style={styles.proText}>v3.0 PRO</Text>
                </View>
              </View>
              <Text style={styles.subtitle}>12 Cảm biến Bán lẻ • 6 Thiết bị Độc lập • MQTT ↔ SQL Server</Text>
            </View>
          </View>

          <View style={styles.statusCluster}>
            <View style={styles.clockPill}>
              <Text style={styles.clockText}>🕒 {telemetry.rtcTime || '--:--:--'}</Text>
            </View>
            <StatusDot label="API" ok={health.wsConnected} />
            <StatusDot label="MQTT" ok={health.hiveMqBroker} />
            <StatusDot label="ESP32" ok={health.esp32Online} />
            <TouchableOpacity
              style={styles.syncBtn}
              onPress={async () => {
                const res = await storeApi.forceSync();
                setLastApiResponse(res);
                showToast(res.message || 'Đã đồng bộ SQL → ESP32', res.success);
              }}
            >
              <Text style={styles.syncText}>↻ Đồng bộ SQL</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* TOAST THÔNG BÁO ACK */}
        {toast && (
          <View
            style={[
              styles.toast,
              {
                backgroundColor: toast.ok ? '#064e3b' : '#7f1d1d',
                borderColor: toast.ok ? '#10b981' : '#f43f5e'
              }
            ]}
          >
            <Text style={styles.toastText}>{toast.ok ? '✓ ' : '⚠ '}{toast.msg}</Text>
          </View>
        )}

        {/* BANNER KHẨN CẤP */}
        {(telemetry.isFireDanger ||
          devices.sprinkler.isOn ||
          devices.alarm.isOn ||
          telemetry.powerWatts >= Number(rules.maxPowerWatts)) && (
          <View style={styles.emergencyBanner}>
            <View style={{ flex: 1 }}>
              <Text style={styles.emergencyTitle}>🚨 CẢNH BÁO AN TOÀN ĐANG KÍCH HOẠT</Text>
              <Text style={styles.emergencyDesc}>
                Phát hiện sự cố PCCC / Quá tải điện / Đột nhập két thu ngân. Kiểm tra an toàn trước khi tắt khẩn cấp.
              </Text>
            </View>
            <TouchableOpacity
              style={styles.resetBtn}
              onPress={async () => {
                const res = await storeApi.resetEmergency();
                setLastApiResponse(res);
                showToast(
                  res.success ? `Đã tắt báo động khẩn cấp (${res.latencyMs}ms)` : `Lỗi reset: ${res.ackStatus}`,
                  res.success
                );
              }}
            >
              <Text style={styles.resetBtnText}>TẮT KHẨN CẤP</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* NAVIGATION BAR */}
        <View style={styles.navBar}>
          {[
            { id: 'MONITOR', label: '📊 Tổng quan & Điều khiển' },
            { id: 'RULES', label: '⚙️ Ngưỡng Tự động & An ninh' },
            { id: 'LOGS', label: `🧾 Nhật ký & API (${commandLogs.length})` }
          ].map((tab) => (
            <TouchableOpacity
              key={tab.id}
              style={[styles.navTab, activeTab === tab.id && styles.navTabActive]}
              onPress={() => setActiveTab(tab.id)}
            >
              <Text style={[styles.navText, activeTab === tab.id && styles.navTextActive]}>{tab.label}</Text>
            </TouchableOpacity>
          ))}
          <View style={styles.rightStats}>
            <Text style={styles.rightStatText}>
              Đang bật: <Text style={{ color: '#10b981' }}>{activeDevicesCount}/6</Text>
            </Text>
            <Text style={styles.rightStatText}>
              Cảnh báo mới:{' '}
              <Text style={{ color: unresolvedCount > 0 ? '#fb7185' : '#38bdf8' }}>{unresolvedCount}</Text>
            </Text>
          </View>
        </View>

        {/* TAB 1: DASHBOARD CHÍNH */}
        {activeTab === 'MONITOR' && (
          <View>
            {/* 4 THẺ KPI NỔI BẬT */}
            <View style={styles.grid}>
              <KpiCard
                icon="👥"
                label="Lượt khách (PIR)"
                value={`${telemetry.visitorCount}`}
                sub={telemetry.motionDetected ? '● Đang có khách trước cửa kéo' : 'Không có chuyển động trước cửa'}
                accent="#10b981"
                statusText={telemetry.motionDetected ? 'CÓ KHÁCH' : 'TRỐNG'}
              />
              <KpiCard
                icon="🧊"
                label="Tủ mát / Kho lạnh"
                value={`${telemetry.fridgeTemp} °C`}
                sub={`Chuẩn 2–${rules.maxFridgeTemp}°C • Relay: ${devices.cooler.isOn ? 'ĐANG LÀM LẠNH' : 'NGHỈ'}`}
                accent="#0ea5e9"
                statusText={telemetry.fridgeTemp >= Number(rules.maxFridgeTemp) ? 'NHIỆT CAO' : 'ĐẠT CHUẨN'}
                statusColor={telemetry.fridgeTemp >= Number(rules.maxFridgeTemp) ? '#f59e0b' : '#38bdf8'}
              />
              <KpiCard
                icon="⚡"
                label="Công suất Điện"
                value={`${telemetry.powerWatts} W`}
                sub={`Ngưỡng an toàn: ${rules.maxPowerWatts} W • ${(telemetry.powerWatts / 1000).toFixed(2)} kW`}
                accent="#f59e0b"
                statusText={telemetry.powerWatts >= Number(rules.maxPowerWatts) ? 'QUÁ TẢI' : 'AN TOÀN'}
                statusColor={telemetry.powerWatts >= Number(rules.maxPowerWatts) ? '#f43f5e' : '#10b981'}
              />
              <KpiCard
                icon="🔐"
                label="Két thu ngân & PCCC"
                value={telemetry.vaultOpen ? 'ĐANG MỞ' : 'ĐÃ KHÓA'}
                sub={rules.securityNightMode ? 'Chế độ An ninh Ban đêm ĐANG BẬT' : 'Chế độ Vận hành Ban ngày'}
                accent={telemetry.vaultOpen || telemetry.isFireDanger ? '#f43f5e' : '#8b5cf6'}
                statusText={telemetry.isFireDanger ? 'CHÁY/KHÓI' : telemetry.vaultOpen ? 'KÉT MỞ' : 'AN TOÀN'}
                statusColor={telemetry.vaultOpen || telemetry.isFireDanger ? '#f43f5e' : '#10b981'}
              />
            </View>

            {/* BIỂU ĐỒ LỊCH SỬ */}
            <TrendChart
              history={history}
              maxTemp={rules.maxTemp}
              maxPowerWatts={rules.maxPowerWatts}
            />

            {/* 8 THẺ CẢM BIẾN CHI TIẾT (2 HÀNG × 4 THẺ) */}
            <Text style={styles.sectionTitle}>Giám sát Cảm biến Môi trường, PCCC & Kệ hàng (8 Kênh Chi tiết)</Text>
            <View style={styles.grid}>
              <SensorCard
                icon="🌡️"
                title="Nhiệt độ Cửa hàng"
                zone="DHT22 • Khu bán hàng"
                value={telemetry.temperature}
                unit="°C"
                percent={(telemetry.temperature / 45) * 100}
                warn={telemetry.temperature >= Number(rules.maxTemp)}
                fault={!telemetry.sensorHealth?.dhtOk}
                sub={`Ngưỡng bật điều hòa: ${rules.maxTemp}°C`}
              />
              <SensorCard
                icon="💧"
                title="Độ ẩm Không khí"
                zone="DHT22 • Khu bán hàng"
                value={telemetry.humidity}
                unit="%"
                percent={telemetry.humidity}
                warn={telemetry.humidity >= Number(rules.maxHumidity)}
                fault={!telemetry.sensorHealth?.dhtOk}
                sub={`Ngưỡng hút ẩm: ${rules.maxHumidity}%`}
              />
              <SensorCard
                icon="💨"
                title="Khói & Khí Gas"
                zone="MQ-2 • Cụm PCCC"
                value={telemetry.smokeLevel}
                unit="%"
                percent={telemetry.smokeLevel}
                warn={telemetry.smokeLevel >= Number(rules.maxSmoke)}
                danger
                sub={`Kích Sprinkler khi ≥ ${rules.maxSmoke}%`}
              />
              <SensorCard
                icon="🔥"
                title="Cảm biến Tia lửa"
                zone="Flame IR • Cụm PCCC"
                value={telemetry.flameLevel}
                unit="%"
                percent={telemetry.flameLevel}
                warn={telemetry.flameLevel >= Number(rules.maxFlame)}
                danger
                sub={`Kích báo cháy khi ≥ ${rules.maxFlame}%`}
              />
              <SensorCard
                icon="🔊"
                title="Độ ồn Môi trường"
                zone="Sound Sensor • Thu ngân"
                value={telemetry.soundLevel}
                unit="dB"
                percent={((telemetry.soundLevel - 30) / 85) * 100}
                warn={telemetry.soundLevel >= Number(rules.maxSound)}
                sub={`Ngưỡng cảnh báo ồn: ${rules.maxSound} dB`}
              />
              <SensorCard
                icon="☀️"
                title="Ánh sáng Tự nhiên"
                zone="LDR • Mặt tiền"
                value={telemetry.lightLevel}
                unit="%"
                percent={telemetry.lightLevel}
                warn={telemetry.lightLevel <= Number(rules.minLight)}
                sub={`Tự bật đèn khi ≤ ${rules.minLight}%`}
              />
              <SensorCard
                icon="📦"
                title="Kệ Nước giải khát"
                zone="HC-SR04 • Siêu âm"
                value={telemetry.shelfStockPercent}
                unit="%"
                percent={telemetry.shelfStockPercent}
                warn={telemetry.shelfStockPercent <= Number(rules.minShelfStock)}
                fault={!telemetry.sensorHealth?.ultrasonicOk}
                sub={`Báo châm hàng khi ≤ ${rules.minShelfStock}%`}
              />
              <SensorCard
                icon="⚖️"
                title="Kệ Cân điện tử"
                zone="HX711 • Load Cell 5kg"
                value={Number(telemetry.shelfWeightKg || 0).toFixed(2)}
                unit="kg"
                percent={(Number(telemetry.shelfWeightKg || 0) / 5) * 100}
                warn={Number(telemetry.shelfWeightKg || 0) <= Number(rules.minShelfWeightKg)}
                sub={`Ước tính ~${Math.round(Number(telemetry.shelfWeightKg || 0) / 0.35)} hộp • Min ${rules.minShelfWeightKg}kg`}
              />
            </View>

            {/* 6 THẺ ĐIỀU KHIỂN THIẾT BỊ (2 HÀNG × 3 THẺ CÂN ĐỐI) */}
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>Điều khiển Hybrid Độc lập (6 Thiết bị — Có xác nhận ACK)</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TouchableOpacity style={styles.bulkAutoBtn} onPress={() => handleBulkMode('AUTO')}>
                  <Text style={styles.bulkText}>✦ AUTO toàn bộ</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.bulkManualBtn} onPress={() => handleBulkMode('MANUAL')}>
                  <Text style={styles.bulkText}>✋ THỦ CÔNG toàn bộ</Text>
                </TouchableOpacity>
              </View>
            </View>
            <View style={styles.grid}>
              {Object.entries(DEVICE_META).map(([code, meta]) => (
                <DeviceControlCard
                  key={code}
                  code={code}
                  icon={meta.icon}
                  name={meta.name}
                  subtitle={meta.subtitle}
                  danger={meta.danger}
                  mode={devices[code]?.mode || 'AUTO'}
                  isOn={!!devices[code]?.isOn}
                  lastSource={devices[code]?.lastSource}
                  loading={!!loadingMap[code]}
                  onToggleMode={(c, newMode) => handleControl(c, { mode: newMode })}
                  onTogglePower={(c, newState) => handleControl(c, { isOn: newState })}
                />
              ))}
            </View>
          </View>
        )}

        {/* TAB 2: NGƯỠNG TỰ ĐỘNG HÓA */}
        {activeTab === 'RULES' && (
          <View style={styles.rulesCard}>
            <View style={styles.nightRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.nightTitle}>🌙 Chế độ An ninh Ban đêm (Night Security Mode)</Text>
                <Text style={styles.nightSub}>
                  Khóa cửa kéo, tắt điều hòa, tự hú còi nếu phát hiện chuyển động, tiếng động &gt; 65 dB hoặc mở két thu ngân.
                </Text>
              </View>
              <Switch
                value={rules.securityNightMode}
                onValueChange={(val) => setRules({ ...rules, securityNightMode: val })}
                trackColor={{ false: '#334155', true: '#7c3aed' }}
              />
            </View>

            <View style={styles.grid}>
              <RuleInput label="Nhiệt độ bật điều hòa (°C)" value={rules.maxTemp} onChange={(v) => setRules({ ...rules, maxTemp: v })} />
              <RuleInput label="Độ ẩm bật hút ẩm (%)" value={rules.maxHumidity} onChange={(v) => setRules({ ...rules, maxHumidity: v })} />
              <RuleInput label="Nhiệt độ bật Relay Tủ mát (°C)" value={rules.maxFridgeTemp} onChange={(v) => setRules({ ...rules, maxFridgeTemp: v })} />
              <RuleInput label="Cảnh báo quá tải điện (W)" value={rules.maxPowerWatts} onChange={(v) => setRules({ ...rules, maxPowerWatts: v })} />
              <RuleInput label="Kệ cân báo hết hàng (kg)" value={rules.minShelfWeightKg} onChange={(v) => setRules({ ...rules, minShelfWeightKg: v })} />
              <RuleInput label="Kệ siêu âm báo hết (%)" value={rules.minShelfStock} onChange={(v) => setRules({ ...rules, minShelfStock: v })} />
              <RuleInput label="Ngưỡng khói PCCC (%)" value={rules.maxSmoke} onChange={(v) => setRules({ ...rules, maxSmoke: v })} />
              <RuleInput label="Ngưỡng lửa IR (%)" value={rules.maxFlame} onChange={(v) => setRules({ ...rules, maxFlame: v })} />
              <RuleInput label="Ngưỡng ồn cảnh báo (dB)" value={rules.maxSound} onChange={(v) => setRules({ ...rules, maxSound: v })} />
              <RuleInput label="Ánh sáng tự bật đèn (%)" value={rules.minLight} onChange={(v) => setRules({ ...rules, minLight: v })} />
            </View>

            <TouchableOpacity style={styles.saveBtn} onPress={handleSaveRules}>
              <Text style={styles.saveBtnText}>💾 LƯU SQL SERVER & ĐỒNG BỘ XUỐNG ESP32 (CÓ ACK)</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* TAB 3: LOGS & API INSPECTOR */}
        {activeTab === 'LOGS' && (
          <LogPanel
            commandLogs={commandLogs}
            sensorLogs={sensorLogs}
            alerts={alerts}
            lastApiResponse={lastApiResponse}
            onFilterSource={async (src) => {
              const res = await storeApi.getCommandLogs(src);
              if (res.data) setCommandLogs(res.data);
            }}
            onResolveAlert={async (id) => {
              const res = await storeApi.resolveAlert(id);
              setLastApiResponse(res);
              if (res.success) {
                setAlerts((prev) => prev.map((a) => (a.Id === id ? { ...a, IsResolved: true } : a)));
              }
            }}
            onResolveAllAlerts={async () => {
              const res = await storeApi.resolveAllAlerts();
              setLastApiResponse(res);
              if (res.success) {
                setAlerts((prev) => prev.map((a) => ({ ...a, IsResolved: true })));
                showToast(`Đã xác nhận xong toàn bộ ${res.resolvedCount} cảnh báo`, true);
              }
            }}
            onRefresh={loadAll}
          />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function StatusDot({ label, ok }) {
  return (
    <View
      style={[
        styles.dotPill,
        { backgroundColor: ok ? '#064e3b' : '#7f1d1d', borderColor: ok ? '#10b98155' : '#ef444455' }
      ]}
    >
      <View style={[styles.dot, { backgroundColor: ok ? '#34d399' : '#f87171' }]} />
      <Text style={[styles.dotText, { color: ok ? '#a7f3d0' : '#fecaca' }]}>{label}</Text>
    </View>
  );
}

function RuleInput({ label, value, onChange }) {
  return (
    <View style={styles.ruleField}>
      <Text style={styles.ruleLabel}>{label}</Text>
      <TextInput style={styles.input} value={value} onChangeText={onChange} keyboardType="numeric" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#070b14' },
  scroll: { padding: 22, maxWidth: 1320, width: '100%', alignSelf: 'center' },
  navbar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 14,
    backgroundColor: '#0f172a',
    borderWidth: 1,
    borderColor: '#1e293b',
    borderRadius: 18,
    padding: 16,
    marginBottom: 18
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  logoBox: { width: 44, height: 44, borderRadius: 12, backgroundColor: '#10b981', alignItems: 'center', justifyContent: 'center' },
  logoText: { color: '#022c22', fontSize: 22, fontWeight: '900' },
  title: { fontSize: 20, fontWeight: '900', color: '#f8fafc', letterSpacing: 0.4 },
  proPill: { backgroundColor: '#0ea5e922', borderWidth: 1, borderColor: '#38bdf866', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 },
  proText: { color: '#38bdf8', fontSize: 10, fontWeight: '800' },
  subtitle: { fontSize: 12, color: '#64748b', marginTop: 2 },
  statusCluster: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  clockPill: { backgroundColor: '#020617', borderWidth: 1, borderColor: '#1e293b', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999 },
  clockText: { color: '#e2e8f0', fontSize: 12, fontWeight: '700', fontFamily: 'monospace' },
  dotPill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1 },
  dot: { width: 7, height: 7, borderRadius: 999 },
  dotText: { fontSize: 11, fontWeight: '800' },
  syncBtn: { backgroundColor: '#1d4ed8', paddingHorizontal: 13, paddingVertical: 7, borderRadius: 10 },
  syncText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  toast: { borderWidth: 1, borderRadius: 12, padding: 13, marginBottom: 16 },
  toastText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  emergencyBanner: { backgroundColor: '#4c0519', borderWidth: 1.5, borderColor: '#f43f5e', borderRadius: 16, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 18 },
  emergencyTitle: { color: '#fff', fontWeight: '900', fontSize: 15 },
  emergencyDesc: { color: '#fecdd3', fontSize: 12, marginTop: 4 },
  resetBtn: { backgroundColor: '#f43f5e', paddingHorizontal: 16, paddingVertical: 11, borderRadius: 10 },
  resetBtnText: { color: '#fff', fontWeight: '900', fontSize: 12 },
  navBar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBottom: 20 },
  navTab: { backgroundColor: '#0f172a', paddingHorizontal: 16, paddingVertical: 11, borderRadius: 12, borderWidth: 1, borderColor: '#1e293b' },
  navTabActive: { backgroundColor: '#10b981', borderColor: '#34d399' },
  navText: { color: '#94a3b8', fontSize: 13, fontWeight: '700' },
  navTextActive: { color: '#022c22', fontWeight: '800' },
  rightStats: { marginLeft: 'auto', flexDirection: 'row', gap: 16 },
  rightStatText: { color: '#94a3b8', fontSize: 12, fontWeight: '700' },
  sectionHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12, marginTop: 6 },
  sectionTitle: { color: '#f1f5f9', fontSize: 15, fontWeight: '800', marginBottom: 12, letterSpacing: 0.2 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, marginBottom: 22 },
  bulkAutoBtn: { backgroundColor: '#0284c7', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10 },
  bulkManualBtn: { backgroundColor: '#7c3aed', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10 },
  bulkText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  rulesCard: { backgroundColor: '#0f172a', borderWidth: 1, borderColor: '#1e293b', borderRadius: 18, padding: 20 },
  nightRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 14, paddingBottom: 18, marginBottom: 18, borderBottomWidth: 1, borderBottomColor: '#1e293b' },
  nightTitle: { color: '#f8fafc', fontSize: 15, fontWeight: '800' },
  nightSub: { color: '#94a3b8', fontSize: 12, marginTop: 4 },
  ruleField: { flexGrow: 1, flexBasis: '18%', minWidth: 200 },
  ruleLabel: { color: '#cbd5e1', fontSize: 12, fontWeight: '600', marginBottom: 6 },
  input: { backgroundColor: '#020617', borderWidth: 1, borderColor: '#334155', borderRadius: 10, color: '#f8fafc', paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, fontWeight: '600' },
  saveBtn: { backgroundColor: '#10b981', paddingVertical: 14, borderRadius: 12, alignItems: 'center', marginTop: 6 },
  saveBtnText: { color: '#022c22', fontWeight: '900', fontSize: 13 }
});