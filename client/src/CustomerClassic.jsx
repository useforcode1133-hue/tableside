import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, connect, money } from './api';
import './guest-classic.css';
import './guest-skeleton.css';

const STATUS = { placed: 'Sent to kitchen', accepted: 'Accepted', preparing: 'Preparing', ready: 'Ready', served: 'Served', cancelled: 'Cancelled', rejected: 'Declined' };
const categoryOf = item => item.category?.trim() || 'Menu';
const isHighlight = item => item.featured === true || item.bestseller === true || item.promo === true;

function FoodMark({ kind = 'plate' }) {
  return <svg viewBox="0 0 72 72" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    {kind === 'cup' ? <><path d="M20 25h31l-3 29H24l-4-29Z"/><path d="M50 31h5a7 7 0 0 1 0 14h-6M29 18c-4-4 4-5 0-9m12 9c-4-4 4-5 0-9"/></> : kind === 'bread' ? <><path d="M14 42c1-11 10-18 22-18s21 7 22 18c1 8-5 13-13 13H27c-8 0-14-5-13-13Z"/><path d="M27 34c2-3 5-4 9-4m-7 12c2-3 5-4 9-4m6-7c2 2 3 5 3 8"/></> : <><ellipse cx="36" cy="39" rx="26" ry="15"/><ellipse cx="36" cy="36" rx="22" ry="11"/><path d="M23 34c5-5 10 5 15 0s9-5 13 0m-25 6c5-5 10 5 15 0s9-5 13 0"/><path d="M33 23c-4-5 5-6 1-11m10 11c-4-5 5-6 1-11"/></>}
  </svg>;
}

function DishImage({ item, className = '' }) {
  return item.image
    ? <img className={className} src={item.image} alt={item.name || ''} loading="lazy" decoding="async" width="480" height="360" />
    : <div className={`${className} classic-placeholder`} aria-label={`${item.name} image unavailable`}><FoodMark kind={/chai|tea|coffee|drink|beverage|lassi|soda/i.test(item.category || item.name || '') ? 'cup' : 'plate'} /><span>{item.name?.trim()?.[0]?.toUpperCase() || ''}</span></div>;
}

function MenuSkeleton() {
  return <div className="classic-menu-skeleton" role="status" aria-label="Loading dishes">
    <div className="classic-skeleton-featured"><i /><div><b /><b /><b /></div></div>
    <div className="classic-skeleton-grid">{Array.from({ length: 4 }, (_, index) => <div className="classic-skeleton-card" key={index}><i /><b /><b /><span /></div>)}</div>
  </div>;
}

function PageSkeleton() {
  return <div className="classic-page-skeleton" aria-hidden="true">
    <div className="classic-page-skeleton-header"><i /><b /></div>
    <div className="classic-page-skeleton-tabs"><i /><i /><i /><i /></div>
    <div className="classic-page-skeleton-promo"><div><i /><b /><b /><span /></div><i /></div>
    <MenuSkeleton />
  </div>;
}

export default function CustomerClassic() {
  const { token } = useParams();
  const [session, setSession] = useState(null);
  const [menu, setMenu] = useState([]);
  const [menuLoading, setMenuLoading] = useState(true);
  const [orders, setOrders] = useState([]);
  const [cart, setCart] = useState({});
  const [category, setCategory] = useState('All');
  const [cartOpen, setCartOpen] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [carouselIndex, setCarouselIndex] = useState(0);
  const [connected, setConnected] = useState(true);
  const requestId = useRef(crypto.randomUUID());

  const load = async () => {
    setError('');
    setMenuLoading(true);
    try {
      const s = await api('/session/table', { method: 'POST', body: { token } });
      setSession(s);
      const [items, mine] = await Promise.all([api('/menu'), api('/orders/mine', { token: s.jwt })]);
      setMenu(items);
      setOrders(mine);
    } catch (e) { setError(e.message); }
    finally { setMenuLoading(false); }
  };
  useEffect(() => {
    let alive = true, socket;
    (async () => {
      try {
        const s = await api('/session/table', { method: 'POST', body: { token } });
        if (!alive) return;
        setSession(s);
        const [items, mine] = await Promise.all([api('/menu'), api('/orders/mine', { token: s.jwt })]);
        if (!alive) return;
        setMenu(items); setOrders(mine); setMenuLoading(false);
        socket = connect(s.jwt);
        socket.on('connect', () => setConnected(true));
        socket.on('disconnect', () => setConnected(false));
        socket.on('order:updated', order => setOrders(prev => prev.some(x => x._id === order._id) ? prev.map(x => x._id === order._id ? order : x) : [order, ...prev]));
        socket.on('settings', value => setSession(prev => ({ ...prev, ...value })));
        socket.on('menu:changed', () => api('/menu').then(setMenu).catch(e => setError(e.message)));
      } catch (e) { if (alive) { setError(e.message); setMenuLoading(false); } }
    })();
    return () => { alive = false; socket?.disconnect(); };
  }, [token]);

  const categories = useMemo(() => ['All', ...new Set(menu.map(categoryOf))], [menu]);
  const filtered = category === 'All' ? menu : menu.filter(item => categoryOf(item) === category);
  const featured = category === 'All' ? menu.find(isHighlight) || menu[0] : null;
  const cards = featured ? filtered.filter(item => item._id !== featured._id) : filtered;
  const slides = menu.slice(0, 3);
  const lines = menu.filter(item => cart[item._id]).map(item => ({ ...item, qty: cart[item._id] }));
  const count = lines.reduce((sum, item) => sum + item.qty, 0);
  const total = lines.reduce((sum, item) => sum + item.price * item.qty, 0);

  useEffect(() => {
    if (carouselIndex >= slides.length) setCarouselIndex(0);
    if (slides.length < 2) return undefined;
    const timer = window.setInterval(() => setCarouselIndex(index => (index + 1) % slides.length), 4000);
    return () => window.clearInterval(timer);
  }, [slides.length, carouselIndex]);

  const changeQty = (id, delta) => setCart(current => {
    const qty = Math.max(0, Math.min(20, (current[id] || 0) + delta));
    const next = { ...current };
    if (qty) next[id] = qty; else delete next[id];
    return next;
  });
  const sendOrder = async () => {
    if (!lines.length || busy) return;
    setBusy(true); setError('');
    try {
      const order = await api('/orders', { method: 'POST', token: session.jwt, body: { items: lines.map(item => ({ id: item._id, qty: item.qty })), note, requestId: requestId.current } });
      setOrders(prev => prev.some(x => x._id === order._id) ? prev : [order, ...prev]);
      setCart({}); setNote(''); setCartOpen(false); requestId.current = crypto.randomUUID();
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };
  const cancelOrder = async order => {
    try {
      const updated = await api(`/orders/${order._id}/cancel`, { method: 'POST', token: session.jwt });
      setOrders(prev => prev.map(item => item._id === order._id ? updated : item));
    } catch (e) { setError(e.message); }
  };

  if (!session) return <main className="classic-guest"><section className="classic-state classic-initial" role={error ? 'alert' : 'status'} aria-live="polite" aria-busy={!error} aria-label={error ? undefined : 'Loading restaurant menu'}><div className="classic-loader"><FoodMark /></div>{error ? <><p>{error}</p><button className="classic-primary" onClick={load}>Retry</button></> : <PageSkeleton />}</section></main>;

  const slide = slides[carouselIndex];
  return <main className="classic-guest">
    {!connected && <div className="classic-reconnect" role="status">Reconnecting…</div>}
    <div className="classic-sticky-nav">
    <header className="classic-header">
      <div className="classic-brand"><span>Made for More</span>{session.restaurantName && <h1>{session.restaurantName}</h1>}</div>
      <span className="classic-table">Table {session.table}</span>
    </header>
    <nav className="classic-categories" aria-label="Menu categories" aria-busy={menuLoading}>
      {menuLoading ? <div className="classic-page-skeleton-tabs" aria-hidden="true"><i /><i /><i /><i /></div> : categories.map(label => <button type="button" key={label} className={category === label ? 'active' : ''} aria-pressed={category === label} onClick={() => setCategory(label)}>{label}</button>)}
    </nav>
    </div>

    {menuLoading ? <div className="classic-page-skeleton-promo" aria-hidden="true"><div><i /><b /><b /><span /></div><i /></div> : slide && <section className="classic-promo" aria-label="Menu highlights">
      <div className="classic-promo-copy"><span className="classic-gold-pill">{categoryOf(slide)}</span><h2>{slide.name}</h2>{slide.description && <p>{slide.description}</p>}<button className="classic-promo-cta" type="button" disabled={slide.available === false} onClick={() => changeQty(slide._id, 1)}>{cart[slide._id] ? `Added · ${cart[slide._id]}` : '+ Add'}</button></div>
      <DishImage item={slide} className="classic-promo-image" />
      {slides.length > 1 && <div className="classic-dots" role="tablist" aria-label="Choose menu highlight">{slides.map((item, index) => <button type="button" key={item._id} className={index === carouselIndex ? 'active' : ''} aria-label={`Show ${item.name}`} aria-selected={index === carouselIndex} onClick={() => setCarouselIndex(index)} />)}</div>}
    </section>}

    {!menuLoading && menu.length > 0 && <div className="classic-menu-marquee" aria-label="Menu highlights">
      <div className="classic-menu-marquee-track">{[...menu, ...menu].map((item, index) => <span key={`${item._id}-${index}`}>{item.name}</span>)}</div>
    </div>}

    <section className="classic-menu" aria-label={category === 'All' ? 'Menu' : category} aria-busy={menuLoading}>
      {menuLoading ? <MenuSkeleton /> : <>
      {error && <div className="classic-error" role="alert"><span>{error}</span><button type="button" onClick={load}>Retry</button></div>}
      {!menu.length && !error ? <div className="classic-empty">The menu is being prepared. Please check back soon.</div> : null}
      {featured && <article className="classic-featured">
        <DishImage item={featured} className="classic-featured-image" />
        <div className="classic-featured-content">{isHighlight(featured) && <span className="classic-gold-pill">Bestseller</span>}<h2>{featured.name}</h2>{featured.description && <p>{featured.description}</p>}<div className="classic-card-bottom"><strong>{money(featured.price)}</strong><AddButton item={featured} qty={cart[featured._id] || 0} onAdd={() => changeQty(featured._id, 1)} onRemove={() => changeQty(featured._id, -1)} /></div></div>
      </article>}
      {cards.length > 0 ? <div className="classic-grid">{cards.map(item => <article className="classic-card" key={item._id}><DishImage item={item} className="classic-card-image"/><div className="classic-card-copy"><h3>{item.name}</h3>{item.description && <p>{item.description}</p>}<div className="classic-card-bottom"><strong>{money(item.price)}</strong><AddButton item={item} qty={cart[item._id] || 0} onAdd={() => changeQty(item._id, 1)} onRemove={() => changeQty(item._id, -1)} /></div></div></article>)}</div> : menu.length > 0 && !featured && <div className="classic-empty">No dishes in this category yet.</div>}
      </>}
    </section>

    {orders.length > 0 && <section className="classic-orders"><h2>Your orders</h2>{orders.map(order => <article className="classic-order" key={order._id}><div><strong>{order.code}</strong><span className={`classic-status ${order.status}`}>{STATUS[order.status] || order.status}</span></div><p>{order.items.map(item => `${item.qty} × ${item.name}`).join(' · ')}</p><div className="classic-order-total"><b>{money(order.total)}</b>{session.allowCancel && order.status === 'placed' && <button type="button" onClick={() => cancelOrder(order)}>Cancel order</button>}</div></article>)}</section>}

    {count > 0 && <aside className="classic-dock"><div className="classic-dock-total"><span>{count} {count === 1 ? 'item' : 'items'}</span><strong>{money(total)}</strong></div><button type="button" onClick={() => setCartOpen(true)}>View Order</button></aside>}
    {cartOpen && <div className="classic-overlay" onClick={() => setCartOpen(false)}><section className="classic-sheet" role="dialog" aria-modal="true" aria-labelledby="classic-order-title" onClick={event => event.stopPropagation()}><div className="classic-sheet-head"><h2 id="classic-order-title">Your order · Table {session.table}</h2><button type="button" aria-label="Close order" onClick={() => setCartOpen(false)}>×</button></div>{lines.map(item => <div className="classic-line" key={item._id}><span>{item.name}</span><div className="classic-qty"><button type="button" aria-label={`Remove one ${item.name}`} onClick={() => changeQty(item._id, -1)}>−</button><b>{item.qty}</b><button type="button" aria-label={`Add one ${item.name}`} onClick={() => changeQty(item._id, 1)}>+</button></div><strong>{money(item.price * item.qty)}</strong></div>)}<label htmlFor="classic-note">Note for the kitchen</label><textarea id="classic-note" maxLength={300} placeholder="Allergies or other requests" value={note} onChange={event => setNote(event.target.value)} /><p className="classic-cancel-copy">{session.allowCancel ? 'You can cancel before the kitchen accepts your order.' : 'Once sent, this order can’t be cancelled. Please ask a staff member.'}</p><div className="classic-sheet-total"><span>Total</span><strong>{money(total)}</strong></div><button type="button" className="classic-send" disabled={busy || !lines.length} onClick={sendOrder}>{busy ? 'Sending…' : 'Send order'}</button></section></div>}
    <div className="classic-sr-only" aria-live="polite">{orders[0] ? `Latest order ${orders[0].code}: ${STATUS[orders[0].status] || orders[0].status}` : ''}</div>
  </main>;
}

function AddButton({ item, qty, onAdd, onRemove }) {
  if (item.available === false) return <button className="classic-add" type="button" disabled>Sold out</button>;
  if (!qty) return <button className="classic-add" type="button" onClick={onAdd}>+ Add</button>;
  return <span className="classic-qty"><button type="button" aria-label={`Remove one ${item.name}`} onClick={onRemove}>−</button><b>{qty}</b><button type="button" aria-label={`Add one ${item.name}`} onClick={onAdd}>+</button></span>;
}
