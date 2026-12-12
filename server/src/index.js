require('dotenv').config();
// Optional DNS override for Node environments where c-ares cannot use the
// system resolver for MongoDB Atlas SRV records.
const mongoDnsServers = (process.env.MONGODB_DNS_SERVERS || '').split(',').map(value => value.trim()).filter(Boolean);
if (mongoDnsServers.length) require('node:dns').setServers(mongoDnsServers);
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const QR = require('qrcode');
const { z } = require('zod');
const { Server } = require('socket.io');
const { User, Table, MenuItem, Settings, Order } = require('./models');
const { sign, verify, auth } = require('./auth');

const origins = (process.env.CLIENT_URL || 'http://localhost:5173').split(',');
const app = express();
app.set('trust proxy', 1);
app.use(helmet(), compression(), cors({ origin: origins }), express.json({ limit: '50kb' }));
app.use('/api', rateLimit({ windowMs: 60_000, limit: 300 }));

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: origins } });
if (process.env.REDIS_URL) { // horizontal scaling: all instances share socket rooms
  const Redis = require('ioredis');
  const { createAdapter } = require('@socket.io/redis-adapter');
  const pub = new Redis(process.env.REDIS_URL);
  io.adapter(createAdapter(pub, pub.duplicate()));
}
io.use((s, next) => { try { s.user = verify(s.handshake.auth.token); next(); } catch { next(new Error('unauthorized')); } });
io.on('connection', (s) => s.join(s.user.role === 'customer' ? 'table:' + s.user.table : 'staff'));

const broadcast = (o) => { io.to('staff').emit('order:updated', o); io.to('table:' + o.table).emit('order:updated', o); };
const getSettings = () => Settings.findOneAndUpdate({ key: 'main' }, {}, { upsert: true, new: true, setDefaultsOnInsert: true }).lean();
const objectId = z.string().regex(/^[0-9a-f]{24}$/);

app.get('/api/health', (_, res) => res.json({ ok: true }));

// ---------- Staff / admin login ----------
app.post('/api/auth/login', rateLimit({ windowMs: 60_000, limit: 10 }), async (req, res) => {
  const { email, password } = z.object({ email: z.string().email(), password: z.string().min(1) }).parse(req.body);
  const u = await User.findOne({ email: email.toLowerCase() });
  if (!u || !(await bcrypt.compare(password, u.password))) return res.status(401).json({ error: 'Wrong email or password' });
  res.json({ jwt: sign({ role: u.role, id: u.id, name: u.name }, '12h'), role: u.role, name: u.name });
});

// ---------- Customer: scan QR -> table session ----------
app.post('/api/session/table', async (req, res) => {
  const { token } = z.object({ token: z.string().min(8).max(64) }).parse(req.body);
  const t = await Table.findOne({ token }).lean();
  if (!t) return res.status(404).json({ error: "This QR code isn't valid. Please ask a staff member." });
  const st = await getSettings();
  res.json({ jwt: sign({ role: 'customer', table: t.number }), table: t.number, allowCancel: st.allowCancel, restaurantName: st.restaurantName });
});

app.get('/api/menu', async (_, res) => {
  res.set('Cache-Control', 'public, max-age=15');
  res.json(await MenuItem.find({ available: true }).sort({ category: 1, name: 1 }).lean());
});
app.get('/api/settings', auth(), async (_, res) => res.json(await getSettings()));

// ---------- Customer orders ----------
const orderBody = z.object({
  items: z.array(z.object({ id: objectId, qty: z.number().int().min(1).max(20) })).min(1).max(40),
  note: z.string().max(300).optional(),
  requestId: z.string().max(64),
});
app.post('/api/orders', auth('customer'), rateLimit({ windowMs: 60_000, limit: 30 }), async (req, res) => {
  const b = orderBody.parse(req.body);
  const dup = await Order.findOne({ table: req.user.table, clientRequestId: b.requestId });
  if (dup) return res.json(dup);
  const menu = await MenuItem.find({ _id: { $in: b.items.map((i) => i.id) }, available: true }).lean();
  const byId = new Map(menu.map((m) => [String(m._id), m]));
  if (b.items.some((i) => !byId.has(i.id))) return res.status(400).json({ error: 'An item in your cart is no longer available' });
  // prices always come from the DB, never from the client
  const items = b.items.map((i) => { const m = byId.get(i.id); return { item: m._id, name: m.name, price: m.price, qty: i.qty }; });
  const order = await Order.create({
    code: '#' + crypto.randomBytes(3).toString('hex').toUpperCase(),
    table: req.user.table, items, note: b.note, clientRequestId: b.requestId,
    total: items.reduce((s, i) => s + i.price * i.qty, 0),
  });
  io.to('staff').emit('order:new', order);
  io.to('table:' + order.table).emit('order:updated', order);
  res.status(201).json(order);
});

app.get('/api/orders/mine', auth('customer'), async (req, res) => {
  const since = new Date(Date.now() - 12 * 3600e3);
  res.json(await Order.find({ table: req.user.table, createdAt: { $gte: since } }).sort({ createdAt: -1 }).lean());
});

app.post('/api/orders/:id/cancel', auth('customer'), async (req, res) => {
  const st = await getSettings();
  if (!st.allowCancel) return res.status(403).json({ error: 'Cancelling is turned off. Please ask a staff member.' });
  // atomic: only works while the order is still untouched by the kitchen
  const o = await Order.findOneAndUpdate({ _id: objectId.parse(req.params.id), table: req.user.table, status: 'placed' },
    { status: 'cancelled', cancelledBy: 'customer' }, { new: true });
  if (!o) return res.status(409).json({ error: 'The kitchen already accepted this order' });
  broadcast(o);
  res.json(o);
});

// ---------- Staff + admin: order handling ----------
const NEXT = { placed: ['accepted', 'rejected', 'cancelled'], accepted: ['preparing', 'cancelled'], preparing: ['ready'], ready: ['served'] };
const prev = (s) => Object.keys(NEXT).filter((k) => NEXT[k].includes(s));
app.get('/api/admin/orders', auth('admin', 'staff'), async (_, res) =>
  res.json(await Order.find({ status: { $in: ['placed', 'accepted', 'preparing', 'ready'] } }).sort({ createdAt: 1 }).limit(300).lean()));
app.patch('/api/admin/orders/:id', auth('admin', 'staff'), async (req, res) => {
  const { status } = z.object({ status: z.enum(['accepted', 'preparing', 'ready', 'served', 'rejected', 'cancelled']) }).parse(req.body);
  const o = await Order.findOneAndUpdate({ _id: objectId.parse(req.params.id), status: { $in: prev(status) } },
    { status, ...(status === 'cancelled' && { cancelledBy: 'staff' }) }, { new: true });
  if (!o) return res.status(409).json({ error: 'This order has already moved on' });
  broadcast(o);
  res.json(o);
});

// ---------- Admin only ----------
app.get('/api/admin/stats', auth('admin'), async (_, res) => {
  const since = new Date(); since.setHours(0, 0, 0, 0);
  const live = { createdAt: { $gte: since }, status: { $nin: ['cancelled', 'rejected'] } };
  const [tot, top, byStatus] = await Promise.all([
    Order.aggregate([{ $match: live }, { $group: { _id: null, revenue: { $sum: '$total' }, orders: { $sum: 1 } } }]),
    Order.aggregate([{ $match: live }, { $unwind: '$items' }, { $group: { _id: '$items.name', qty: { $sum: '$items.qty' } } }, { $sort: { qty: -1 } }, { $limit: 5 }]),
    Order.aggregate([{ $match: { createdAt: { $gte: since } } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
  ]);
  res.json({ revenue: tot[0]?.revenue || 0, orders: tot[0]?.orders || 0, top, byStatus });
});

const menuBody = z.object({
  name: z.string().min(1).max(80), description: z.string().max(300).optional(), price: z.number().min(0),
  category: z.string().max(40).optional(), image: z.string().url().optional().or(z.literal('')), available: z.boolean().optional(),
});
app.get('/api/admin/menu', auth('admin'), async (_, res) => res.json(await MenuItem.find().sort({ category: 1, name: 1 }).lean()));
app.post('/api/admin/menu', auth('admin'), async (req, res) => { const m = await MenuItem.create(menuBody.parse(req.body)); io.emit('menu:changed'); res.status(201).json(m); });
app.put('/api/admin/menu/:id', auth('admin'), async (req, res) => { const m = await MenuItem.findByIdAndUpdate(objectId.parse(req.params.id), menuBody.partial().parse(req.body), { new: true }); io.emit('menu:changed'); res.json(m); });
app.delete('/api/admin/menu/:id', auth('admin'), async (req, res) => { await MenuItem.findByIdAndDelete(objectId.parse(req.params.id)); io.emit('menu:changed'); res.json({ ok: true }); });

const tableOut = async (t) => ({ _id: t._id, number: t.number, url: `${origins[0]}/t/${t.token}`, qr: await QR.toDataURL(`${origins[0]}/t/${t.token}`, { width: 520, margin: 2, errorCorrectionLevel: 'M' }) });
app.get('/api/admin/tables', auth('admin'), async (_, res) => res.json(await Promise.all((await Table.find().sort({ number: 1 }).lean()).map(tableOut))));
app.post('/api/admin/tables', auth('admin'), async (req, res) => {
  const { number } = z.object({ number: z.number().int().min(1).max(999) }).parse(req.body);
  if (await Table.exists({ number })) return res.status(409).json({ error: `Table ${number} already exists` });
  res.status(201).json(await tableOut(await Table.create({ number, token: crypto.randomBytes(12).toString('hex') })));
});
app.post('/api/admin/tables/:id/rotate', auth('admin'), async (req, res) => { // invalidate a leaked/old QR
  res.json(await tableOut(await Table.findByIdAndUpdate(objectId.parse(req.params.id), { token: crypto.randomBytes(12).toString('hex') }, { new: true })));
});
app.delete('/api/admin/tables/:id', auth('admin'), async (req, res) => { await Table.findByIdAndDelete(objectId.parse(req.params.id)); res.json({ ok: true }); });

app.patch('/api/admin/settings', auth('admin'), async (req, res) => {
  const b = z.object({ allowCancel: z.boolean().optional(), restaurantName: z.string().min(1).max(60).optional() }).parse(req.body);
  const st = await Settings.findOneAndUpdate({ key: 'main' }, b, { upsert: true, new: true }).lean();
  io.emit('settings', { allowCancel: st.allowCancel, restaurantName: st.restaurantName }); // live toggle on every phone
  res.json(st);
});
app.post('/api/admin/staff', auth('admin'), async (req, res) => {
  const b = z.object({ name: z.string().min(1), email: z.string().email(), password: z.string().min(8) }).parse(req.body);
  await User.create({ ...b, password: await bcrypt.hash(b.password, 12), role: 'staff' });
  res.status(201).json({ ok: true });
});

app.use((err, _req, res, _next) => {
  if (err instanceof z.ZodError) return res.status(400).json({ error: 'Invalid request' });
  if (err.code === 11000) return res.status(409).json({ error: 'Already exists' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong' });
});

(async () => {
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is required');
  await mongoose.connect(process.env.MONGO_URI, { maxPoolSize: 50 });
  const crypto = require('crypto');
  const bcrypt = require('bcryptjs');
  await User.updateOne({ email: process.env.ADMIN_EMAIL.toLowerCase() },
    { $setOnInsert: { name: 'Owner', password: await bcrypt.hash(process.env.ADMIN_PASSWORD, 12), role: 'admin' } }, { upsert: true });
  await Settings.updateOne({ key: 'main' }, { $setOnInsert: { allowCancel: false } }, { upsert: true });
  for (let n = 1; n <= 10; n++) await Table.updateOne({ number: n }, { $setOnInsert: { token: crypto.randomBytes(12).toString('hex') } }, { upsert: true });
  server.listen(process.env.PORT || 4000, () => console.log('API on :' + (process.env.PORT || 4000)));
  const stop = () => server.close(() => mongoose.disconnect().then(() => process.exit(0)));
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
})();
