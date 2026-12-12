import { useCallback, useEffect, useState } from 'react';
import { api, connect, money } from './api';
import AdminLoader from './AdminLoader.jsx';

const beep = () => { try { const c = new AudioContext(), o = c.createOscillator(); o.connect(c.destination); o.frequency.value = 880; o.start(); o.stop(c.currentTime + 0.3); } catch {} };
const ago = (d) => { const m = Math.floor((Date.now() - new Date(d)) / 60000); return m < 1 ? 'just now' : m + ' min ago'; };

export default function Admin() {
  const [auth, setAuth] = useState(() => JSON.parse(localStorage.getItem('auth') || 'null'));
  if (!auth) return <Login onLogin={(a) => { localStorage.setItem('auth', JSON.stringify(a)); setAuth(a); }} />;
  return <Shell auth={auth} out={() => { localStorage.removeItem('auth'); setAuth(null); }} />;
}

function Login({ onLogin }) {
  const [f, setF] = useState({ email: '', password: '' });
  const [err, setErr] = useState('');
  const go = async (e) => { e.preventDefault(); try { onLogin(await api('/auth/login', { method: 'POST', body: f })); } catch (x) { setErr(x.message); } };
  return (
    <form className="login" onSubmit={go}>
      <h1>Staff sign in</h1>
      <input type="email" placeholder="Email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required />
      <input type="password" placeholder="Password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required />
      {err && <p className="err">{err}</p>}
      <button className="primary">Sign in</button>
    </form>
  );
}

function LoadFailure({ error, onRetry }) {
  return <div className="admin-load-error" role="alert"><span>{error}</span><button className="ghost" type="button" onClick={onRetry}>Retry</button></div>;
}

function Shell({ auth, out }) {
  const isAdmin = auth.role === 'admin';
  const tabs = isAdmin ? ['Orders', 'Dashboard', 'Menu', 'Tables', 'Settings'] : ['Orders'];
  const [tab, setTab] = useState('Orders');
  const call = useCallback((p, o) => api(p, { ...o, token: auth.jwt }).catch((e) => { if (e.message === 'Unauthorized') out(); throw e; }), [auth.jwt]);
  return (
    <div className="admin">
      <aside>
        <h1>Tableside</h1>
        {tabs.map((t) => <button key={t} className={t === tab ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>)}
        <div className="who">{auth.name} · {auth.role}<button className="ghost" onClick={out}>Sign out</button></div>
      </aside>
      <section>
        {tab === 'Orders' && <Orders call={call} jwt={auth.jwt} />}
        {tab === 'Dashboard' && <Dashboard call={call} />}
        {tab === 'Menu' && <MenuAdmin call={call} />}
        {tab === 'Tables' && <Tables call={call} />}
        {tab === 'Settings' && <SettingsTab call={call} />}
      </section>
    </div>
  );
}

const ACTIONS = {
  placed: [['accepted', 'Accept', 'primary'], ['rejected', 'Decline', 'ghost']],
  accepted: [['preparing', 'Start cooking', 'primary'], ['cancelled', 'Cancel', 'ghost']],
  preparing: [['ready', 'Mark ready', 'primary']],
  ready: [['served', 'Mark served', 'primary']],
};
const COLS = [['New', ['placed']], ['In the kitchen', ['accepted', 'preparing']], ['Ready to serve', ['ready']]];

function Orders({ call, jwt }) {
  const [orders, setOrders] = useState([]);
  const [live, setLive] = useState(false);
  const [err, setErr] = useState('');
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);
  const load = useCallback(() => {
    setLoading(true); setLoadError('');
    return call('/admin/orders').then(setOrders).catch((e) => setLoadError(e.message)).finally(() => setLoading(false));
  }, [call]);
  useEffect(() => {
    load();
    const sock = connect(jwt);
    sock.on('connect', () => { setLive(true); load(); }); // resync after any reconnect
    sock.on('disconnect', () => setLive(false));
    sock.on('order:new', (o) => { beep(); setOrders((p) => (p.some((x) => x._id === o._id) ? p : [...p, o])); });
    sock.on('order:updated', (o) => setOrders((p) => {
      const open = ['placed', 'accepted', 'preparing', 'ready'].includes(o.status);
      const rest = p.filter((x) => x._id !== o._id);
      return open ? [...rest, o].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt)) : rest;
    }));
    return () => sock.disconnect();
  }, [call, jwt, load]);
  const move = (o, status) => call('/admin/orders/' + o._id, { method: 'PATCH', body: { status } }).catch((e) => setErr(e.message));
  return (
    <>
      <div className="bar"><h2>Live orders</h2><span className={'dot ' + (live ? 'ok' : '')}>{live ? 'Live' : 'Reconnecting…'}</span></div>
      {err && <p className="err" onClick={() => setErr('')}>{err}</p>}
      {loading && orders.length === 0 && <AdminLoader label="Loading live orders" />}
      {!loading && loadError && orders.length === 0 && <LoadFailure error={loadError} onRetry={load} />}
      {!loading && !loadError && orders.length === 0 && <div className="admin-empty">No active orders right now.</div>}
      {(orders.length > 0 || (!loading && !loadError)) && <div className="cols">
        {COLS.map(([title, sts]) => {
          const list = orders.filter((o) => sts.includes(o.status));
          return (
            <div className="col" key={title}>
              <h3>{title} <i>{list.length}</i></h3>
              {!loading && !loadError && list.length === 0 && orders.length > 0 && <p className="muted">Nothing here right now.</p>}
              {list.map((o) => (
                <div className="ocard" key={o._id}>
                  <div className="otop"><span className="tnum">Table {o.table}</span><span className="muted">{o.code} · {ago(o.createdAt)}</span></div>
                  <ul>{o.items.map((i) => <li key={i.item}><b>{i.qty}×</b> {i.name}</li>)}</ul>
                  {o.note && <p className="note">Note: {o.note}</p>}
                  <div className="drow"><b>{money(o.total)}</b><div className="acts">{ACTIONS[o.status].map(([st, label, cls]) => <button key={st} className={cls} onClick={() => move(o, st)}>{label}</button>)}</div></div>
                </div>
              ))}
            </div>
          );
        })}
      </div>}
    </>
  );
}

function Dashboard({ call }) {
  const [d, setD] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback((showLoader = false) => {
    if (showLoader) { setLoading(true); setError(''); }
    return call('/admin/stats').then(setD).catch((e) => setError(e.message)).finally(() => setLoading(false));
  }, [call]);
  useEffect(() => { load(true); const t = setInterval(() => load(), 15000); return () => clearInterval(t); }, [load]);
  if (!d && loading) return <AdminLoader label="Loading dashboard" />;
  if (!d && error) return <LoadFailure error={error} onRetry={() => load(true)} />;
  if (!d) return null;
  const max = Math.max(1, ...d.top.map((t) => t.qty));
  return (
    <>
      <h2>Today</h2>
      <div className="stats">
        <div><span>Revenue</span><b>{money(d.revenue)}</b></div>
        <div><span>Orders</span><b>{d.orders}</b></div>
        <div><span>Avg. order</span><b>{money(d.orders ? Math.round(d.revenue / d.orders) : 0)}</b></div>
      </div>
      <h3>Best sellers</h3>
      {d.top.length === 0 && <p className="muted">No orders yet today.</p>}
      {d.top.map((t) => <div className="bars" key={t._id}><span>{t._id}</span><div><i style={{ width: (t.qty / max) * 100 + '%' }} /></div><b>{t.qty}</b></div>)}
      <h3>Orders by status</h3>
      <div className="chips2">{d.byStatus.map((s) => <span className="pill" key={s._id}>{s._id}: {s.n}</span>)}</div>
    </>
  );
}

function MenuAdmin({ call }) {
  const blank = { name: '', description: '', price: '', category: '', image: '', available: true };
  const [items, setItems] = useState([]);
  const [f, setF] = useState(blank);
  const [edit, setEdit] = useState(null);
  const [err, setErr] = useState('');
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);
  const load = useCallback(() => {
    setLoading(true); setLoadError('');
    return call('/admin/menu').then(setItems).catch((e) => setLoadError(e.message)).finally(() => setLoading(false));
  }, [call]);
  useEffect(() => { load(); }, [load]);
  const save = async (e) => {
    e.preventDefault(); setErr('');
    const body = { ...f, price: Number(f.price) };
    try { await call(edit ? '/admin/menu/' + edit : '/admin/menu', { method: edit ? 'PUT' : 'POST', body }); setF(blank); setEdit(null); load(); } catch (x) { setErr(x.message); }
  };
  return (
    <>
      <h2>Menu</h2>
      <form className="mform" onSubmit={save}>
        <input placeholder="Dish name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />
        <input placeholder="Price (₹)" type="number" min="0" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} required />
        <input placeholder="Category (Starters, Mains…)" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} />
        <input placeholder="Image URL (https://…)" value={f.image} onChange={(e) => setF({ ...f, image: e.target.value })} />
        <input className="wide" placeholder="Short description" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
        <label><input type="checkbox" checked={f.available} onChange={(e) => setF({ ...f, available: e.target.checked })} /> Available</label>
        <button className="primary">{edit ? 'Save changes' : 'Add dish'}</button>
        {edit && <button type="button" className="ghost" onClick={() => { setEdit(null); setF(blank); }}>Cancel edit</button>}
        {err && <p className="err">{err}</p>}
      </form>
      <div className="mlist">
        {loading && <AdminLoader label="Loading menu items" />}
        {!loading && loadError && <LoadFailure error={loadError} onRetry={load} />}
        {!loading && !loadError && items.length === 0 && <div className="admin-empty">No menu items yet.</div>}
        {!loading && !loadError && items.map((m) => (
          <div className={'mrow' + (m.available ? '' : ' off')} key={m._id}>
            {m.image ? <img src={m.image} alt="" loading="lazy" /> : <div className="noimg" />}
            <div><b>{m.name}</b><span className="muted">{m.category} · {money(m.price)}{m.available ? '' : ' · hidden'}</span></div>
            <button className="ghost" onClick={() => { setEdit(m._id); setF({ ...blank, ...m, price: String(m.price) }); window.scrollTo(0, 0); }}>Edit</button>
            <button className="ghost" onClick={() => confirm('Delete ' + m.name + '?') && call('/admin/menu/' + m._id, { method: 'DELETE' }).then(load)}>Delete</button>
          </div>
        ))}
      </div>
    </>
  );
}

function Tables({ call }) {
  const [t, setT] = useState([]);
  const [n, setN] = useState('');
  const [err, setErr] = useState('');
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);
  const load = useCallback(() => {
    setLoading(true); setLoadError('');
    return call('/admin/tables').then(setT).catch((e) => setLoadError(e.message)).finally(() => setLoading(false));
  }, [call]);
  useEffect(() => { load(); }, [load]);
  const add = async (e) => { e.preventDefault(); setErr(''); try { await call('/admin/tables', { method: 'POST', body: { number: Number(n) } }); setN(''); load(); } catch (x) { setErr(x.message); } };
  return (
    <>
      <div className="bar"><h2>Tables & QR codes</h2><button className="ghost" onClick={() => window.print()}>Print all</button></div>
      <form className="inline" onSubmit={add}><input type="number" min="1" placeholder="Table number" value={n} onChange={(e) => setN(e.target.value)} required /><button className="primary">Add table</button></form>
      {err && <p className="err">{err}</p>}
      <div className="qrs">
        {loading && <AdminLoader label="Loading tables" />}
        {!loading && loadError && <LoadFailure error={loadError} onRetry={load} />}
        {!loading && !loadError && t.length === 0 && <div className="admin-empty">No tables yet.</div>}
        {!loading && !loadError && t.map((x) => (
          <div className="qr" key={x._id}>
            <h3>Table {x.number}</h3>
            <img src={x.qr} alt={'QR code for table ' + x.number} />
            <small>Scan to order</small>
            <div className="noprint acts">
              <a className="ghost btn" href={x.qr} download={`table-${x.number}.png`}>Download</a>
              <button className="ghost" onClick={() => confirm('Old printed QR for this table will stop working. Continue?') && call(`/admin/tables/${x._id}/rotate`, { method: 'POST' }).then(load)}>New code</button>
              <button className="ghost" onClick={() => confirm('Delete table ' + x.number + '?') && call('/admin/tables/' + x._id, { method: 'DELETE' }).then(load)}>Delete</button>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

function SettingsTab({ call }) {
  const [s, setS] = useState(null);
  const [name, setName] = useState('');
  const [staff, setStaff] = useState({ name: '', email: '', password: '' });
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const load = useCallback(() => {
    setLoading(true); setError('');
    return call('/settings').then((v) => { setS(v); setName(v.restaurantName); }).catch((e) => setError(e.message)).finally(() => setLoading(false));
  }, [call]);
  useEffect(() => { load(); }, [load]);
  if (!s && loading) return <AdminLoader label="Loading settings" />;
  if (!s && error) return <LoadFailure error={error} onRetry={load} />;
  if (!s) return null;
  const patch = (b) => call('/admin/settings', { method: 'PATCH', body: b }).then(setS);
  const addStaff = async (e) => { e.preventDefault(); try { await call('/admin/staff', { method: 'POST', body: staff }); setStaff({ name: '', email: '', password: '' }); setMsg('Staff account created.'); } catch (x) { setMsg(x.message); } };
  return (
    <>
      <h2>Settings</h2>
      <div className="setting">
        <div><b>Let customers cancel orders</b><p className="muted">When on, a customer can cancel an order until you accept it. When off, every sent order is final. Takes effect on guests' phones instantly.</p></div>
        <button className={'switch' + (s.allowCancel ? ' on' : '')} role="switch" aria-checked={s.allowCancel} onClick={() => patch({ allowCancel: !s.allowCancel })}><i /></button>
      </div>
      <form className="inline" onSubmit={(e) => { e.preventDefault(); patch({ restaurantName: name }); }}>
        <input value={name} onChange={(e) => setName(e.target.value)} /><button className="primary">Save name</button>
      </form>
      <h3>Add a staff account</h3>
      <p className="muted">Staff can see and update live orders. They can't change the menu, tables or settings.</p>
      <form className="mform" onSubmit={addStaff}>
        <input placeholder="Name" value={staff.name} onChange={(e) => setStaff({ ...staff, name: e.target.value })} required />
        <input type="email" placeholder="Email" value={staff.email} onChange={(e) => setStaff({ ...staff, email: e.target.value })} required />
        <input type="password" minLength={8} placeholder="Password (8+ characters)" value={staff.password} onChange={(e) => setStaff({ ...staff, password: e.target.value })} required />
        <button className="primary">Create staff</button>{msg && <p className="muted">{msg}</p>}
      </form>
    </>
  );
}
