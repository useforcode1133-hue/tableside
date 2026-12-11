import { io } from 'socket.io-client';
const BASE = import.meta.env.VITE_API_URL || '';
export const api = async (path, { method = 'GET', body, token } = {}) => {
  const r = await fetch(BASE + '/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
    body: body && JSON.stringify(body),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Request failed');
  return d;
};
export const connect = (token) => io(BASE || undefined, { auth: { token }, reconnection: true });
export const money = (n) => '₹' + Number(n).toLocaleString('en-IN');
