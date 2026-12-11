import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

export default function SensorCard({
  icon, title, zone, value, unit, percent = 0, sub, warn, danger, fault
}) {
  const safePct = Math.max(0, Math.min(100, Number(percent) || 0));

  let accent = '#38bdf8';
  let badgeText = 'ỔN ĐỊNH';
  if (fault) {
    accent = '#f97316';
    badgeText = 'LỖI CẢM BIẾN';
  } else if (warn) {
    accent = danger ? '#f43f5e' : '#f59e0b';
    badgeText = danger ? 'NGUY HIỂM' : 'CẢNH BÁO';
  }

  return (
    <View style={[styles.card, (warn || fault) && { borderColor: `${accent}88` }]}>
      <View style={styles.header}>
        <View style={styles.titleWrap}>
          <Text style={styles.icon}>{icon}</Text>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{title}</Text>
            <Text style={styles.zone}>{zone}</Text>
          </View>
        </View>
        <View style={[styles.badge, { backgroundColor: `${accent}1F` }]}>
          <Text style={[styles.badgeText, { color: accent }]}>{badgeText}</Text>
        </View>
      </View>

      <View style={styles.valueRow}>
        <Text style={[styles.value, { color: warn || fault ? accent : '#f8fafc' }]}>{value}</Text>
        {unit ? <Text style={styles.unit}>{unit}</Text> : null}
      </View>

      <View style={styles.barTrack}>
        <View style={[styles.barFill, { width: `${safePct}%`, backgroundColor: accent }]} />
      </View>

      <Text style={styles.sub}>{sub || `Mức đo: ${Math.round(safePct)}%`}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexGrow: 1,
    flexBasis: '23%',
    minWidth: 235,
    backgroundColor: '#0f172a',
    borderWidth: 1,
    borderColor: '#1e293b',
    borderRadius: 16,
    padding: 16
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  titleWrap: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  icon: { fontSize: 20 },
  title: { color: '#e2e8f0', fontSize: 13, fontWeight: '700' },
  zone: { color: '#64748b', fontSize: 11, marginTop: 1 },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  badgeText: { fontSize: 9, fontWeight: '800', letterSpacing: 0.4 },
  valueRow: { flexDirection: 'row', alignItems: 'baseline', gap: 5, marginTop: 14, marginBottom: 10 },
  value: { fontSize: 26, fontWeight: '800' },
  unit: { color: '#94a3b8', fontSize: 13, fontWeight: '600' },
  barTrack: { height: 6, backgroundColor: '#1e293b', borderRadius: 999, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 999 },
  sub: { color: '#64748b', fontSize: 11, marginTop: 8 }
});