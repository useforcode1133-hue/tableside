import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, connect, money } from './api';

const LABEL = { placed: 'Sent to kitchen', accepted: 'Accepted', preparing: 'Being prepared', ready: 'Ready', served: 'Served', cancelled: 'Cancelled', rejected: 'Declined' };
const CATEGORY_ORDER = ['Starters', 'Biryanis', 'Curries', 'Breads & Rice', 'Desserts', 'Beverages'];
const FOOD_FILTERS = ['All', 'Seafood', 'Veggie', 'Meat', 'Poultry'];
const DETAIL_META = {
  Starters: { portion: 'Approx. 250 g', calories: '~420 kcal' },
  Biryanis: { portion: 'Approx. 350 g', calories: '~650 kcal' },
  Curries: { portion: 'Approx. 250 g', calories: '~420 kcal' },
  'Breads & Rice': { portion: '1 portion', calories: '~280 kcal' },
  Desserts: { portion: 'Approx. 150 g', calories: '~320 kcal' },
  Beverages: { portion: '250 ml', calories: '~180 kcal' },
};

const foodTypeFor = (item) => {
  const name = item.name.toLowerCase();
  if (/\b(fish|prawn|seafood)\b/.test(name)) return 'Seafood';
  if (/\b(chicken|tangdi)\b/.test(name)) return 'Poultry';
  if (/\b(mutton|egg)\b/.test(name)) return 'Meat';
  return 'Veggie';
};

function CategoryIcon({ category }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      {category === 'Beverages' ? (
        <><path d="M8 9h16l-2 17H10L8 9Z" /><path d="M7 5h18M11 13h10" /></>
      ) : category === 'Breads & Rice' ? (
        <><path d="M5 23a11 11 0 0 1 22 0H5Z" /><path d="M9 23v3m7-3v3m7-3v3" /></>
      ) : category === 'Desserts' ? (
        <><path d="M9 12h14l-2 14h-9L9 12Z" /><path d="M7 8h18M12 5h8" /></>
      ) : category === 'Biryanis' ? (
        <><path d="M5 18h22a11 11 0 0 1-22 0Z" /><path d="M10 14c1-3 2-3 3 0m3 0c1-4 2-4 3 0m-8 9h10" /></>
      ) : (
        <><path d="M5 18h22a11 11 0 0 1-22 0Z" /><path d="M11 13c-2-2 2-3 0-5m5 5c-2-2 2-3 0-5m5 5c-2-2 2-3 0-5" /></>
      )}
    </svg>
  );
}

function RestaurantMark() {
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true">
      <circle cx="20" cy="20" r="18" />
      <path d="M9 22h22a11 11 0 0 1-22 0Zm4-4c2-3 4-3 6 0m2 0c2-3 4-3 6 0M12 28h16" />
      <circle className="logo-accent" cx="20" cy="13" r="2" />
    </svg>
  );
}

function BagIcon() {
  return <svg viewBox="0 0 28 28" aria-hidden="true"><path d="M6 10h16l-1.2 14H7.2L6 10Z" /><path d="M10 11V8a4 4 0 0 1 8 0v3" /></svg>;
}

function HeartIcon({ filled = false }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" className={filled ? 'heart-filled' : ''}><path d="M20.8 8.8c0 4.2-8.8 10-8.8 10s-8.8-5.8-8.8-10a4.5 4.5 0 0 1 8.8-1.1 4.5 4.5 0 0 1 8.8 1.1Z" /></svg>;
}

export default function Customer() {
  const { token } = useParams();
  const [s, setS] = useState(null);
  const [menu, setMenu] = useState([]);
  const [orders, setOrders] = useState([]);
  const [cart, setCart] = useState({});
  const [cat, setCat] = useState('All');
  const [foodFilter, setFoodFilter] = useState('All');
  const [open, setOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState(null);
  const [detailQty, setDetailQty] = useState(1);
  const [favorites, setFavorites] = useState({});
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
    const matching = menu.filter((m) => foodFilter === 'All' || foodTypeFor(m) === foodFilter);
    const names = cat === 'All' ? cats.slice(1) : [cat];
    return names.map((name) => ({
      name,
      items: matching.filter((m) => (m.category || 'Other') === name),
    })).filter((group) => group.items.length);
  }, [menu, cats, cat, foodFilter]);
  const lines = menu.filter((m) => cart[m._id]).map((m) => ({ ...m, qty: cart[m._id] }));
  const total = lines.reduce((t, l) => t + l.price * l.qty, 0);
  const count = lines.reduce((t, l) => t + l.qty, 0);
  const set = (id, d) => setCart((c) => { const q = Math.max(0, (c[id] || 0) + d); const n = { ...c }; q ? (n[id] = q) : delete n[id]; return n; });
  const openDetail = (item) => { setCat(item.category || 'All'); setSelectedItem(item); setDetailQty(cart[item._id] || 1); };
  const toggleFavorite = (id) => setFavorites((current) => ({ ...current, [id]: !current[id] }));
  const placeDetailItem = () => {
    setCart((current) => ({ ...current, [selectedItem._id]: (current[selectedItem._id] || 0) + detailQty }));
    setSelectedItem(null);
    setOpen(true);
  };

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
        <div className="system-status">
          <span>00:05</span>
          <div className="system-icons" aria-hidden="true">
            <svg viewBox="0 0 18 14"><path d="M2 5.2a10.2 10.2 0 0 1 14 0M5 8a6 6 0 0 1 8 0m-5.6 2.8a2.2 2.2 0 0 1 3.2 0M9 13h.01" /></svg>
            <svg viewBox="0 0 16 14"><path d="M2 12V9m4 3V6m4 6V3m4 9V1" /></svg>
            <svg viewBox="0 0 22 12"><rect x="1" y="1" width="18" height="10" rx="2" /><path d="M21 4v4" /><path className="battery-level" d="M4 4h10v4H4z" /></svg>
          </div>
        </div>
        <div className="appbar">
          <div className="region-title"><span>Asia</span><small>Table {s.table}</small></div>
          <div className="restaurant-mark" aria-label={s.restaurantName}><RestaurantMark /></div>
          <button className="bag-button" onClick={() => setOpen(true)} aria-label={`Open order, ${count} items`}>
            <BagIcon />
            {count > 0 && <span className="cart-badge">{count}</span>}
          </button>
        </div>
      </header>

      <nav className="category-nav" aria-label="Menu categories">
        {cats.map((c) => (
          <button key={c} className={c === cat ? 'on' : ''} aria-pressed={c === cat} onClick={() => setCat(c)}>
            <CategoryIcon category={c} />
            {c}
          </button>
        ))}
      </nav>

      {selectedItem ? (
        <main className="detail-view">
          <button className="back-button" onClick={() => setSelectedItem(null)}><span aria-hidden="true">←</span> Back to menu</button>
          <div className="detail-hero">
            {selectedItem.image
              ? <img src={selectedItem.image} alt={selectedItem.name} />
              : <div className="detail-placeholder"><CategoryIcon category={selectedItem.category} /></div>}
          </div>
          <div className="detail-title-row">
            <h1>{selectedItem.name}</h1>
            <button className="favorite-button" onClick={() => toggleFavorite(selectedItem._id)} aria-label={favorites[selectedItem._id] ? 'Remove from favourites' : 'Add to favourites'} aria-pressed={Boolean(favorites[selectedItem._id])}>
              <HeartIcon filled={Boolean(favorites[selectedItem._id])} />
            </button>
          </div>
          <section className="detail-panel">
            <div className="detail-meta">
              <span>{DETAIL_META[selectedItem.category]?.portion || '1 serving'}</span>
              <span>{DETAIL_META[selectedItem.category]?.calories || 'Calories vary'}</span>
              <span className="meta-favorite"><HeartIcon filled={Boolean(favorites[selectedItem._id])} />{favorites[selectedItem._id] ? '1' : '0'}</span>
            </div>
            <p className="detail-description">{selectedItem.description || 'Freshly prepared by our kitchen.'}</p>
            <div className="ingredients">
              <span>Ingredients</span>
              <p>Please ask our team for ingredient and allergen information.</p>
            </div>
            <div className="detail-order">
              <div className="quantity-step">
                <button onClick={() => setDetailQty((qty) => Math.max(1, qty - 1))} aria-label="Decrease quantity">−</button>
                <span>{detailQty}</span>
                <button onClick={() => setDetailQty((qty) => Math.min(20, qty + 1))} aria-label="Increase quantity">+</button>
              </div>
              <b>{money(selectedItem.price * detailQty)}</b>
            </div>
            <button className="order-button" onClick={placeDetailItem}>Order</button>
            <p className="estimate-note">Serving and calorie values are estimates for this demo.</p>
          </section>
        </main>
      ) : (
        <main className="menu-content">
          <h1 className="section-heading">{cat === 'All' ? 'Menu' : cat}</h1>
          <nav className="food-filters" aria-label="Filter dishes by type">
            {FOOD_FILTERS.map((filter) => (
              <button key={filter} className={foodFilter === filter ? 'on' : ''} aria-pressed={foodFilter === filter} onClick={() => setFoodFilter(filter)}>{filter}</button>
            ))}
          </nav>
          {groups.length === 0 && <p className="no-results">No dishes in this filter.</p>}
          {groups.map((group) => (
            <section className="menu-group" key={group.name}>
              {cat === 'All' && <h2 className="group-title">{group.name}</h2>}
              <div className="dish-grid">
                {group.items.map((m) => (
                  <article className="dish-card" key={m._id}>
                    <button className="dish-photo" onClick={() => openDetail(m)} aria-label={`View ${m.name}`}>
                      {m.image
                        ? <img src={m.image} alt={m.name} loading="lazy" />
                        : <span className="photo-placeholder"><CategoryIcon category={m.category} /></span>}
                      <span className="available-badge">Available</span>
                      <span className="photo-price">{money(m.price)}</span>
                    </button>
                    <div className="dish-info">
                      <button className="dish-title" onClick={() => openDetail(m)}>{m.name}</button>
                      <p>{m.description}</p>
                      <button className="dish-arrow" onClick={() => openDetail(m)} aria-label={`See ${m.name} details`}>→</button>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          ))}
        </main>
      )}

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
