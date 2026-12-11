import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

export default function KpiCard({ icon, label, value, sub, accent = '#38bdf8', statusText, statusColor }) {
  const pillColor = statusColor || accent;
  return (
    <View style={[styles.card, { borderTopColor: accent }]}>
      <View style={styles.top}>
        <View style={[styles.iconBox, { backgroundColor: `${accent}1A`, borderColor: `${accent}44` }]}>
          <Text style={styles.icon}>{icon}</Text>
        </View>
        {statusText ? (
          <View style={[styles.pill, { backgroundColor: `${pillColor}22` }]}>
            <Text style={[styles.pillText, { color: pillColor }]}>{statusText}</Text>
          </View>
        ) : null}
      </View>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
      {sub ? <Text style={styles.sub}>{sub}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexGrow: 1,
    flexBasis: '23%',
    minWidth: 235,
    backgroundColor: '#0f172a',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#1e293b',
    borderTopWidth: 3,
    padding: 18
  },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  iconBox: { width: 42, height: 42, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  icon: { fontSize: 19 },
  pill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  pillText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.4 },
  label: { color: '#94a3b8', fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6 },
  value: { color: '#f8fafc', fontSize: 28, fontWeight: '800', marginTop: 4 },
  sub: { color: '#64748b', fontSize: 12, marginTop: 6 }
});