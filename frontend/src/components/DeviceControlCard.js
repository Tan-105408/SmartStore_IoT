import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

export default function DeviceControlCard({
  code, icon, name, subtitle, mode, isOn, lastSource, loading, danger, onToggleMode, onTogglePower
}) {
  const isAuto = mode === 'AUTO';
  const activeColor = danger ? '#f43f5e' : '#10b981';

  return (
    <View style={[styles.card, isOn && { borderColor: `${activeColor}88`, backgroundColor: '#111c33' }]}>
      <View style={styles.topRow}>
        <View style={styles.identity}>
          <View style={[styles.iconCircle, { backgroundColor: isOn ? `${activeColor}22` : '#1e293b' }]}>
            <Text style={styles.icon}>{icon}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.name}>{name}</Text>
            <Text style={styles.sub}>{subtitle}</Text>
          </View>
        </View>
        <View style={[styles.stateDot, { backgroundColor: isOn ? activeColor : '#475569' }]} />
      </View>

      <View style={styles.segment}>
        <TouchableOpacity
          style={[styles.segBtn, isAuto && styles.segActiveAuto]}
          disabled={loading || isAuto}
          onPress={() => onToggleMode(code, 'AUTO')}
        >
          <Text style={[styles.segText, isAuto && styles.segTextActive]}>TỰ ĐỘNG</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.segBtn, !isAuto && styles.segActiveManual]}
          disabled={loading || !isAuto}
          onPress={() => onToggleMode(code, 'MANUAL')}
        >
          <Text style={[styles.segText, !isAuto && styles.segTextActive]}>THỦ CÔNG</Text>
        </TouchableOpacity>
      </View>

      <TouchableOpacity
        style={[
          styles.powerBtn,
          { backgroundColor: isOn ? activeColor : '#1e293b', borderColor: isOn ? activeColor : '#334155' }
        ]}
        disabled={loading}
        onPress={() => onTogglePower(code, !isOn)}
      >
        {loading ? (
          <ActivityIndicator size="small" color="#fff" />
        ) : (
          <Text style={styles.powerText}>
            {isOn ? '● ĐANG BẬT — BẤM ĐỂ TẮT' : '○ ĐANG TẮT — BẤM ĐỂ BẬT'}
          </Text>
        )}
      </TouchableOpacity>

      <View style={styles.footer}>
        <Text style={styles.meta}>Mã: {code.toUpperCase()}</Text>
        <Text style={styles.meta}>Nguồn: <Text style={{ color: '#cbd5e1' }}>{lastSource || 'SYSTEM'}</Text></Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexGrow: 1,
    flexBasis: '31%',
    minWidth: 290,
    backgroundColor: '#0f172a',
    borderWidth: 1,
    borderColor: '#1e293b',
    borderRadius: 16,
    padding: 16,
    gap: 12
  },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 },
  iconCircle: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  icon: { fontSize: 19 },
  name: { color: '#f8fafc', fontSize: 14, fontWeight: '700' },
  sub: { color: '#64748b', fontSize: 11, marginTop: 2 },
  stateDot: { width: 10, height: 10, borderRadius: 999 },
  segment: { flexDirection: 'row', backgroundColor: '#020617', padding: 3, borderRadius: 10, borderWidth: 1, borderColor: '#1e293b' },
  segBtn: { flex: 1, paddingVertical: 7, borderRadius: 8, alignItems: 'center' },
  segActiveAuto: { backgroundColor: '#0284c7' },
  segActiveManual: { backgroundColor: '#7c3aed' },
  segText: { color: '#64748b', fontSize: 11, fontWeight: '800' },
  segTextActive: { color: '#ffffff' },
  powerBtn: { paddingVertical: 11, borderRadius: 10, alignItems: 'center', borderWidth: 1 },
  powerText: { color: '#ffffff', fontSize: 12, fontWeight: '800', letterSpacing: 0.3 },
  footer: { flexDirection: 'row', justifyContent: 'space-between' },
  meta: { color: '#64748b', fontSize: 11 }
});