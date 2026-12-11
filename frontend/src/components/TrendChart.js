import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

export default function TrendChart({ history, maxTemp = 28, maxPowerWatts = 3500 }) {
  const data = (history || []).slice(-16);

  return (
    <View style={styles.row}>
      <ChartBox
        title="Biểu đồ Nhiệt độ Khu bán hàng (°C)"
        subtitle="16 mẫu gần nhất từ SQL Server / Realtime"
        data={data.map((d) => ({ v: Number(d.Temperature ?? d.temperature ?? 0) }))}
        maxVal={40}
        unit="°C"
        color="#38bdf8"
        warnAt={Number(maxTemp)}
      />
      <ChartBox
        title="Biểu đồ Công suất Điện tiêu thụ (W)"
        subtitle="Giám sát tải tiêu thụ toàn hệ thống"
        data={data.map((d) => ({ v: Number(d.PowerWatts ?? d.powerWatts ?? 0) }))}
        maxVal={4200}
        unit="W"
        color="#f59e0b"
        warnAt={Number(maxPowerWatts)}
      />
    </View>
  );
}

function ChartBox({ title, subtitle, data, maxVal, unit, color, warnAt }) {
  const latest = data.length ? data[data.length - 1].v : 0;
  return (
    <View style={styles.box}>
      <View style={styles.head}>
        <View>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.sub}>{subtitle}</Text>
        </View>
        <Text style={[styles.latest, { color: latest >= warnAt ? '#f43f5e' : color }]}>
          {latest} {unit}
        </Text>
      </View>

      <View style={styles.barsArea}>
        {data.length === 0 ? (
          <Text style={styles.sub}>Đang chờ dữ liệu biểu đồ...</Text>
        ) : (
          data.map((item, idx) => {
            const pct = Math.max(8, Math.min(100, (item.v / maxVal) * 100));
            const barColor = item.v >= warnAt ? '#f43f5e' : color;
            return (
              <View key={idx} style={styles.barCol}>
                <View style={styles.barWrap}>
                  <View style={[styles.bar, { height: `${pct}%`, backgroundColor: barColor }]} />
                </View>
                <Text style={styles.barLabel}>{Math.round(item.v)}</Text>
              </View>
            );
          })
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, marginBottom: 22 },
  box: {
    flexGrow: 1,
    flexBasis: '48%',
    minWidth: 320,
    backgroundColor: '#0f172a',
    borderWidth: 1,
    borderColor: '#1e293b',
    borderRadius: 16,
    padding: 18
  },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  title: { color: '#f8fafc', fontSize: 14, fontWeight: '700' },
  sub: { color: '#64748b', fontSize: 11, marginTop: 2 },
  latest: { fontSize: 18, fontWeight: '800' },
  barsArea: { height: 115, flexDirection: 'row', alignItems: 'flex-end', gap: 6, paddingTop: 8 },
  barCol: { flex: 1, height: '100%', alignItems: 'center', justifyContent: 'flex-end', gap: 4 },
  barWrap: { width: '100%', flex: 1, justifyContent: 'flex-end', backgroundColor: '#1e293b66', borderRadius: 6, overflow: 'hidden' },
  bar: { width: '100%', borderRadius: 6 },
  barLabel: { color: '#64748b', fontSize: 9, fontWeight: '600' }
});