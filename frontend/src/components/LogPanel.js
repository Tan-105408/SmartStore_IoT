import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

export default function LogPanel({
  commandLogs,
  sensorLogs,
  alerts,
  lastApiResponse,
  onFilterSource,
  onResolveAlert,
  onResolveAllAlerts,
  onRefresh
}) {
  const [subTab, setSubTab] = useState('COMMANDS');
  const [sourceFilter, setSourceFilter] = useState('ALL');
  const unresolvedCount = alerts.filter((a) => !a.IsResolved).length;

  const changeFilter = (src) => {
    setSourceFilter(src);
    onFilterSource(src);
  };

  return (
    <View style={styles.wrap}>
      {lastApiResponse && (
        <View style={styles.apiBox}>
          <Text style={styles.apiTitle}>PHẢN HỒI REST API & ACK TỪ ESP32 GẦN NHẤT</Text>
          <Text style={styles.apiCode}>{JSON.stringify(lastApiResponse, null, 2)}</Text>
        </View>
      )}

      <View style={styles.tabRow}>
        {[
          { id: 'COMMANDS', label: `Lệnh & Tự động (${commandLogs.length})` },
          { id: 'ALERTS', label: `Cảnh báo (${unresolvedCount} chưa xử lý)` },
          { id: 'SENSORS', label: `Lịch sử SQL (${sensorLogs.length})` }
        ].map((t) => (
          <TouchableOpacity
            key={t.id}
            style={[styles.tabBtn, subTab === t.id && styles.tabBtnActive]}
            onPress={() => setSubTab(t.id)}
          >
            <Text style={[styles.tabText, subTab === t.id && styles.tabTextActive]}>{t.label}</Text>
          </TouchableOpacity>
        ))}

        {subTab === 'ALERTS' && unresolvedCount > 0 && (
          <TouchableOpacity style={styles.resolveAllBtn} onPress={onResolveAllAlerts}>
            <Text style={styles.resolveAllText}>✓ Xác nhận tất cả</Text>
          </TouchableOpacity>
        )}

        <TouchableOpacity style={styles.refreshBtn} onPress={onRefresh}>
          <Text style={styles.refreshText}>↻ Tải lại SQL</Text>
        </TouchableOpacity>
      </View>

      {subTab === 'COMMANDS' && (
        <View style={styles.panel}>
          <View style={styles.filterRow}>
            {['ALL', 'WEB_MANUAL', 'ESP32_AUTO', 'HIVEMQ_EXTERNAL'].map((src) => (
              <TouchableOpacity
                key={src}
                style={[styles.chip, sourceFilter === src && styles.chipActive]}
                onPress={() => changeFilter(src)}
              >
                <Text style={styles.chipText}>{src}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {commandLogs.length === 0 ? (
            <Text style={styles.empty}>Chưa có bản ghi log nào.</Text>
          ) : (
            commandLogs.map((log, i) => {
              const ok = log.AckStatus === 'EXECUTED';
              const pending = log.AckStatus === 'PENDING';
              return (
                <View key={log.Id || log.CommandId || i} style={styles.row}>
                  <View style={{ flex: 1 }}>
                    <View style={styles.inline}>
                      <View style={styles.codeTag}>
                        <Text style={styles.codeTagText}>{log.DeviceCode}</Text>
                      </View>
                      <Text style={styles.rowMain}>
                        {log.ActionType}
                        {log.ModeApplied ? ` • ${log.ModeApplied}` : ''}
                        {log.StateApplied !== null && log.StateApplied !== undefined
                          ? ` → ${log.StateApplied ? 'BẬT' : 'TẮT'}`
                          : ''}
                      </Text>
                    </View>
                    <Text style={styles.rowSub}>
                      Nguồn: {log.Source} • {log.Reason || '-'} • ID: {log.CommandId}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <View style={[styles.ackPill, { backgroundColor: ok ? '#064e3b' : pending ? '#78350f' : '#7f1d1d' }]}>
                      <Text style={{ color: ok ? '#34d399' : pending ? '#fcd34d' : '#fca5a5', fontSize: 10, fontWeight: '800' }}>
                        {log.AckStatus}{log.LatencyMs != null ? ` (${log.LatencyMs}ms)` : ''}
                      </Text>
                    </View>
                    <Text style={styles.time}>
                      {log.CreatedAt ? new Date(log.CreatedAt).toLocaleTimeString('vi-VN') : ''}
                    </Text>
                  </View>
                </View>
              );
            })
          )}
        </View>
      )}

      {subTab === 'ALERTS' && (
        <View style={styles.panel}>
          {alerts.length === 0 ? (
            <Text style={styles.empty}>Chưa có cảnh báo nào.</Text>
          ) : (
            alerts.map((a, idx) => (
              <View key={a.Id || idx} style={styles.row}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.rowMain, { color: a.Severity === 'CRITICAL' ? '#fb7185' : '#fbbf24' }]}>
                    [{a.AlertType}] {a.Message}
                  </Text>
                  <Text style={styles.rowSub}>
                    {a.CreatedAt ? new Date(a.CreatedAt).toLocaleString('vi-VN') : ''} • {a.IsResolved ? '✓ ĐÃ XỬ LÝ' : '● CHƯA XỬ LÝ'}
                  </Text>
                </View>
                {!a.IsResolved && (
                  <TouchableOpacity style={styles.resolveBtn} onPress={() => onResolveAlert(a.Id)}>
                    <Text style={styles.resolveText}>Xác nhận xong</Text>
                  </TouchableOpacity>
                )}
              </View>
            ))
          )}
        </View>
      )}

      {subTab === 'SENSORS' && (
        <View style={styles.panel}>
          {sensorLogs.length === 0 ? (
            <Text style={styles.empty}>Chưa có lịch sử cảm biến trong SQL Server.</Text>
          ) : (
            sensorLogs.map((s, idx) => (
              <View key={s.Id || idx} style={styles.row}>
                <Text style={styles.rowMain}>
                  🌡 {s.Temperature}°C • 💧 {s.Humidity}% • 🧊 Tủ mát: {s.FridgeTemp ?? '-'}°C • ⚡ {s.PowerWatts ?? '-'}W • ⚖️ {s.ShelfWeightKg ?? '-'}kg • 📦 {s.ShelfStockPercent}% • 💨 {s.SmokeLevel}% • 👥 {s.VisitorCount}
                </Text>
                <Text style={styles.time}>
                  {s.RtcTime || (s.CreatedAt ? new Date(s.CreatedAt).toLocaleTimeString('vi-VN') : '')}
                </Text>
              </View>
            ))
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 14 },
  apiBox: { backgroundColor: '#020617', borderWidth: 1, borderColor: '#1e3a8a', borderRadius: 14, padding: 14 },
  apiTitle: { color: '#60a5fa', fontSize: 11, fontWeight: '800', marginBottom: 6, letterSpacing: 0.4 },
  apiCode: { color: '#67e8f9', fontFamily: 'monospace', fontSize: 12 },
  tabRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  tabBtn: { backgroundColor: '#0f172a', paddingHorizontal: 15, paddingVertical: 10, borderRadius: 10, borderWidth: 1, borderColor: '#1e293b' },
  tabBtnActive: { backgroundColor: '#0284c7', borderColor: '#38bdf8' },
  tabText: { color: '#94a3b8', fontSize: 12, fontWeight: '700' },
  tabTextActive: { color: '#fff' },
  resolveAllBtn: { backgroundColor: '#065f46', paddingHorizontal: 13, paddingVertical: 10, borderRadius: 10 },
  resolveAllText: { color: '#a7f3d0', fontSize: 12, fontWeight: '800' },
  refreshBtn: { marginLeft: 'auto', backgroundColor: '#1e293b', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10 },
  refreshText: { color: '#38bdf8', fontSize: 12, fontWeight: '700' },
  panel: { backgroundColor: '#0f172a', borderWidth: 1, borderColor: '#1e293b', borderRadius: 16, padding: 16, gap: 10 },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 6 },
  chip: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 8, backgroundColor: '#1e293b' },
  chipActive: { backgroundColor: '#0d9488' },
  chipText: { color: '#e2e8f0', fontSize: 11, fontWeight: '700' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, borderBottomWidth: 1, borderBottomColor: '#1e293b', paddingBottom: 10 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  codeTag: { backgroundColor: '#1e293b', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
  codeTagText: { color: '#38bdf8', fontSize: 10, fontWeight: '800', textTransform: 'uppercase' },
  rowMain: { color: '#e2e8f0', fontSize: 13, fontWeight: '600' },
  rowSub: { color: '#94a3b8', fontSize: 11, marginTop: 4 },
  ackPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  time: { color: '#64748b', fontSize: 11, marginTop: 4 },
  resolveBtn: { backgroundColor: '#10b981', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8 },
  resolveText: { color: '#022c22', fontSize: 11, fontWeight: '800' },
  empty: { color: '#64748b', fontSize: 13 }
});