// Разбор постов Telegram-канала в карточки товаров.
// Без зависимостей: работает и в Node.js (скрипт обновления), и в браузере.

/* ---------- HTML → текст ---------- */

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  laquo: '«', raquo: '»', mdash: '—', ndash: '–', hellip: '…',
};

export function decodeEntities(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

export function htmlToText(html = '') {
  return decodeEntities(
    String(html)
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|blockquote)>/gi, '\n')
      .replace(/<[^>]+>/g, ''),
  ).replace(/\r/g, '');
}

/* ---------- Правила распознавания ---------- */

// Эмодзи, вариационные селекторы, флаги, модификаторы тона кожи
const EMOJI_RE = /[\p{Extended_Pictographic}\u{FE0E}\u{FE0F}\u{200D}\u{20E3}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}]/gu;

// Порядок важен: «нет в наличии» содержит «в наличии», поэтому «продано» проверяем первым.
const STATUS_RULES = [
  ['sold', /#продано|#sold|нет\s*(?:в\s*)?наличи\p{L}*|(?<!\p{L})продан[оаы]?(?!\p{L})|(?<!\p{L})sold(?:\s*out)?(?!\p{L})/giu],
  ['reserved', /#бронь|(?<!\p{L})бронь(?!\p{L})|забронирован\p{L}*|(?<!\p{L})reserved(?!\p{L})/giu],
  ['preorder', /#предзаказ|(?<!\p{L})предзаказ\p{L}*|под\s*заказ|#preorder/giu],
  ['available', /#вналичии|#в_наличии|(?<!\p{L})в\s*наличи\p{L}*|#available/giu],
];

const NUM = '(\\d{1,3}(?:[ \\u00a0.]\\d{3})+|\\d+)';
const PRICE_LABEL_RE = new RegExp('(?<!\\p{L})цен[аы]?\\s*[:\\-–—]?\\s*' + NUM, 'iu');
const PRICE_CURRENCY_RE = new RegExp(NUM + '\\s*(?:uah|грн|гривен\\p{L}*|₴)', 'iu');

const PRICE_LINE = /(?<!\p{L})цен[аы]?(?!\p{L})|(?<!\p{L})(?:uah|грн)(?!\p{L})|₴/iu;
const SIZE_LINE = /^(?:размер\p{L}*|розмір\p{L}*|size\p{L}*|р-р)\s*[:\-–—]?\s*(.*)$/iu;
const COLOR_LINE = /^(?:цвет\p{L}*|колір|колор|colou?r)\s*[:\-–—]?\s*(.*)$/iu;
const CONDITION_LINE = /^(?:состояни\p{L}*|стан|condition)\s*[:\-–—]?\s*(.*)$/iu;
const CONTACT_LINE = /писать|пишите|для заказа|по вопросам|доставк|наложен|олх|(?<!\p{L})olx|нова\s*пошта|новая\s*почта|укрпошт|t\.me\/|@\w{3,}|оплат/iu;
const HASHTAG_RE = /#[\p{L}\d_]+/gu;

const CATEGORIES = [
  ['Худи и кофты', /худи|худак|hood|зипк|zip|свитшот|sweat|кофт|свитер|джемпер/iu],
  ['Футболки и лонгсливы', /футболк|лонгслив|longsleeve|t-?shirt|(?<!\p{L})tee(?!\p{L})|майк|поло/iu],
  ['Верхняя одежда', /куртк|пуховик|jacket|ветровк|бомбер|пальто|парк[аи]|жилет/iu],
  ['Низ', /штан|джинс|брюк|pants|jeans|шорт|карго/iu],
  ['Обувь', /кроссов|обув|кед[ыи]|ботин|sneaker|сапог|туфл/iu],
  ['Аксессуары', /сумк|bag|рюкзак|кошел|ремень|кепк|шапк|панам|очки|цеп|кольц|аксессуар|шарф/iu],
];

function cleanLine(line) {
  return line.replace(EMOJI_RE, '').replace(/\s+/g, ' ').replace(/^[\s\-–—•*·|>]+/, '').trim();
}

function toNumber(s) {
  const n = parseInt(String(s).replace(/\D/g, ''), 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function parseSizes(s) {
  const out = [];
  for (const raw of s.split(/[,;\/|\s]+/)) {
    const t = raw.replace(/[.:]+$/, '').trim().toUpperCase();
    if (t && t.length <= 8 && !out.includes(t)) out.push(t);
  }
  return out;
}

function prettifyTitle(t) {
  // «Худи-supreme x mm6» → «Худи — supreme x mm6»
  t = t.replace(/^(\p{L}+)\s*[-–—]\s*/u, '$1 — ');
  // «СУМКА Goyard» → «Сумка Goyard» (только первое слово, если оно капсом)
  return t.replace(/^(\p{Lu})(\p{Lu}+)(?=\s|$)/u, (m, a, b) => a + b.toLowerCase());
}

/**
 * Разбирает текст поста.
 * Возвращает { title, price, sizes, color, condition, description, status, category, tags }.
 */
export function parsePostText(rawText = '') {
  const text = String(rawText);

  // Статус: ищем по всему тексту, первый сработавший по приоритету
  let status = 'available';
  for (const [name, re] of STATUS_RULES) {
    re.lastIndex = 0;
    if (re.test(text)) { status = name; break; }
  }

  // Цена: сначала «Цена: 900», затем «900 грн / UAH»
  const noEmoji = text.replace(EMOJI_RE, '');
  const pm = noEmoji.match(PRICE_LABEL_RE) || noEmoji.match(PRICE_CURRENCY_RE);
  const price = pm ? toNumber(pm[1]) : null;

  const tags = [];
  let title = '';
  let titleIndex = -1;
  let sizes = [];
  let color = '';
  let condition = '';
  const desc = []; // [index, line]

  const lines = text.split('\n');
  lines.forEach((rawLine, i) => {
    let line = cleanLine(rawLine);
    for (const tag of line.match(HASHTAG_RE) || []) tags.push(tag.slice(1).toLowerCase());
    line = line.replace(HASHTAG_RE, '');
    for (const [, re] of STATUS_RULES) line = line.replace(re, '');
    line = cleanLine(line);
    if (!line) return;

    let m;
    if ((m = line.match(SIZE_LINE))) { if (m[1]) sizes = parseSizes(m[1]); return; }
    if ((m = line.match(COLOR_LINE))) { if (m[1]) color = m[1].replace(/[.,]+$/, ''); return; }
    if ((m = line.match(CONDITION_LINE))) { if (m[1]) condition = m[1]; return; }
    if (PRICE_LINE.test(line)) return;
    if (CONTACT_LINE.test(line)) return;
    if (/^\d[\d\s.,]*$/.test(line)) return; // одинокие числа

    if (!title) { title = line; titleIndex = i; return; }
    desc.push([i, line]);
  });

  // «ЛОНГСЛИВ» + следующая строка «Hysteric Glamour» → одно название
  if (title && !/\s/.test(title) && desc.length) {
    const [idx, next] = desc[0];
    const between = lines.slice(titleIndex + 1, idx).every((l) => !cleanLine(l));
    if (between && next.length <= 40) { title = `${title} ${next}`; desc.shift(); }
  }

  title = prettifyTitle(title);
  const description = desc.map(([, l]) => l).join('\n');

  const haystack = `${title}\n${description}`;
  const category = (CATEGORIES.find(([, re]) => re.test(haystack)) || ['Другое'])[0];

  return {
    title, price, sizes, color, condition, description, status, category,
    tags: [...new Set(tags)].filter((t) => !/^(вналичии|в_наличии|продано|sold|бронь|предзаказ|available|preorder)$/.test(t)),
  };
}

/**
 * Собирает карточку товара из поста. Возвращает null, если это не товар
 * (нет фото или не удалось найти цену).
 */
export function buildProduct(post, { channel = '' } = {}) {
  const text = post.text ?? htmlToText(post.html || '');
  const fields = parsePostText(text);
  if (!fields.price || !post.photos?.length) return null;
  return {
    id: post.id,
    url: channel ? `https://t.me/${channel}/${post.id}` : null,
    date: post.date || null,
    ...fields,
    title: fields.title || `Лот #${post.id}`,
    images: post.photos,
  };
}

/* ---------- Публичная лента канала: https://t.me/s/<channel> ---------- */

export function parseChannelPage(html) {
  const posts = [];
  const chunks = String(html).split('<div class="tgme_widget_message_wrap').slice(1);
  for (const chunk of chunks) {
    const idm = chunk.match(/data-post="[^"\/]+\/(\d+)"/);
    if (!idm) continue;
    if (/service_message/.test(chunk.slice(0, 600))) continue;

    const textm = chunk.match(/<div class="tgme_widget_message_text[^"]*js-message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/);
    const photos = [];
    const photoRe = /class="(?:tgme_widget_message_photo_wrap|tgme_widget_message_video_thumb)[^"]*"[^>]*?background-image:url\('([^']+)'\)/g;
    let m;
    while ((m = photoRe.exec(chunk))) if (!photos.includes(m[1])) photos.push(m[1]);
    const datem = chunk.match(/<time[^>]*datetime="([^"]+)"/);

    posts.push({
      id: Number(idm[1]),
      text: textm ? htmlToText(textm[1]) : '',
      photos,
      date: datem ? datem[1] : null,
    });
  }
  return posts;
}

/* ---------- Экспорт Telegram Desktop (messages.html) ---------- */

function exportDate(title) {
  // «16.08.2026 13:55:43 GMT+02:00» → ISO
  const m = title && title.match(/(\d\d)\.(\d\d)\.(\d{4}) (\d\d:\d\d:\d\d)(?: GMT([+-]\d\d:\d\d))?/);
  return m ? `${m[3]}-${m[2]}-${m[1]}T${m[4]}${m[5] || 'Z'}` : null;
}

/**
 * Разбирает messages.html из экспорта. Альбомы в экспорте разбиты на отдельные
 * сообщения: фото без текста, пришедшие в течение 10 минут, приклеиваются
 * к предыдущему посту.
 */
export function parseExportHtml(html) {
  const groups = [];
  const chunks = String(html).split('<div class="message ').slice(1);
  for (const chunk of chunks) {
    if (chunk.startsWith('service')) continue;
    const idm = chunk.match(/^[^>]*id="message(\d+)"/);
    if (!idm) continue;
    const date = exportDate((chunk.match(/class="pull_right date details" title="([^"]+)"/) || [])[1]);
    const photos = [...chunk.matchAll(/class="photo_wrap[^"]*" href="([^"]+)"/g)].map((m) => decodeEntities(m[1]));
    const textm = chunk.match(/<div class="text">([\s\S]*?)<\/div>/);
    const text = textm ? htmlToText(textm[1]).trim() : '';

    const prev = groups[groups.length - 1];
    const close = prev && date && prev.date && Math.abs(new Date(date) - new Date(prev.lastDate)) <= 10 * 60 * 1000;
    if (!text && photos.length && prev && prev.photos.length && close) {
      prev.photos.push(...photos);
      prev.lastDate = date;
      continue;
    }
    groups.push({ id: Number(idm[1]), date, lastDate: date, text, photos });
  }
  return groups.map(({ lastDate, ...g }) => g);
}
