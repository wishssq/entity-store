// Зимнее оформление: падающий снег + гирлянда на большой надписи «Entity Store».
// Выключить: в config.json поставить "winter": false.

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

fetch('config.json', { cache: 'no-cache' })
  .then(r => r.json())
  .catch(() => ({}))
  .then(cfg => {
    if (cfg.winter === false) return;
    garland();
    if (!reduced) snow();
  });

/* ---------- Гирлянда ---------- */
function garland() {
  const h1 = document.querySelector('.hero h1');
  if (!h1) return;
  const host = document.createElement('span');
  host.className = 'garland-host';
  const text = h1.textContent.trim();
  // шапка Санты на последнюю букву
  host.append(text.slice(0, -1));
  const last = document.createElement('span');
  last.className = 'hat-letter';
  last.textContent = text.slice(-1);
  last.insertAdjacentHTML('beforeend', `
    <svg class="santa-hat" viewBox="0 0 100 80" aria-hidden="true">
      <defs><linearGradient id="hatRed" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#e53935"/><stop offset="1" stop-color="#9e1414"/>
      </linearGradient></defs>
      <path d="M12 62 C 18 36 34 14 60 12 C 80 11 92 24 93 44 L 85 46 C 82 33 75 28 67 31 C 60 36 64 50 78 62 Z" fill="url(#hatRed)"/>
      <rect x="4" y="55" width="80" height="17" rx="8.5" fill="#f3efe6"/>
      <circle cx="90" cy="49" r="8" fill="#f3efe6"/>
    </svg>`);
  host.append(last);
  h1.textContent = '';
  h1.appendChild(host);

  const colors = ['#ff4d4d', '#ffc94d', '#4dff88', '#4dc3ff', '#ff6bd6'];
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.classList.add('garland');
  svg.setAttribute('aria-hidden', 'true');
  host.appendChild(svg);

  const el = (tag, attrs) => {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  };

  function draw() {
    const rect = host.getBoundingClientRect();
    const fs = parseFloat(getComputedStyle(h1).fontSize) || 40;
    const s = fs / 50;                       // масштаб от размера шрифта
    const pad = 10 * s;
    const w = Math.round(rect.width + pad * 2);
    const top = 4 * s, sag = 14 * s, h = Math.round(top + sag + 16 * s);
    const spans = 3;                         // сколько «провисов»
    const seg = w / spans;

    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    svg.setAttribute('width', w);
    svg.setAttribute('height', h);
    svg.style.width = `${w}px`;
    svg.style.height = `${h}px`;
    svg.style.left = `${-pad}px`;
    svg.style.top = `${-(top + sag + 6 * s)}px`;
    svg.textContent = '';

    // y провода в точке x: парабола внутри каждого пролёта
    const wy = x => {
      const t = (x % seg) / seg;
      return top + sag * 4 * t * (1 - t);
    };
    let d = `M0 ${top}`;
    for (let i = 0; i < spans; i++) {
      d += ` Q ${seg * i + seg / 2} ${top + sag * 2} ${seg * (i + 1)} ${top}`;
    }
    svg.appendChild(el('path', { d, class: 'garland-wire', 'stroke-width': Math.max(1, 1.2 * s) }));

    const perSpan = Math.max(3, Math.round(seg / (26 * s)));
    let n = 0;
    for (let i = 0; i < spans; i++) {
      for (let j = 0; j < perSpan; j++) {
        const x = seg * i + (seg / perSpan) * (j + 0.5);
        const tilt = (x % seg) / seg < 0.5 ? -10 : 10;
        const g = el('g', { transform: `translate(${x.toFixed(1)} ${wy(x).toFixed(1)}) rotate(${tilt}) scale(${s.toFixed(3)})` });
        g.appendChild(el('rect', { x: -2.2, y: 0, width: 4.4, height: 3.4, rx: 0.8, class: 'garland-cap' }));
        const bulb = el('ellipse', { cx: 0, cy: 8.6, rx: 4, ry: 5.8, class: 'garland-bulb' });
        const c = colors[n % colors.length];
        bulb.style.setProperty('--c', c);
        bulb.style.animationDelay = `${((n * 7) % 5) * 0.37}s`;
        g.appendChild(bulb);
        svg.appendChild(g);
        n++;
      }
    }
  }

  draw();
  if (document.fonts) document.fonts.ready.then(draw);
  new ResizeObserver(draw).observe(host);
}

/* ---------- Снег ---------- */
function snow() {
  const canvas = document.createElement('canvas');
  canvas.className = 'snow';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');

  let W = 0, H = 0, dpr = 1, flakes = [];

  function resize() {
    dpr = Math.min(devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const target = Math.min(140, Math.round((W * H) / 9000));
    while (flakes.length < target) flakes.push(flake(true));
    flakes.length = target;
  }

  function flake(anywhere) {
    const r = Math.random() * 2.2 + 0.6;
    return {
      x: Math.random() * W,
      y: anywhere ? Math.random() * H : -5,
      r,
      vy: r * 0.35 + 0.25,
      sway: Math.random() * Math.PI * 2,
      swaySpeed: Math.random() * 0.02 + 0.005,
      a: Math.random() * 0.5 + 0.35,
    };
  }

  let last = performance.now(), running = true;
  function tick(now) {
    if (!running) return;
    const dt = Math.min((now - last) / 16.7, 3);
    last = now;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#fff';
    for (const f of flakes) {
      f.sway += f.swaySpeed * dt;
      f.y += f.vy * dt;
      f.x += Math.sin(f.sway) * 0.4 * dt;
      if (f.y > H + 5) Object.assign(f, flake(false));
      if (f.x < -5) f.x = W + 5; else if (f.x > W + 5) f.x = -5;
      ctx.globalAlpha = f.a;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
    requestAnimationFrame(tick);
  }

  document.addEventListener('visibilitychange', () => {
    running = !document.hidden;
    if (running) { last = performance.now(); requestAnimationFrame(tick); }
  });
  addEventListener('resize', resize);
  resize();
  requestAnimationFrame(tick);
}
