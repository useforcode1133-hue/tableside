import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, connect, money } from './api';

const LABEL = { placed: 'Sent to kitchen', accepted: 'Accepted', preparing: 'Being prepared', ready: 'Ready', served: 'Served', cancelled: 'Cancelled', rejected: 'Declined' };
const CATEGORY_ORDER = ['Starters', 'Biryanis', 'Curries', 'Breads & Rice', 'Desserts', 'Beverages'];
const CATEGORY_ICON = { All: '✦', Starters: '🥗', Biryanis: '🍛', Curries: '🥘', 'Breads & Rice': '🫓', Desserts: '🍮', Beverages: '🥤', Other: '🍽️' };

export default function Customer() {
  const { token } = useParams();
  const [s, setS] = useState(null);
  const [menu, setMenu] = useState([]);
  const [orders, setOrders] = useState([]);
  const [cart, setCart] = useState({});
  const [cat, setCat] = useState('All');
  const [open, setOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState(null);
  const [query, setQuery] = useState('');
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

  const cats = useMemo(() => {
    const available = new Set(menu.map((m) => m.category || 'Other'));
    return ['All', ...CATEGORY_ORDER.filter((c) => available.has(c)), ...[...available].filter((c) => !CATEGORY_ORDER.includes(c)).sort()];
  }, [menu]);
  const groups = useMemo(() => {
    const search = query.trim().toLowerCase();
    const matching = menu.filter((m) => !search || `${m.name} ${m.description || ''} ${m.category || ''}`.toLowerCase().includes(search));
    const names = cat === 'All' ? cats.slice(1) : [cat];
    return names.map((name) => ({
      name,
      items: matching.filter((m) => (m.category || 'Other') === name),
    })).filter((group) => group.items.length);
  }, [menu, cats, cat, query]);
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
        <div className="brandline">
          <div className="brand-mark" aria-hidden="true">T</div>
          <div className="brand-copy">
            <span className="eyebrow">TABLESIDE DINING</span>
            <h1>{s.restaurantName}</h1>
          </div>
          <div className="table-pill">Table <b>{s.table}</b></div>
          {count > 0 && <button className="header-cart" onClick={() => setOpen(true)} aria-label={`Review ${count} items in your order`}>Bag <span>{count}</span></button>}
        </div>
      </header>

      <nav className="category-nav" aria-label="Menu categories">
        {cats.map((c) => (
          <button key={c} className={c === cat ? 'on' : ''} aria-pressed={c === cat} onClick={() => setCat(c)}>
            <span aria-hidden="true">{CATEGORY_ICON[c] || CATEGORY_ICON.Other}</span>
            {c}
          </button>
        ))}
      </nav>

      <main className="menu-content">
        <div className="menu-intro">
          <div>
            <span className="eyebrow">FRESH FROM OUR KITCHEN</span>
            <h2>{cat === 'All' ? 'Explore the menu' : cat}</h2>
            <p>Made with care. Served at your table.</p>
          </div>
          <label className="search-box">
            <span aria-hidden="true">⌕</span>
            <input type="search" placeholder="Find a dish" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search menu" />
          </label>
        </div>

        {groups.length === 0 && <p className="no-results">No dishes found. Try another search.</p>}
        {groups.map((group) => (
          <section className="menu-group" key={group.name}>
            {cat === 'All' && (
              <div className="group-heading">
                <h3><span aria-hidden="true">{CATEGORY_ICON[group.name] || CATEGORY_ICON.Other}</span>{group.name}</h3>
                <span>{group.items.length} {group.items.length === 1 ? 'dish' : 'dishes'}</span>
              </div>
            )}
            <div className="dish-grid">
              {group.items.map((m) => (
                <article className="dish-card" key={m._id}>
                  <button className="dish-photo" onClick={() => setSelectedItem(m)} aria-label={`View ${m.name}`}>
                    {m.image
                      ? <img src={m.image} alt={m.name} loading="lazy" />
                      : <span className="photo-placeholder" aria-hidden="true">{CATEGORY_ICON[m.category] || CATEGORY_ICON.Other}</span>}
                    <span className="available-badge">Available</span>
                  </button>
                  <div className="dish-info">
                    <button className="dish-title" onClick={() => setSelectedItem(m)}>{m.name}</button>
                    <p>{m.description}</p>
                    <div className="dish-buy">
                      <b>{money(m.price)}</b>
                      {cart[m._id]
                        ? <div className="quantity-step">
                            <button onClick={() => set(m._id, -1)} aria-label={`Remove one ${m.name}`}>−</button>
                            <span>{cart[m._id]}</span>
                            <button onClick={() => set(m._id, 1)} aria-label={`Add one ${m.name}`}>+</button>
                          </div>
                        : <button className="add-btn" onClick={() => set(m._id, 1)}>Add <span aria-hidden="true">+</span></button>}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </section>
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
      {count > 0 && !open && <button className="cartbar" onClick={() => { setSelectedItem(null); setOpen(true); }}><span>{count} item{count > 1 ? 's' : ''}</span><b>Review order <span>{money(total)} <i aria-hidden="true">→</i></span></b></button>}

      {selectedItem && (
        <div className="detail-backdrop" onClick={() => setSelectedItem(null)}>
          <section className="detail-panel" role="dialog" aria-modal="true" aria-labelledby="detail-title" onClick={(e) => e.stopPropagation()}>
            <button className="detail-close" onClick={() => setSelectedItem(null)} aria-label="Close dish details">×</button>
            <div className="detail-photo">
              {selectedItem.image
                ? <img src={selectedItem.image} alt={selectedItem.name} />
                : <span className="photo-placeholder" aria-hidden="true">{CATEGORY_ICON[selectedItem.category] || CATEGORY_ICON.Other}</span>}
            </div>
            <div className="detail-copy">
              <span className="detail-category">{CATEGORY_ICON[selectedItem.category] || CATEGORY_ICON.Other} {selectedItem.category || 'Menu'}</span>
              <h2 id="detail-title">{selectedItem.name}</h2>
              <p>{selectedItem.description || 'Freshly prepared by our kitchen.'}</p>
              <div className="detail-buy">
                <b>{money(selectedItem.price)}</b>
                {cart[selectedItem._id]
                  ? <div className="quantity-step">
                      <button onClick={() => set(selectedItem._id, -1)} aria-label={`Remove one ${selectedItem.name}`}>−</button>
                      <span>{cart[selectedItem._id]}</span>
                      <button onClick={() => set(selectedItem._id, 1)} aria-label={`Add one ${selectedItem.name}`}>+</button>
                    </div>
                  : <button className="add-btn" onClick={() => { set(selectedItem._id, 1); setSelectedItem(null); }}>Add to order <span aria-hidden="true">+</span></button>}
              </div>
            </div>
          </section>
        </div>
      )}

      {open && (
        <div className="sheet" onClick={() => setOpen(false)}>
          <div className="panel" onClick={(e) => e.stopPropagation()}>
            <div className="cart-heading">
              <div><span className="eyebrow">TABLE {s.table}</span><h2>Your order</h2></div>
              <button className="detail-close" onClick={() => setOpen(false)} aria-label="Close order">×</button>
            </div>
            {lines.map((l) => (
              <div className="line" key={l._id}><span>{l.name}</span>
                <div className="quantity-step"><button onClick={() => set(l._id, -1)} aria-label={`Remove one ${l.name}`}>−</button><span>{l.qty}</span><button onClick={() => set(l._id, 1)} aria-label={`Add one ${l.name}`}>+</button></div>
                <b>{money(l.price * l.qty)}</b></div>
            ))}
            <div className="cart-total"><span>Total</span><b>{money(total)}</b></div>
            <textarea placeholder="Anything the kitchen should know? (allergies, spice level)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
            <p className="fine">{s.allowCancel ? 'You can cancel until the kitchen accepts your order.' : "Once you send this order it can't be cancelled."}</p>
            <button className="primary" disabled={busy} onClick={send}>{busy ? 'Sending…' : `Send order · ${money(total)}`}</button>
          </div>
        </div>
      )}
    </div>
  );
}
