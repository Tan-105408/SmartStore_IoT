import { io } from 'socket.io-client';

export const API_URL = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000';

async function request(path, options = {}) {
  const res = await fetch(`${API_URL}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options
  });
  const json = await res.json();
  return { httpStatus: res.status, ...json };
}

export const storeApi = {
  getDashboard: () => request('/api/dashboard'),
  getHealth: () => request('/api/health'),
  controlDevice: (code, body) =>
    request(`/api/devices/${code}/control`, { method: 'POST', body: JSON.stringify(body) }),
  setBulkMode: (mode) =>
    request('/api/devices/bulk-mode', { method: 'POST', body: JSON.stringify({ mode }) }),
  resetEmergency: () => request('/api/emergency/reset', { method: 'POST' }),
  updateRules: (rules) =>
    request('/api/rules', { method: 'PUT', body: JSON.stringify(rules) }),
  forceSync: () => request('/api/system/sync', { method: 'POST' }),
  getCommandLogs: (source = 'ALL') => request(`/api/logs/commands?limit=60&source=${source}`),
  getSensorLogs: () => request('/api/logs/sensors?limit=40'),
  resolveAlert: (id) => request(`/api/alerts/${id}/resolve`, { method: 'PATCH' }),
  resolveAllAlerts: () => request('/api/alerts/resolve-all', { method: 'PATCH' })
};

export function createSocket() {
  return io(API_URL, { transports: ['websocket', 'polling'] });
}