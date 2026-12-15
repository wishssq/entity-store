// Обновляет каталог из публичной ленты канала https://t.me/s/<channel>.
// Запуск: node scraper/scrape.mjs   (Node 18+; зависимостей нет)
//
// Что делает:
//   1. Листает ленту канала (≈20 постов на страницу) до самого первого поста.
//   2. Из каждого поста с фото и ценой делает карточку товара.
//   3. Скачивает фото в папку images/ (Telegram-ссылки на фото со временем протухают).
//   4. Пишет data/products.json — только если что-то реально изменилось.

import { readFile, writeFile, mkdir, readdir, unlink, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseChannelPage, buildProduct } from './parse.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_FILE = path.join(ROOT, 'data', 'products.json');
const IMG_DIR = path.join(ROOT, 'images');
const MAX_PAGES = 60; // ≈1200 постов

const config = JSON.parse(await readFile(path.join(ROOT, 'config.json'), 'utf8'));
const channel = String(process.env.TG_CHANNEL || config.channel || '')
  .trim()
  .replace(/^https?:\/\/t\.me\/(s\/)?/i, '')
  .replace(/^@/, '')
  .replace(/\/.*$/, '');

if (!channel) {
  console.warn('⚠ В config.json не заполнено поле "channel" — обновление пропущено.');
  process.exit(0);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';

async function get(url, as = 'text') {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'ru,uk;q=0.9,en;q=0.8' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return as === 'text' ? await res.text() : Buffer.from(await res.arrayBuffer());
    } catch (err) {
      if (attempt >= 3) throw new Error(`${url}: ${err.message}`);
      await sleep(1500 * attempt);
    }
  }
}

/* 1. Листаем ленту */
const posts = new Map();
let before = null;
for (let page = 0; page < MAX_PAGES; page++) {
  const html = await get(`https://t.me/s/${channel}${before ? `?before=${before}` : ''}`);
  const found = parseChannelPage(html);
  if (page === 0 && !found.length) {
    console.error(`✖ На https://t.me/s/${channel} нет постов. Канал публичный? Имя указано верно?`);
    process.exit(1);
  }
  const fresh = found.filter((p) => !posts.has(p.id));
  if (!fresh.length) break;
  for (const p of fresh) posts.set(p.id, p);
  before = Math.min(...found.map((p) => p.id));
  if (before <= 1) break;
  await sleep(600);
}
console.log(`Постов в канале: ${posts.size}`);

/* 2. Товары */
const products = [...posts.values()]
  .map((p) => buildProduct(p, { channel }))
  .filter(Boolean)
  .sort((a, b) => b.id - a.id);
console.log(`Из них товаров: ${products.length}`);

let previous = null;
try { previous = JSON.parse(await readFile(DATA_FILE, 'utf8')); } catch {}
if (!products.length && previous?.products?.length) {
  console.error('✖ Не найдено ни одного товара — оставляю старый каталог без изменений.');
  process.exit(1);
}

/* 3. Фото */
await mkdir(IMG_DIR, { recursive: true });
const exists = (f) => access(f).then(() => true, () => false);
const keep = new Set();
for (const product of products) {
  const local = [];
  for (const [i, url] of product.images.entries()) {
    const ext = (url.match(/\.(jpe?g|png|webp)(?:$|\?)/i) || [, 'jpg'])[1].toLowerCase();
    const name = `${product.id}-${i}.${ext}`;
    const file = path.join(IMG_DIR, name);
    keep.add(name);
    try {
      if (!(await exists(file))) await writeFile(file, await get(url, 'buffer'));
      local.push(`images/${name}`);
    } catch (err) {
      console.warn(`⚠ Не скачалось фото: ${err.message}`);
      local.push(url);
    }
  }
  product.images = local;
}
// Удаляем фото удалённых постов
for (const name of await readdir(IMG_DIR)) {
  if (/^\d+-\d+\.(jpe?g|png|webp)$/i.test(name) && !keep.has(name)) await unlink(path.join(IMG_DIR, name));
}

/* 4. Сохраняем, только если есть изменения */
const same = previous && JSON.stringify(previous.products) === JSON.stringify(products) && previous.channel === channel;
if (same) {
  console.log('Изменений нет.');
} else {
  await mkdir(path.dirname(DATA_FILE), { recursive: true });
  const out = { updatedAt: new Date().toISOString(), channel, products };
  await writeFile(DATA_FILE, JSON.stringify(out, null, 2) + '\n');
  console.log('✔ data/products.json обновлён.');
}
