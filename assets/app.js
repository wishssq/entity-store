// Каталог Entity Store: берёт товары из data/products.json
// (файл автоматически обновляется из Telegram-канала, см. scraper/scrape.mjs).

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const STATUS = {
  available: { label: 'В наличии', rank: 0 },
  preorder: { label: 'Предзаказ', rank: 1 },
  reserved: { label: 'Бронь', rank: 2 },
  sold: { label: 'Продано', rank: 3 },
};
const NEW_DAYS = 7;

const state = { config: {}, products: [], query: '', status: 'all', category: 'all', sort: 'new' };

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtPrice = (n) => Number(n).toLocaleString('ru-RU');
const norm = (s) => String(s ?? '').toLowerCase().replace(/ё/g, 'е');
const cleanChannel = (c) => String(c || '').replace(/^https?:\/\/t\.me\/(s\/)?/i, '').replace(/^@/, '').replace(/\/.*$/, '');

/* ---------- Ссылки в Telegram ---------- */

function managerUrl(text) {
  const m = state.config.manager;
  return `https://t.me/${m}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

function orderText(p, size) {
  const tpl = state.config.orderMessage || 'Привет! Хочу купить «{title}»{size} за {price} грн.{link}';
  return tpl
    .replace('{title}', p.title)
    .replace('{size}', size ? `, размер ${size}` : '')
    .replace('{price}', fmtPrice(p.price))
    .replace('{link}', p.url ? `\n${p.url}` : '');
}

function buyHref(p, size) {
  if (p.status === 'sold') return managerUrl(`Привет! Будет ли ещё «${p.title}»?`);
  return managerUrl(orderText(p, size));
}

/* ---------- Загрузка ---------- */

async function loadJSON(url) {
  // cache-bust раз в минуту, чтобы GitHub Pages не отдавал старый каталог
  const res = await fetch(`${url}?v=${Math.floor(Date.now() / 60000)}`);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

async function init() {
  renderSkeletons();
  try {
    const [config, data] = await Promise.all([loadJSON('config.json'), loadJSON('data/products.json')]);
    state.config = { ...config, channel: cleanChannel(config.channel || data.channel) };
    state.products = (data.products || []).map((p) => ({
      ...p,
      _search: norm([p.title, p.description, p.color, p.category, ...(p.tags || [])].join(' ')),
      _new: p.status === 'available' && p.date && Date.now() - new Date(p.date) < NEW_DAYS * 864e5,
    }));
    if (data.updatedAt) {
      $('#updated').textContent = `Каталог обновлён ${new Date(data.updatedAt).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}`;
    }
  } catch (err) {
    console.error(err);
    $('#grid').innerHTML = `<p class="empty" style="grid-column:1/-1">Не удалось загрузить каталог.<br><small>${location.protocol === 'file:' ? 'Открой сайт через локальный сервер (см. README), а не двойным кликом по файлу.' : esc(err.message)}</small></p>`;
    return;
  }
  applyConfig();
  renderCategories();
  bindControls();
  render();
  openFromHash();
}

function applyConfig() {
  const c = state.config;
  const links = {
    channel: c.channel ? `https://t.me/${c.channel}` : '',
    reviews: c.reviewsUrl || '',
    manager: c.manager ? managerUrl() : '',
    olx: c.olxUrl || '',
  };
  for (const a of $$('[data-link]')) {
    const href = links[a.dataset.link];
    if (href) { a.href = href; a.hidden = false; } else a.hidden = true;
  }
  if (c.tagline) $('[data-text="tagline"]').textContent = c.tagline;
  if (c.hideSold) $('#status-filter').hidden = true;

  const visible = state.products.filter((p) => !(c.hideSold && p.status === 'sold'));
  const inStock = visible.filter((p) => p.status !== 'sold').length;
  $('#stats').innerHTML = `<b>${inStock}</b> в наличии · ${visible.length} позиций`;
}

/* ---------- Фильтры ---------- */

function renderCategories() {
  const counts = new Map();
  for (const p of state.products) counts.set(p.category, (counts.get(p.category) || 0) + 1);
  const cats = [...counts.entries()].sort((a, b) => (a[0] === 'Другое') - (b[0] === 'Другое') || b[1] - a[1]);
  const box = $('#cat-filter');
  if (cats.length < 2) { box.hidden = true; return; }
  box.innerHTML = [`<button class="chip active" data-cat="all">Всё</button>`]
    .concat(cats.map(([c, n]) => `<button class="chip" data-cat="${esc(c)}">${esc(c)}<small>${n}</small></button>`))
    .join('');
}

function bindControls() {
  let t;
  $('#search').addEventListener('input', (e) => {
    clearTimeout(t);
    t = setTimeout(() => { state.query = norm(e.target.value.trim()); render(); }, 120);
  });
  $('#status-filter').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    state.status = b.dataset.status;
    $$('#status-filter button').forEach((x) => x.classList.toggle('active', x === b));
    render();
  });
  $('#cat-filter').addEventListener('click', (e) => {
    const b = e.target.closest('.chip'); if (!b) return;
    state.category = b.dataset.cat;
    $$('#cat-filter .chip').forEach((x) => x.classList.toggle('active', x === b));
    render();
  });
  $('#sort').addEventListener('change', (e) => { state.sort = e.target.value; render(); });

  // Клик по карточке: выбор размера / открытие подробностей
  $('#grid').addEventListener('click', (e) => {
    const card = e.target.closest('.card'); if (!card || card.classList.contains('skeleton')) return;
    const size = e.target.closest('.size');
    if (size) { selectSize(card, size); return; }
    if (e.target.closest('.media, .title')) openProduct(Number(card.dataset.id));
  });
  $('#grid').addEventListener('scroll', onSlidesScroll, true);

  const modal = $('#modal');
  $('.modal-close').addEventListener('click', () => modal.close());
  modal.addEventListener('click', (e) => { if (e.target === modal) modal.close(); });
  modal.addEventListener('close', () => {
    if (location.hash.startsWith('#p-')) history.replaceState(null, '', location.pathname + location.search);
  });
  window.addEventListener('hashchange', openFromHash);
}

function filtered() {
  const { query, status, category, sort, config } = state;
  const words = query.split(/\s+/).filter(Boolean);
  const list = state.products.filter((p) => {
    if (config.hideSold && p.status === 'sold') return false;
    if (status === 'instock' && p.status === 'sold') return false;
    if (status === 'sold' && p.status !== 'sold') return false;
    if (category !== 'all' && p.category !== category) return false;
    return words.every((w) => p._search.includes(w));
  });
  const bySort = {
    new: (a, b) => b.id - a.id,
    cheap: (a, b) => a.price - b.price,
    expensive: (a, b) => b.price - a.price,
  }[sort];
  // Проданные всегда уходят в конец списка
  return list.sort((a, b) => (STATUS[a.status]?.rank ?? 0) - (STATUS[b.status]?.rank ?? 0) || bySort(a, b));
}

/* ---------- Отрисовка ---------- */

function renderSkeletons() {
  $('#grid').innerHTML = Array.from({ length: 8 }, () =>
    '<div class="card skeleton"><div class="media"></div><div class="line"></div><div class="line short"></div></div>').join('');
}

function slidesHTML(p, eager) {
  const imgs = p.images.map((src, i) =>
    `<img src="${esc(src)}" alt="${esc(p.title)}${i ? ` — фото ${i + 1}` : ''}" ${eager && !i ? '' : 'loading="lazy"'} decoding="async">`).join('');
  const dots = p.images.length > 1 ? `<div class="dots">${p.images.map((_, i) => `<i${i ? '' : ' class="on"'}></i>`).join('')}</div>` : '';
  return `<div class="slides">${imgs}</div>${dots}`;
}

function badgeHTML(p) {
  if (p.status !== 'available') return `<span class="badge">${STATUS[p.status]?.label || ''}</span>`;
  return p._new ? '<span class="badge new">New</span>' : '';
}

function sizesHTML(p) {
  if (!p.sizes?.length) return '';
  const single = p.sizes.length === 1 && p.status !== 'sold';
  return `<div class="sizes">${p.sizes.map((s) =>
    `<button type="button" class="size${single ? ' active' : ''}" data-size="${esc(s)}" ${p.status === 'sold' ? 'disabled' : ''}>${esc(s)}</button>`).join('')}</div>`;
}

function buyLabel(p) {
  return p.status === 'sold' ? 'Спросить о наличии' : p.status === 'preorder' ? 'Предзаказ' : 'Купить';
}

function cardHTML(p, i) {
  const size = p.sizes?.length === 1 ? p.sizes[0] : '';
  const meta = [p.color, p.condition].filter(Boolean).join(' · ');
  return `
  <article class="card${p.status === 'sold' ? ' is-sold' : ''}" data-id="${p.id}" style="animation-delay:${Math.min(i, 12) * 30}ms">
    <div class="media">${slidesHTML(p, i < 4)}${badgeHTML(p)}</div>
    <div class="body">
      <span class="cat">${esc(p.category)}</span>
      <h3 class="title">${esc(p.title)}</h3>
      ${meta ? `<div class="meta">${esc(meta)}</div>` : ''}
      <div class="price">${fmtPrice(p.price)}<span>${esc(state.config.currency || 'грн')}</span></div>
      ${sizesHTML(p)}
      <div class="buy"><a class="btn" href="${esc(buyHref(p, size))}" target="_blank" rel="noopener">${buyLabel(p)}</a></div>
    </div>
  </article>`;
}

function render() {
  const list = filtered();
  $('#grid').innerHTML = list.map(cardHTML).join('');
  $('#empty').hidden = list.length > 0;
}

function selectSize(root, btn) {
  if (btn.disabled) return;
  const p = state.products.find((x) => x.id === Number(root.dataset.id));
  const wasActive = btn.classList.contains('active');
  $$('.size', root).forEach((b) => b.classList.remove('active'));
  if (!wasActive) btn.classList.add('active');
  const buy = $('.buy .btn, .actions .btn-buy', root);
  if (buy) buy.href = buyHref(p, wasActive ? '' : btn.dataset.size);
}

function onSlidesScroll(e) {
  const slides = e.target;
  if (!slides.classList?.contains('slides')) return;
  const i = Math.round(slides.scrollLeft / slides.clientWidth);
  $$('.dots i', slides.parentElement).forEach((d, j) => d.classList.toggle('on', i === j));
}

/* ---------- Подробная карточка ---------- */

function openProduct(id) {
  const p = state.products.find((x) => x.id === id);
  if (!p) return;
  const modal = $('#modal');
  const size = p.sizes?.length === 1 ? p.sizes[0] : '';
  const rows = [
    p.sizes?.length ? ['Размеры', p.sizes.join(', ')] : null,
    p.color ? ['Цвет', p.color] : null,
    p.condition ? ['Состояние', p.condition] : null,
    ['Категория', p.category],
  ].filter(Boolean);
  const inner = $('#modal-inner');
  inner.dataset.id = p.id;
  modal.classList.toggle('is-sold', p.status === 'sold');
  inner.innerHTML = `
    <div class="media">
      ${slidesHTML(p, true)}${badgeHTML(p)}
      ${p.images.length > 1 ? '<div class="arrows"><button type="button" data-dir="-1" aria-label="Предыдущее фото">‹</button><button type="button" data-dir="1" aria-label="Следующее фото">›</button></div>' : ''}
    </div>
    <div class="details">
      <span class="status-line${p.status === 'available' ? ' ok' : ''}">${STATUS[p.status]?.label || ''}</span>
      <h2>${esc(p.title)}</h2>
      <div class="price">${fmtPrice(p.price)}<span>${esc(state.config.currency || 'грн')}</span></div>
      ${p.status !== 'sold' ? sizesHTML(p) : ''}
      <dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
      ${p.description ? `<p class="desc">${esc(p.description)}</p>` : ''}
      <div class="actions">
        <a class="btn btn-buy" href="${esc(buyHref(p, size))}" target="_blank" rel="noopener">${buyLabel(p)} в Telegram</a>
        ${p.url ? `<a class="btn btn-ghost" href="${esc(p.url)}" target="_blank" rel="noopener">Открыть пост в канале</a>` : ''}
      </div>
      <p class="footer-note muted">Доставка: наложенный платёж · OLX доставка</p>
    </div>`;

  $('.sizes', inner)?.addEventListener('click', (e) => { const b = e.target.closest('.size'); if (b) selectSize(inner, b); });
  const slides = $('.slides', inner);
  slides.addEventListener('scroll', onSlidesScroll);
  $('.arrows', inner)?.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    slides.scrollBy({ left: slides.clientWidth * Number(b.dataset.dir), behavior: 'smooth' });
  });

  if (location.hash !== `#p-${p.id}`) history.replaceState(null, '', `#p-${p.id}`);
  if (!modal.open) modal.showModal();
  inner.scrollTop = 0;
}

function openFromHash() {
  const m = location.hash.match(/^#p-(\d+)$/);
  if (m) openProduct(Number(m[1]));
}

init();
