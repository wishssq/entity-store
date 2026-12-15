// Разовый импорт из экспорта Telegram Desktop (если канал закрытый или
// хочется наполнить сайт до настройки автообновления).
// Запуск: node scraper/import-export.mjs "C:\путь\к\ChatExport_2026-12-15"

import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseExportHtml, buildProduct } from './parse.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = process.argv[2];
if (!dir) {
  console.error('Укажи папку экспорта: node scraper/import-export.mjs "путь/к/ChatExport"');
  process.exit(1);
}

const config = JSON.parse(await readFile(path.join(ROOT, 'config.json'), 'utf8'));
const channel = String(config.channel || '').replace(/^https?:\/\/t\.me\/(s\/)?/i, '').replace(/^@/, '');
const html = await readFile(path.join(dir, 'messages.html'), 'utf8');

const products = parseExportHtml(html)
  .map((p) => buildProduct(p, { channel }))
  .filter(Boolean)
  .sort((a, b) => b.id - a.id);

await mkdir(path.join(ROOT, 'images'), { recursive: true });
for (const product of products) {
  product.images = await Promise.all(product.images.map(async (rel, i) => {
    const name = `${product.id}-${i}${path.extname(rel) || '.jpg'}`;
    await copyFile(path.join(dir, rel), path.join(ROOT, 'images', name));
    return `images/${name}`;
  }));
}

await writeFile(
  path.join(ROOT, 'data', 'products.json'),
  JSON.stringify({ updatedAt: new Date().toISOString(), channel, products }, null, 2) + '\n',
);
console.log(`✔ Импортировано товаров: ${products.length}`);
