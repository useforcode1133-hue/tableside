import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, connect, money } from './api';

const LABEL = { placed: 'Sent to kitchen', accepted: 'Accepted', preparing: 'Being prepared', ready: 'Ready', served: 'Served', cancelled: 'Cancelled', rejected: 'Declined' };

export default function Customer() {
  const { token } = useParams();
  const [s, setS] = useState(null);
  const [menu, setMenu] = useState([]);
  const [orders, setOrders] = useState([]);
  const [cart, setCart] = useState({});
  const [cat, setCat] = useState('All');
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const rid = useRef(crypto.randomUUID());

  useEffect(() => {
    let sock;
    (async () => {
      try {
        const ses = await api('/session/table', { method: 'POST', body: { token } });
        setS(ses);
        const [m, o] = await Promise.all([api('/menu'), api('/orders/mine', { token: ses.jwt })]);
        setMenu(m); setOrders(o);
        sock = connect(ses.jwt);
        sock.on('order:updated', (o) => setOrders((p) => (p.some((x) => x._id === o._id) ? p.map((x) => (x._id === o._id ? o : x)) : [o, ...p])));
        sock.on('settings', (v) => setS((p) => ({ ...p, ...v })));
        sock.on('menu:changed', () => api('/menu').then(setMenu));
      } catch (e) { setErr(e.message); setS(false); }
    })();
    return () => sock && sock.disconnect();
  }, [token]);

  const cats = useMemo(() => ['All', ...new Set(menu.map((m) => m.category).filter(Boolean))], [menu]);
  const lines = menu.filter((m) => cart[m._id]).map((m) => ({ ...m, qty: cart[m._id] }));
  const total = lines.reduce((t, l) => t + l.price * l.qty, 0);
  const count = lines.reduce((t, l) => t + l.qty, 0);
  const set = (id, d) => setCart((c) => { const q = Math.max(0, (c[id] || 0) + d); const n = { ...c }; q ? (n[id] = q) : delete n[id]; return n; });

  const send = async () => {
    setBusy(true); setErr('');
    try {
      const o = await api('/orders', { method: 'POST', token: s.jwt, body: { items: lines.map((l) => ({ id: l._id, qty: l.qty })), note, requestId: rid.current } });
      setOrders((p) => (p.some((x) => x._id === o._id) ? p : [o, ...p]));
      setCart({}); setNote(''); setOpen(false); rid.current = crypto.randomUUID();
    } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  const cancel = (o) => api(`/orders/${o._id}/cancel`, { method: 'POST', token: s.jwt }).catch((e) => setErr(e.message));

  if (s === false) return <div className="empty">{err}</div>;
  if (!s) return <div className="empty">Loading the menu…</div>;

  return (
    <div className="cust">
      <header className="chead">
        <h1>{s.restaurantName}</h1>
        <span className="tbl">Table {s.table}</span>
      </header>

      <nav className="chips">{cats.map((c) => <button key={c} className={c === cat ? 'on' : ''} onClick={() => setCat(c)}>{c}</button>)}</nav>

      <main className="grid">
        {menu.filter((m) => cat === 'All' || m.category === cat).map((m) => (
          <article className="dish" key={m._id}>
            {m.image && <img src={m.image} alt={m.name} loading="lazy" />}
            <div className="dbody">
              <h3>{m.name}</h3>
              <p>{m.description}</p>
              <div className="drow">
                <b>{money(m.price)}</b>
                {cart[m._id]
                  ? <div className="step"><button onClick={() => set(m._id, -1)} aria-label="Remove one">−</button><span>{cart[m._id]}</span><button onClick={() => set(m._id, 1)} aria-label="Add one">+</button></div>
                  : <button className="add" onClick={() => set(m._id, 1)}>Add</button>}
              </div>
            </div>
          </article>
        ))}
      </main>

      {orders.length > 0 && (
        <section className="mine">
          <h2>Your orders</h2>
          {orders.map((o) => (
            <div className={'ord ' + o.status} key={o._id}>
              <div><b>{o.code}</b> <span className="pill">{LABEL[o.status]}</span></div>
              <ul>{o.items.map((i) => <li key={i.item}>{i.qty} × {i.name}</li>)}</ul>
              <div className="drow"><b>{money(o.total)}</b>
                {s.allowCancel && o.status === 'placed' && <button className="ghost" onClick={() => cancel(o)}>Cancel order</button>}
              </div>
            </div>
          ))}
        </section>
      )}

      {err && <div className="toast" onClick={() => setErr('')}>{err}</div>}
      {count > 0 && !open && <button className="cartbar" onClick={() => setOpen(true)}><span>{count} item{count > 1 ? 's' : ''}</span><b>Review order · {money(total)}</b></button>}

      {open && (
        <div className="sheet" onClick={() => setOpen(false)}>
          <div className="panel" onClick={(e) => e.stopPropagation()}>
            <h2>Table {s.table}: your order</h2>
            {lines.map((l) => (
              <div className="line" key={l._id}><span>{l.name}</span>
                <div className="step"><button onClick={() => set(l._id, -1)}>−</button><span>{l.qty}</span><button onClick={() => set(l._id, 1)}>+</button></div>
                <b>{money(l.price * l.qty)}</b></div>
            ))}
            <textarea placeholder="Anything the kitchen should know? (allergies, spice level)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
            <p className="fine">{s.allowCancel ? 'You can cancel until the kitchen accepts your order.' : "Once you send this order it can't be cancelled."}</p>
            <button className="primary" disabled={busy} onClick={send}>{busy ? 'Sending…' : `Send order · ${money(total)}`}</button>
          </div>
        </div>
      )}
    </div>
  );
}
