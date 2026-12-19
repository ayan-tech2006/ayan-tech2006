import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import * as simpleIcons from 'simple-icons';
import subsetFont from 'subset-font';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const configPath = path.join(__dirname, 'config.json');
const dataPath = path.join(__dirname, 'data', 'github.json');
const cardsDir = path.join(__dirname, 'cards');

const FONT_400_PATH = path.join(rootDir, 'node_modules', '@fontsource', 'jetbrains-mono', 'files', 'jetbrains-mono-latin-400-normal.woff2');
const FONT_700_PATH = path.join(rootDir, 'node_modules', '@fontsource', 'jetbrains-mono', 'files', 'jetbrains-mono-latin-700-normal.woff2');

const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
const font400Buf = await fs.readFile(FONT_400_PATH);
const font700Buf = await fs.readFile(FONT_700_PATH);

// Load fetched GitHub data or fall back to clearly labeled sample data
let ghData = null;
let isSample = true;
try {
  const raw = await fs.readFile(dataPath, 'utf8');
  ghData = JSON.parse(raw);
  isSample = Boolean(ghData.isSample);
} catch {
  ghData = buildSampleData();
  isSample = true;
}

await fs.mkdir(cardsDir, { recursive: true });

// Precompute portrait brightness matrix once
const portraitGrid = await buildPortraitMatrix(
  path.join(rootDir, config.avatar),
  config.avatarCrop || {}
);

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function seededRand(seedStr) {
  const hash = crypto.createHash('sha256').update(seedStr).digest();
  let state = hash.readUInt32BE(0) || 1;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function shortHash(text) {
  return crypto.createHash('sha1').update(text).digest('hex').slice(0, 7);
}

function formatNum(n) {
  if (n >= 1000000) return `${(n / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(n);
}

function formatShortDate(iso) {
  if (!iso) return '';
  const d = new Date(iso + 'T00:00:00Z');
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function formatMonthYear(iso) {
  if (!iso) return '';
  const d = new Date(iso + 'T00:00:00Z');
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

function wrapText(text, maxChars, maxLines = 2) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if (!cur) {
      cur = w;
    } else if ((cur + ' ' + w).length <= maxChars) {
      cur += ' ' + w;
    } else {
      lines.push(cur);
      cur = w;
      if (lines.length === maxLines - 1) break;
    }
  }
  const usedWords = lines.join(' ').split(/\s+/).filter(Boolean).length;
  const remaining = words.slice(usedWords).join(' ');
  if (remaining) {
    let last = remaining;
    if (last.length > maxChars) last = last.slice(0, Math.max(1, maxChars - 1)).trimEnd() + '…';
    lines.push(last);
  }
  return lines.slice(0, maxLines);
}

function uniqueChars(text) {
  // Always keep basic digits/punctuation & space for stability
  const set = new Set(' 0123456789.,:-_/@#()+->');
  for (const ch of String(text || '')) set.add(ch);
  return [...set].join('');
}

async function fontFaceCss(textUsed, { needBold = true } = {}) {
  const chars = uniqueChars(textUsed);
  const sub400 = await subsetFont(font400Buf, chars, { targetFormat: 'woff2' });
  const b400 = sub400.toString('base64');
  let css = `@font-face{font-family:'JBMono';font-style:normal;font-weight:400;font-display:swap;src:url('data:font/woff2;base64,${b400}') format('woff2');}`;
  if (needBold) {
    const sub700 = await subsetFont(font700Buf, chars, { targetFormat: 'woff2' });
    const b700 = sub700.toString('base64');
    css += `@font-face{font-family:'JBMono';font-style:normal;font-weight:700;font-display:swap;src:url('data:font/woff2;base64,${b700}') format('woff2');}`;
  }
  return css;
}

const CUSTOM_ICONS = {
  globe: `<circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M2.5 12h19M12 2.5a14 14 0 0 1 0 19M12 2.5a14 14 0 0 0 0 19" fill="none" stroke="currentColor" stroke-width="1.6"/>`,
  rocket: `<path d="M14.5 3.5c2.8-.6 5.2-.1 6 .7.8.8 1.3 3.2.7 6-1 4.2-4.6 7.8-8.8 9.2l-3.8-3.8C10 11.4 13.6 7.8 14.5 3.5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="15.5" cy="8.5" r="1.5" fill="currentColor"/><path d="M8.6 15.4 6 18l-1.5-1.5 2.6-2.6M7 10.5H4.2l-1.5 2 3.2 1.2M13.5 17v2.8l-2 1.5-1.2-3.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`,
  code: `<path d="M8.5 8 4 12l4.5 4M15.5 8 20 12l-4.5 4M13.5 5.5l-3 13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>`,
  mail: `<rect x="3" y="5" width="18" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="m3.5 6.5 8.5 6.5 8.5-6.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`,
  linkedin: `<rect x="3" y="3" width="18" height="18" rx="3" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M8 10v7M8 7v.01M12 17v-4a2.2 2.2 0 0 1 4.4 0v4M12 10v7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`,
  repo: `<path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M5 18.5A1.5 1.5 0 0 1 6.5 17H19v4H6.5A1.5 1.5 0 0 1 5 19.5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>`,
};

function getIconSvg(slug, size, color, x = 0, y = 0) {
  if (!slug) return '';
  const key = 'si' + slug.charAt(0).toUpperCase() + slug.slice(1);
  const icon = simpleIcons[key];
  if (icon?.path) {
    return `<g transform="translate(${x},${y}) scale(${(size / 24).toFixed(4)})"><path d="${icon.path}" fill="${color}"/></g>`;
  }
  const custom = CUSTOM_ICONS[slug.toLowerCase()];
  if (custom) {
    const inner = custom.replace(/currentColor/g, color);
    return `<g transform="translate(${x},${y}) scale(${(size / 24).toFixed(4)})">${inner}</g>`;
  }
  // Clean geometric fallback icon
  return `<g transform="translate(${x},${y}) scale(${(size / 24).toFixed(4)})"><rect x="4" y="4" width="16" height="16" rx="3" fill="none" stroke="${color}" stroke-width="1.8"/><rect x="8.5" y="8.5" width="7" height="7" rx="1.2" fill="${color}"/></g>`;
}

function buildSampleData() {
  const rand = seededRand('ayan-tech2006-sample-v1');
  const today = new Date('2026-12-19T00:00:00Z');
  const start = new Date(today);
  start.setUTCDate(start.getUTCDate() - 364);
  // Align to Sunday
  start.setUTCDate(start.getUTCDate() - start.getUTCDay());

  const weeks = [];
  let cursor = new Date(start);
  let total = 0;

  for (let w = 0; w < 53; w++) {
    const days = [];
    const firstDay = cursor.toISOString().slice(0, 10);
    for (let d = 0; d < 7; d++) {
      if (cursor > today) break;
      const dateStr = cursor.toISOString().slice(0, 10);
      // Plant a realistic sample longest streak of 18 days in autumn
      const inStreak = w >= 39 && w <= 41 && !(w === 41 && d > 3);
      const inRecent = w === 52 || (w === 51 && d >= 3);
      let count = 0;
      if (inStreak) {
        count = 2 + Math.floor(rand() * 7);
      } else if (inRecent) {
        count = 1 + Math.floor(rand() * 5);
      } else if (rand() < 0.44) {
        const r = rand();
        count = r > 0.88 ? 8 + Math.floor(rand() * 6) : r > 0.62 ? 4 + Math.floor(rand() * 4) : 1 + Math.floor(rand() * 3);
      }
      const level = count === 0 ? 0 : count <= 2 ? 1 : count <= 5 ? 2 : count <= 9 ? 3 : 4;
      total += count;
      days.push({ date: dateStr, count, level });
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    if (days.length) weeks.push({ firstDay, days });
  }

  return {
    isSample: true,
    stats: {
      commits: 342,
      prs: 18,
      issues: 11,
      stars: 24,
      repos: 17,
      followers: 12,
    },
    languages: [
      { name: 'TypeScript', bytes: 44 },
      { name: 'JavaScript', bytes: 24 },
      { name: 'HTML', bytes: 14 },
      { name: 'CSS', bytes: 8 },
      { name: 'Kotlin', bytes: 6 },
      { name: 'Python', bytes: 4 },
    ],
    calendar: { total, weeks },
  };
}

function computeStreaks(calendar) {
  const flat = [];
  for (const w of calendar.weeks || []) {
    for (const d of w.days || []) flat.push(d);
  }
  let longestLen = 0;
  let longestStart = '';
  let longestEnd = '';
  let longestDates = new Set();

  let runLen = 0;
  let runStart = '';
  let runDates = [];

  for (const d of flat) {
    if (d.count > 0) {
      if (runLen === 0) runStart = d.date;
      runLen++;
      runDates.push(d.date);
      if (runLen > longestLen) {
        longestLen = runLen;
        longestStart = runStart;
        longestEnd = d.date;
        longestDates = new Set(runDates);
      }
    } else {
      runLen = 0;
      runDates = [];
    }
  }

  // Current streak (count back from last day, allowing today to be 0 if yesterday > 0)
  let curLen = 0;
  let curStart = '';
  let curEnd = '';
  let idx = flat.length - 1;
  if (idx >= 0 && flat[idx].count === 0) idx--;
  if (idx >= 0 && flat[idx].count > 0) {
    curEnd = flat[idx].date;
    while (idx >= 0 && flat[idx].count > 0) {
      curStart = flat[idx].date;
      curLen++;
      idx--;
    }
  }

  return {
    total: calendar.total ?? flat.reduce((s, d) => s + (d.count || 0), 0),
    rangeStart: flat[0]?.date || '',
    rangeEnd: flat[flat.length - 1]?.date || '',
    longest: { len: longestLen, start: longestStart, end: longestEnd, dates: longestDates },
    current: { len: curLen, start: curStart, end: curEnd },
  };
}

async function buildPortraitMatrix(avatarFile, crop) {
  const N = 40;
  const meta = await sharp(avatarFile).metadata();
  const side = Math.min(meta.width, meta.height, Math.round(meta.width * (crop.size ?? 0.71)));
  const left = Math.max(0, Math.min(meta.width - side, Math.round(meta.width * (crop.x ?? 0.17))));
  const top = Math.max(0, Math.min(meta.height - side, Math.round(meta.height * (crop.y ?? 0.05))));

  const { data } = await sharp(avatarFile)
    .extract({ left, top, width: side, height: side })
    .sharpen({ sigma: 1.4 })
    .resize(N, N, { fit: 'cover', kernel: 'lanczos3' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const lum = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) {
    const r = data[i * 3];
    const g = data[i * 3 + 1];
    const b = data[i * 3 + 2];
    lum[i] = 0.45 * r + 0.45 * g + 0.10 * b;
  }

  const inside = [];
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const dx = (x - 20.0) / 15.0;
      const dy = (y - 20.0) / 18.0;
      if (dx * dx + dy * dy <= 1.0) inside.push(lum[y * N + x]);
    }
  }
  inside.sort((a, b) => a - b);
  const pLow = inside[Math.floor(inside.length * 0.04)] ?? 0;
  const pHigh = inside[Math.floor(inside.length * 0.96)] ?? 255;

  const cells = [];
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      let mask = 1;
      if (crop.removeBackground !== false) {
        const nx = (x - 19.8) / 17.5;
        const ny = (y - 20.5) / 19.8;
        const dist = Math.sqrt(nx * nx + ny * ny);
        const shoulder = Math.max(0, (y - 28) / 12) * 0.18;
        const limit = 0.85 + shoulder;
        mask = dist <= limit ? 1 : Math.max(0, 1 - (dist - limit) / 0.24);
      }
      const norm = Math.max(0, Math.min(1, (lum[y * N + x] - pLow) / Math.max(1, pHigh - pLow)));
      cells.push({ x, y, norm, mask });
    }
  }
  return { size: N, cells };
}

// ---------------------------------------------------------------------------
// 5x7 Pixel Font (uppercase A-Z, 0-9, space, dash, dot)
// ---------------------------------------------------------------------------

const PIXEL_FONT = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '0': ['01110', '10011', '10101', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  ' ': ['000', '000', '000', '000', '000', '000', '000'],
};

// ---------------------------------------------------------------------------
// Shared SVG wrapper & card header bar
// ---------------------------------------------------------------------------

function svgDoc({ width, height, title, css, body, colors, fontCss }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title)}">
  <title>${esc(title)}</title>
  <style>
    ${fontCss}
    * { box-sizing: border-box; }
    text { font-family: 'JBMono', ui-monospace, SFMono-Regular, Menlo, monospace; }
    ${css}
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after {
        animation: none !important;
        transition: none !important;
      }
      .rm-show { opacity: 1 !important; transform: none !important; stroke-dashoffset: 0 !important; }
    }
  </style>
  <rect x="0.75" y="0.75" width="${width - 1.5}" height="${height - 1.5}" rx="18" fill="${colors.bg}" stroke="${colors.border}" stroke-width="1.5"/>
  ${body}
</svg>\n`;
}

function cardTopBar({ width, label, rightLabel, colors, sampleBadge = false }) {
  const accent = colors.squares[3];
  const badge = sampleBadge
    ? `<g transform="translate(${width - 140}, 20)">
         <rect width="108" height="22" rx="6" fill="${colors.panel}" stroke="${colors.border}" stroke-width="1"/>
         <text x="54" y="14.5" text-anchor="middle" font-size="10.5" fill="${colors.muted}" letter-spacing="0.3">Sample data</text>
       </g>`
    : '';
  const rightText = rightLabel && !sampleBadge
    ? `<text x="${width - 32}" y="35" text-anchor="end" font-size="12.5" fill="${colors.muted}">${esc(rightLabel)}</text>`
    : '';
  return `
    <g>
      <rect x="30" y="25" width="11" height="11" rx="2.5" fill="${accent}"/>
      <text x="50" y="35.5" font-size="14" font-weight="700" fill="${colors.text}" letter-spacing="0.4">${esc(label)}</text>
      ${rightText}
      ${badge}
      <line x1="30" y1="52" x2="${width - 30}" y2="52" stroke="${colors.border}" stroke-width="1"/>
    </g>`;
}

// ---------------------------------------------------------------------------
// 1. Header Card (1280 x 420)
// ---------------------------------------------------------------------------

async function renderHeader(themeName, colors) {
  const W = 1280;
  const H = 420;
  const isDark = themeName === 'dark';
  const name = (config.headerName || 'AYAN').toUpperCase().slice(0, 8);
  const handle = `@${config.username}`;
  const role = config.role;
  const location = config.location;

  const fontCss = await fontFaceCss(`${handle}${role}${location}git status: shipping`, { needBold: true });

  // Left: 40x40 portrait
  const N = portraitGrid.size;
  const pCell = 7;
  const pGap = 1.6;
  const pSize = N * pCell + (N - 1) * pGap; // 342.4
  const pX0 = 38;
  const pY0 = Math.round((H - pSize) / 2);

  const pRects = [];
  const pShades = colors.portrait;
  const pBuckets = Array.from({ length: pShades.length }, () => []);
  for (const c of portraitGrid.cells) {
    let norm = Math.pow(c.norm, isDark ? 0.92 : 0.95);
    if (!isDark) norm = 1 - norm;
    const masked = norm * c.mask;
    const idx = Math.max(0, Math.min(pShades.length - 1, Math.round(masked * (pShades.length - 1))));
    const rx = (pX0 + c.x * (pCell + pGap)).toFixed(1);
    const ry = (pY0 + c.y * (pCell + pGap)).toFixed(1);
    const wave = Math.min(7, Math.floor((c.x + c.y) / 10));
    pBuckets[idx].push(`<rect class="pw${wave}" x="${rx}" y="${ry}" width="${pCell}" height="${pCell}" rx="1.6"/>`);
  }
  for (let i = 0; i < pShades.length; i++) {
    if (pBuckets[i].length) {
      pRects.push(`<g fill="${pShades[i]}">${pBuckets[i].join('')}</g>`);
    }
  }

  // Right: Name on a contribution grid
  const glyphs = [...name].map((ch) => PIXEL_FONT[ch] || PIXEL_FONT[' ']);
  const textCols = glyphs.reduce((s, g) => s + g[0].length + 1, -1);
  const gridCols = Math.max(31, textCols + 8);
  const gridRows = 9;
  const availW = 796;
  const gGap = 4;
  const gCell = Math.min(21, Math.floor((availW - (gridCols - 1) * gGap) / gridCols));
  const gTotalW = gridCols * gCell + (gridCols - 1) * gGap;
  const gTotalH = gridRows * gCell + (gridRows - 1) * gGap;
  const gX0 = 426 + Math.round((availW - gTotalW) / 2);
  const gY0 = 88;

  const colStart = Math.floor((gridCols - textCols) / 2);
  const rowStart = 1;

  const onSet = new Set();
  let curCol = colStart;
  for (const g of glyphs) {
    const gw = g[0].length;
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < gw; c++) {
        if (g[r][c] === '1') onSet.add(`${curCol + c},${rowStart + r}`);
      }
    }
    curCol += gw + 1;
  }

  const rand = seededRand(`header-name-${config.username}`);
  const gridRects = [];
  const baseFill = colors.squares[0];
  const litFill = isDark ? colors.squares[4] : colors.squares[3];
  const litGlow = isDark ? '#FF9A9D' : '#FF5A5E';

  // Group cells into column waves (0..7) so CSS stays compact and super smooth
  for (let c = 0; c < gridCols; c++) {
    const wave = Math.min(9, Math.floor((c / gridCols) * 10));
    for (let r = 0; r < gridRows; r++) {
      const rx = gX0 + c * (gCell + gGap);
      const ry = gY0 + r * (gCell + gGap);
      const isOn = onSet.has(`${c},${r}`);
      const rLevel = rand();
      const randColor = rLevel > 0.85 ? colors.squares[3] : rLevel > 0.58 ? colors.squares[2] : rLevel > 0.30 ? colors.squares[1] : baseFill;
      if (isOn) {
        gridRects.push(
          `<rect class="ng-on nw${wave} rm-show" x="${rx}" y="${ry}" width="${gCell}" height="${gCell}" rx="4" fill="${litFill}"/>`,
          `<rect class="ng-pre nw${wave}" x="${rx}" y="${ry}" width="${gCell}" height="${gCell}" rx="4" fill="${randColor}" opacity="0"/>`
        );
      } else {
        gridRects.push(
          `<rect class="ng-off" x="${rx}" y="${ry}" width="${gCell}" height="${gCell}" rx="4" fill="${randColor}"/>`
        );
      }
    }
  }

  // Soft diagonal shimmer sweep across the name grid
  const shimmerId = `hdr-shimmer-${themeName}`;
  const clipId = `hdr-clip-${themeName}`;

  const css = `
    @keyframes hdrPortrait {
      0%, 100% { opacity: 1; }
      3% { opacity: 0.14; }
      14%, 88% { opacity: 1; }
      94% { opacity: 0.14; }
    }
    ${Array.from({ length: 8 }, (_, i) => `.pw${i} { animation: hdrPortrait 12s ease-in-out infinite; animation-delay: ${(i * 0.08).toFixed(2)}s; }`).join('\n    ')}

    @keyframes hdrOn {
      0%, 4% { opacity: 0; transform: scale(0.8); }
      14%, 88% { opacity: 1; transform: scale(1); }
      94%, 100% { opacity: 0; transform: scale(0.85); }
    }
    @keyframes hdrPre {
      0%, 2% { opacity: 0.9; }
      12%, 90% { opacity: 0; }
      95%, 100% { opacity: 0.85; }
    }
    @keyframes hdrOff {
      0%, 5% { opacity: 0.85; }
      18%, 88% { opacity: 0.28; }
      95%, 100% { opacity: 0.85; }
    }
    @keyframes hdrSweep {
      0%, 22% { transform: translateX(-260px); opacity: 0; }
      28% { opacity: 0.85; }
      44% { transform: translateX(${gTotalW + 260}px); opacity: 0; }
      100% { transform: translateX(${gTotalW + 260}px); opacity: 0; }
    }
    @keyframes hdrText {
      0%, 8% { opacity: 0; transform: translateY(8px); }
      20%, 88% { opacity: 1; transform: translateY(0); }
      95%, 100% { opacity: 0; transform: translateY(4px); }
    }
    .ng-on { transform-box: fill-box; transform-origin: center; animation: hdrOn 12s ease-out infinite; }
    .ng-pre { animation: hdrPre 12s ease-in-out infinite; }
    .ng-off { animation: hdrOff 12s ease-in-out infinite; opacity: 0.28; }
    ${Array.from({ length: 10 }, (_, i) => `.nw${i} { animation-delay: ${(i * 0.09).toFixed(2)}s; }`).join('\n    ')}
    .hdr-sweep { animation: hdrSweep 12s ease-in-out infinite; opacity: 0; }
    .hdr-meta { animation: hdrText 12s ease-out infinite; }
  `;

  const body = `
    <defs>
      <clipPath id="${clipId}">
        <rect x="${gX0}" y="${gY0}" width="${gTotalW}" height="${gTotalH}" rx="6"/>
      </clipPath>
      <linearGradient id="${shimmerId}" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="${litGlow}" stop-opacity="0"/>
        <stop offset="50%" stop-color="${isDark ? '#FFFFFF' : '#FFD4D4'}" stop-opacity="${isDark ? '0.45' : '0.55'}"/>
        <stop offset="100%" stop-color="${litGlow}" stop-opacity="0"/>
      </linearGradient>
    </defs>

    <!-- Portrait frame -->
    <rect x="${pX0 - 8}" y="${pY0 - 8}" width="${pSize + 16}" height="${pSize + 16}" rx="14" fill="${colors.panel}" stroke="${colors.border}" stroke-width="1"/>
    ${pRects.join('\n    ')}

    <!-- Top meta -->
    <g class="hdr-meta rm-show">
      <rect x="426" y="54" width="10" height="10" rx="2.5" fill="${colors.squares[3]}"/>
      <text x="444" y="63.5" font-size="13.5" font-weight="700" fill="${colors.muted}">${esc(handle)}</text>
      <text x="1222" y="63.5" text-anchor="end" font-size="12.5" fill="${colors.muted}">git status: shipping</text>
    </g>

    <!-- Name pixel grid -->
    <g clip-path="url(#${clipId})">
      ${gridRects.join('\n      ')}
      <rect class="hdr-sweep" x="${gX0}" y="${gY0}" width="180" height="${gTotalH}" fill="url(#${shimmerId})"/>
    </g>

    <!-- Role & Location -->
    <g class="hdr-meta rm-show">
      <text x="426" y="348" font-size="18.5" font-weight="700" fill="${colors.text}">${esc(role)}</text>
      <circle cx="432" cy="378" r="4.5" fill="${colors.squares[3]}"/>
      <text x="445" y="383" font-size="14.5" fill="${colors.muted}">${esc(location)}</text>
    </g>
  `;

  return svgDoc({ width: W, height: H, title: `${config.fullName} — GitHub Header`, css, body, colors, fontCss });
}

// ---------------------------------------------------------------------------
// 2. About Card (git log --graph)
// ---------------------------------------------------------------------------

async function renderAbout(themeName, colors) {
  const entries = config.about || [];
  const rowH = 48;
  const W = 1280;
  const H = 88 + entries.length * rowH + 14;
  const textPool = entries.map((e) => `${shortHash(e.message)} ${e.message} ${e.date}`).join('') + 'about git log --graph (HEAD -> main)';
  const fontCss = await fontFaceCss(textPool, { needBold: true });

  const lineTop = 92;
  const lineBottom = lineTop + (entries.length - 1) * rowH;
  const lineLen = lineBottom - lineTop;

  const rows = entries.map((item, idx) => {
    const cy = lineTop + idx * rowH;
    const hash = shortHash(item.message);
    const isHead = idx === 0;
    const headTag = isHead
      ? `<text x="150" y="${cy + 5}" font-size="13" font-weight="700" fill="${colors.squares[3]}">(HEAD -&gt; main)</text>`
      : '';
    const msgX = isHead ? 264 : 150;
    return `
      <g class="ab-row abr${idx} rm-show">
        <circle cx="48" cy="${cy}" r="${isHead ? 7 : 5.5}" fill="${isHead ? colors.squares[3] : colors.bg}" stroke="${colors.squares[3]}" stroke-width="2.5"/>
        <text x="72" y="${cy + 5}" font-size="13.5" font-weight="700" fill="${colors.muted}">${esc(hash)}</text>
        ${headTag}
        <text x="${msgX}" y="${cy + 5}" font-size="14.5" fill="${colors.text}">${esc(item.message)}</text>
        <text x="${W - 36}" y="${cy + 5}" text-anchor="end" font-size="13" fill="${colors.muted}">${esc(item.date)}</text>
      </g>`;
  });

  const css = `
    @keyframes abLine {
      0%, 2% { stroke-dashoffset: ${lineLen}; }
      24%, 88% { stroke-dashoffset: 0; }
      95%, 100% { stroke-dashoffset: ${lineLen}; }
    }
    @keyframes abRow {
      0%, 4% { opacity: 0; transform: translateX(-10px); }
      14%, 88% { opacity: 1; transform: translateX(0); }
      95%, 100% { opacity: 0; transform: translateX(-6px); }
    }
    .ab-line { stroke-dasharray: ${lineLen}; stroke-dashoffset: 0; animation: abLine 12s ease-out infinite; }
    .ab-row { animation: abRow 12s ease-out infinite; }
    ${entries.map((_, i) => `.abr${i} { animation-delay: ${(i * 0.14).toFixed(2)}s; }`).join('\n    ')}
  `;

  const body = `
    ${cardTopBar({ width: W, label: 'about', rightLabel: 'git log --graph', colors })}
    <line class="ab-line rm-show" x1="48" y1="${lineTop}" x2="48" y2="${lineBottom}" stroke="${colors.squares[3]}" stroke-width="2.5" stroke-linecap="round"/>
    ${rows.join('\n    ')}
  `;

  return svgDoc({ width: W, height: H, title: 'About — git log', css, body, colors, fontCss });
}

// ---------------------------------------------------------------------------
// 3. Stack Card (8 tiles per row, flipping in one by one)
// ---------------------------------------------------------------------------

async function renderStack(themeName, colors) {
  const stack = (config.stack || []).slice(0, 16);
  const cols = 8;
  const rowsCount = Math.ceil(stack.length / cols);
  const W = 1280;
  const tileW = 138;
  const tileH = 104;
  const gapX = 16;
  const gapY = 16;
  const totalW = cols * tileW + (cols - 1) * gapX;
  const x0 = Math.round((W - totalW) / 2);
  const y0 = 76;
  const H = y0 + rowsCount * tileH + (rowsCount - 1) * gapY + 28;

  const textPool = stack.map((s) => s.name).join('') + `stack ls ~/stack | wc -l ${stack.length}`;
  const fontCss = await fontFaceCss(textPool, { needBold: true });

  const tiles = stack.map((item, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const tx = x0 + col * (tileW + gapX);
    const ty = y0 + row * (tileH + gapY);
    const iconColor = themeName === 'dark' ? colors.text : colors.text;
    const accentDot = colors.squares[idx % 2 === 0 ? 3 : 2];
    return `
      <g class="st-tile st${idx} rm-show">
        <rect x="${tx}" y="${ty}" width="${tileW}" height="${tileH}" rx="12" fill="${colors.panel}" stroke="${colors.border}" stroke-width="1.2"/>
        <rect x="${tx + tileW - 18}" y="${ty + 10}" width="8" height="8" rx="2" fill="${accentDot}" opacity="0.85"/>
        ${getIconSvg(item.icon, 36, iconColor, tx + (tileW - 36) / 2, ty + 20)}
        <text x="${tx + tileW / 2}" y="${ty + 80}" text-anchor="middle" font-size="13" font-weight="700" fill="${colors.text}">${esc(item.name)}</text>
      </g>`;
  });

  const css = `
    @keyframes stFlip {
      0%, 2% { opacity: 0; transform: scaleX(0.1) scaleY(0.92); }
      11%, 88% { opacity: 1; transform: scaleX(1) scaleY(1); }
      95%, 100% { opacity: 0; transform: scaleX(0.2); }
    }
    .st-tile { transform-box: fill-box; transform-origin: center; animation: stFlip 12s cubic-bezier(0.22, 1, 0.36, 1) infinite; }
    ${stack.map((_, i) => `.st${i} { animation-delay: ${(i * 0.08).toFixed(2)}s; }`).join('\n    ')}
  `;

  const body = `
    ${cardTopBar({ width: W, label: 'stack', rightLabel: `ls ~/stack | wc -l  ${stack.length}`, colors })}
    ${tiles.join('\n    ')}
  `;

  return svgDoc({ width: W, height: H, title: 'Tech Stack', css, body, colors, fontCss });
}

// ---------------------------------------------------------------------------
// 4. Stats Card (630 x 360 — log-scale stacked block towers)
// ---------------------------------------------------------------------------

async function renderStats(themeName, colors) {
  const W = 630;
  const H = 360;
  const s = ghData.stats || {};
  const metrics = [
    { key: 'commits', label: 'Commits', val: s.commits ?? 0 },
    { key: 'prs', label: 'PRs', val: s.prs ?? 0 },
    { key: 'issues', label: 'Issues', val: s.issues ?? 0 },
    { key: 'stars', label: 'Stars', val: s.stars ?? 0 },
    { key: 'repos', label: 'Repos', val: s.repos ?? 0 },
  ];

  const textPool = metrics.map((m) => `${m.label}${formatNum(m.val)}`).join('') + 'stats Sample data total';
  const fontCss = await fontFaceCss(textPool, { needBold: true });

  const maxLog = Math.max(1, ...metrics.map((m) => Math.log10((m.val || 0) + 1)));
  const maxBlocks = 11;
  const blockW = 70;
  const blockH = 14;
  const blockGap = 4;
  const colGap = 32;
  const totalW = metrics.length * blockW + (metrics.length - 1) * colGap;
  const x0 = Math.round((W - totalW) / 2);
  const baseY = 300;

  const towers = metrics.map((m, ci) => {
    const cx = x0 + ci * (blockW + colGap);
    const ratio = m.val > 0 ? Math.log10(m.val + 1) / maxLog : 0;
    const count = m.val > 0 ? Math.max(1, Math.round(ratio * maxBlocks)) : 0;
    const blocks = [];
    for (let b = 0; b < count; b++) {
      const by = baseY - (b + 1) * blockH - b * blockGap;
      const shadeIdx = Math.min(4, 1 + Math.round((b / Math.max(1, count - 1)) * 2.5));
      const delay = (ci * 0.14 + b * 0.06).toFixed(2);
      blocks.push(
        `<rect class="sb rm-show" style="animation-delay:${delay}s" x="${cx}" y="${by}" width="${blockW}" height="${blockH}" rx="3.5" fill="${colors.squares[shadeIdx]}"/>`
      );
    }
    if (count === 0) {
      blocks.push(
        `<rect x="${cx}" y="${baseY - 6}" width="${blockW}" height="6" rx="2.5" fill="${colors.squares[0]}"/>`
      );
    }
    const topY = count > 0 ? baseY - count * (blockH + blockGap) - 10 : baseY - 16;
    const numDelay = (ci * 0.14 + count * 0.06 + 0.08).toFixed(2);
    return `
      <g>
        ${blocks.join('\n        ')}
        <text class="sn rm-show" style="animation-delay:${numDelay}s" x="${cx + blockW / 2}" y="${topY}" text-anchor="middle" font-size="18" font-weight="700" fill="${colors.text}">${esc(formatNum(m.val))}</text>
        <text x="${cx + blockW / 2}" y="${baseY + 26}" text-anchor="middle" font-size="12.5" fill="${colors.muted}">${esc(m.label)}</text>
      </g>`;
  });

  const css = `
    @keyframes statDrop {
      0%, 2% { opacity: 0; transform: translateY(-28px); }
      10%, 88% { opacity: 1; transform: translateY(0); }
      95%, 100% { opacity: 0; transform: translateY(10px); }
    }
    @keyframes statNum {
      0%, 4% { opacity: 0; transform: translateY(6px); }
      14%, 88% { opacity: 1; transform: translateY(0); }
      95%, 100% { opacity: 0; }
    }
    .sb { animation: statDrop 12s cubic-bezier(0.22, 1, 0.36, 1) infinite; }
    .sn { animation: statNum 12s ease-out infinite; }
  `;

  const body = `
    ${cardTopBar({ width: W, label: 'stats', rightLabel: 'log scale', colors, sampleBadge: isSample })}
    <line x1="36" y1="${baseY + 2}" x2="${W - 36}" y2="${baseY + 2}" stroke="${colors.border}" stroke-width="1"/>
    ${towers.join('\n    ')}
  `;

  return svgDoc({ width: W, height: H, title: 'GitHub Stats', css, body, colors, fontCss });
}

// ---------------------------------------------------------------------------
// 5. Languages Card (630 x 360 — 10x10 waffle grid, 1 square = 1%)
// ---------------------------------------------------------------------------

async function renderLanguages(themeName, colors) {
  const W = 630;
  const H = 360;
  const rawLangs = (ghData.languages || []).filter((l) => l.bytes > 0);
  const totalBytes = rawLangs.reduce((s, l) => s + l.bytes, 0) || 1;
  const top = rawLangs.slice(0, 5);
  const othersBytes = rawLangs.slice(5).reduce((s, l) => s + l.bytes, 0);
  if (othersBytes > 0) top.push({ name: 'Other', bytes: othersBytes });

  // Largest-remainder rounding to sum strictly to 100 squares
  const exact = top.map((l) => ({ name: l.name, val: (l.bytes / totalBytes) * 100 }));
  const floored = exact.map((e) => ({ name: e.name, pct: Math.floor(e.val), rem: e.val - Math.floor(e.val) }));
  let left = 100 - floored.reduce((s, e) => s + e.pct, 0);
  const byRem = [...floored].sort((a, b) => b.rem - a.rem);
  for (let i = 0; i < left && i < byRem.length; i++) byRem[i].pct++;
  const items = floored.filter((e) => e.pct > 0);

  const textPool = items.map((l) => `${l.name}${l.pct}%`).join('') + 'languages Sample data';
  const fontCss = await fontFaceCss(textPool, { needBold: true });

  const palette = colors.langPalette;
  const squareColors = [];
  items.forEach((item, idx) => {
    const col = palette[idx % palette.length];
    for (let k = 0; k < item.pct; k++) squareColors.push(col);
  });
  while (squareColors.length < 100) squareColors.push(colors.squares[0]);

  const cell = 21;
  const gap = 4;
  const x0 = 40;
  const y0 = 78;

  const squares = [];
  for (let i = 0; i < 100; i++) {
    const r = Math.floor(i / 10);
    const c = i % 10;
    const rx = x0 + c * (cell + gap);
    const ry = y0 + r * (cell + gap);
    const wave = Math.min(18, r + c);
    squares.push(
      `<rect class="lg-sq lgw${wave} rm-show" x="${rx}" y="${ry}" width="${cell}" height="${cell}" rx="4" fill="${squareColors[i]}"/>`
    );
  }

  const legend = items.map((item, idx) => {
    const ly = 96 + idx * 38;
    const col = palette[idx % palette.length];
    return `
      <g class="lg-row lgr${idx} rm-show">
        <rect x="336" y="${ly - 12}" width="14" height="14" rx="3.5" fill="${col}"/>
        <text x="360" y="${ly}" font-size="14.5" font-weight="700" fill="${colors.text}">${esc(item.name)}</text>
        <text x="${W - 40}" y="${ly}" text-anchor="end" font-size="14.5" fill="${colors.muted}">${item.pct}%</text>
      </g>`;
  });

  const css = `
    @keyframes lgPop {
      0%, 2% { opacity: 0.1; transform: scale(0.45); }
      10%, 88% { opacity: 1; transform: scale(1); }
      95%, 100% { opacity: 0.1; transform: scale(0.5); }
    }
    @keyframes lgLeg {
      0%, 6% { opacity: 0; transform: translateX(8px); }
      16%, 88% { opacity: 1; transform: translateX(0); }
      95%, 100% { opacity: 0; }
    }
    .lg-sq { transform-box: fill-box; transform-origin: center; animation: lgPop 12s cubic-bezier(0.22, 1, 0.36, 1) infinite; }
    ${Array.from({ length: 19 }, (_, i) => `.lgw${i} { animation-delay: ${(i * 0.055).toFixed(2)}s; }`).join('\n    ')}
    .lg-row { animation: lgLeg 12s ease-out infinite; }
    ${items.map((_, i) => `.lgr${i} { animation-delay: ${(0.25 + i * 0.1).toFixed(2)}s; }`).join('\n    ')}
  `;

  const body = `
    ${cardTopBar({ width: W, label: 'languages', rightLabel: '1 square = 1%', colors, sampleBadge: isSample })}
    ${squares.join('\n    ')}
    ${legend.join('\n    ')}
  `;

  return svgDoc({ width: W, height: H, title: 'Languages Breakdown', css, body, colors, fontCss });
}

// ---------------------------------------------------------------------------
// 6. Streak Card (1280 x 330 — full-year graph + streak stats)
// ---------------------------------------------------------------------------

async function renderStreak(themeName, colors) {
  const W = 1280;
  const H = 328;
  const cal = ghData.calendar || { total: 0, weeks: [] };
  const streak = computeStreaks(cal);

  const months = [];
  let lastMonth = -1;
  cal.weeks.forEach((w, wi) => {
    const first = w.days?.[0]?.date || w.firstDay;
    if (!first) return;
    const d = new Date(first + 'T00:00:00Z');
    const m = d.getUTCMonth();
    if (m !== lastMonth) {
      lastMonth = m;
      months.push({ wi, label: d.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }) });
    }
  });

  const textPool = `${months.map((m) => m.label).join('')} streak contributions Sample data Total Current Longest days ${streak.total} ${streak.longest.len} ${streak.current.len} ${formatShortDate(streak.longest.start)} ${formatShortDate(streak.longest.end)} ${formatShortDate(streak.current.start)} ${formatShortDate(streak.current.end)} ${formatMonthYear(streak.rangeStart)} ${formatMonthYear(streak.rangeEnd)}`;
  const fontCss = await fontFaceCss(textPool, { needBold: true });

  const cell = 12.2;
  const gap = 3.2;
  const x0 = 36;
  const y0 = 104;

  const monthLabels = months.map((m) => {
    const mx = x0 + m.wi * (cell + gap);
    return `<text x="${mx.toFixed(1)}" y="${y0 - 12}" font-size="11.5" fill="${colors.muted}">${esc(m.label)}</text>`;
  });

  const squares = [];
  const streakHighlight = [];
  const orderedStreak = [];
  cal.weeks.forEach((w, wi) => {
    (w.days || []).forEach((d, di) => {
      const rx = (x0 + wi * (cell + gap)).toFixed(1);
      const ry = (y0 + di * (cell + gap)).toFixed(1);
      const fill = colors.squares[Math.max(0, Math.min(4, d.level || 0))];
      const wave = Math.min(12, Math.floor(wi / 4.5));
      squares.push(`<rect class="sk-sq skw${wave} rm-show" x="${rx}" y="${ry}" width="${cell}" height="${cell}" rx="2.8" fill="${fill}"/>`);
      if (streak.longest.dates.has(d.date)) {
        orderedStreak.push({ rx, ry });
      }
    });
  });

  const hiColor = themeName === 'dark' ? '#FF5A5E' : '#9A0B10';
  const hiStroke = themeName === 'dark' ? '#FFFFFF' : '#1E0B0C';
  orderedStreak.forEach((pt, idx) => {
    const delay = (0.95 + idx * 0.08).toFixed(2);
    streakHighlight.push(
      `<rect class="sk-hi rm-show" style="animation-delay:${delay}s" x="${pt.rx}" y="${pt.ry}" width="${cell}" height="${cell}" rx="2.8" fill="${hiColor}" stroke="${hiStroke}" stroke-width="1.2"/>`
    );
  });

  // Right side summary panel
  const px = 884;
  const pw = 360;
  const statBox = (y, label, val, sub, accent = false) => `
    <g class="sk-box rm-show">
      <rect x="${px}" y="${y}" width="${pw}" height="68" rx="12" fill="${colors.panel}" stroke="${accent ? colors.squares[3] : colors.border}" stroke-width="${accent ? 1.8 : 1.2}"/>
      <text x="${px + 20}" y="${y + 28}" font-size="12" fill="${colors.muted}">${esc(label)}</text>
      <text x="${px + 20}" y="${y + 52}" font-size="22" font-weight="700" fill="${accent ? colors.squares[3] : colors.text}">${esc(val)}</text>
      <text x="${px + pw - 20}" y="${y + 42}" text-anchor="end" font-size="12" fill="${colors.muted}">${esc(sub)}</text>
    </g>`;

  const totalRange = `${formatMonthYear(streak.rangeStart)} – ${formatMonthYear(streak.rangeEnd)}`;
  const curRange = streak.current.len > 0
    ? `${formatShortDate(streak.current.start)} – ${formatShortDate(streak.current.end)}`
    : 'No active streak';
  const longRange = streak.longest.len > 0
    ? `${formatShortDate(streak.longest.start)} – ${formatShortDate(streak.longest.end)}`
    : '—';

  const css = `
    @keyframes skBase {
      0%, 2% { opacity: 0; transform: scale(0.6); }
      10%, 88% { opacity: 1; transform: scale(1); }
      95%, 100% { opacity: 0; }
    }
    @keyframes skHi {
      0%, 5% { opacity: 0; transform: scale(0.5); }
      12%, 86% { opacity: 1; transform: scale(1); }
      93%, 100% { opacity: 0; }
    }
    @keyframes skBox {
      0%, 6% { opacity: 0; transform: translateY(8px); }
      18%, 88% { opacity: 1; transform: translateY(0); }
      95%, 100% { opacity: 0; }
    }
    .sk-sq { transform-box: fill-box; transform-origin: center; animation: skBase 12s ease-out infinite; }
    ${Array.from({ length: 13 }, (_, i) => `.skw${i} { animation-delay: ${(i * 0.05).toFixed(2)}s; }`).join('\n    ')}
    .sk-hi { transform-box: fill-box; transform-origin: center; animation: skHi 12s cubic-bezier(0.22, 1, 0.36, 1) infinite; }
    .sk-box { animation: skBox 12s ease-out infinite; }
  `;

  const body = `
    ${cardTopBar({ width: W, label: 'streak', rightLabel: 'last 52 weeks', colors, sampleBadge: isSample })}
    ${monthLabels.join('\n    ')}
    ${squares.join('\n    ')}
    ${streakHighlight.join('\n    ')}
    <text x="${x0}" y="${y0 + 7 * (cell + gap) + 36}" font-size="12" fill="${colors.muted}">Less</text>
    ${colors.squares.map((c, i) => `<rect x="${x0 + 38 + i * 16}" y="${y0 + 7 * (cell + gap) + 26}" width="12" height="12" rx="2.5" fill="${c}"/>`).join('')}
    <text x="${x0 + 124}" y="${y0 + 7 * (cell + gap) + 36}" font-size="12" fill="${colors.muted}">More</text>
    <rect x="${x0 + 186}" y="${y0 + 7 * (cell + gap) + 26}" width="12" height="12" rx="2.5" fill="${hiColor}" stroke="${hiStroke}" stroke-width="1"/>
    <text x="${x0 + 206}" y="${y0 + 7 * (cell + gap) + 36}" font-size="12" fill="${colors.muted}">Longest streak</text>

    ${statBox(74, 'Total contributions', `${formatNum(streak.total)}`, totalRange, false)}
    ${statBox(154, 'Longest streak', `${streak.longest.len} days`, longRange, true)}
    ${statBox(234, 'Current streak', `${streak.current.len} days`, curRange, false)}
  `;

  return svgDoc({ width: W, height: H, title: 'Contribution Streak', css, body, colors, fontCss });
}

// ---------------------------------------------------------------------------
// 7. Projects Heading + 4 Project Cards
// ---------------------------------------------------------------------------

async function renderProjectsHeading(themeName, colors) {
  const W = 1280;
  const H = 64;
  const fontCss = await fontFaceCss('projects ls ~/repos --featured', { needBold: true });
  const body = `
    <rect x="30" y="26.5" width="11" height="11" rx="2.5" fill="${colors.squares[3]}"/>
    <text x="50" y="37" font-size="15" font-weight="700" fill="${colors.text}" letter-spacing="0.4">projects</text>
    <text x="${W - 32}" y="37" text-anchor="end" font-size="12.5" fill="${colors.muted}">ls ~/repos --featured</text>
  `;
  return svgDoc({ width: W, height: H, title: 'Featured Projects', css: '', body, colors, fontCss });
}

async function renderProjectCard(proj, idx, themeName, colors) {
  const W = 630;
  const H = 204;
  const lines = wrapText(proj.description, 52, 2);
  const tags = (proj.tags || []).slice(0, 3);
  const textPool = `${proj.name} ${lines.join(' ')} ${proj.language} ${tags.join(' ')} ↗`;
  const fontCss = await fontFaceCss(textPool, { needBold: true });

  // Corner 3x3 decorative square pulse
  const deco = [];
  const rand = seededRand(`proj-${proj.name}`);
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 4; c++) {
      const lv = rand() > 0.65 ? 3 : rand() > 0.35 ? 2 : 1;
      deco.push(`<rect class="pj-sq rm-show" style="animation-delay:${(idx * 0.1 + (r + c) * 0.08).toFixed(2)}s" x="${W - 86 + c * 14}" y="${24 + r * 14}" width="10" height="10" rx="2.5" fill="${colors.squares[lv]}"/>`);
    }
  }

  let tagX = W - 28;
  const tagNodes = [];
  for (const tag of [...tags].reverse()) {
    const tw = Math.max(54, tag.length * 7.8 + 20);
    tagX -= tw;
    tagNodes.push(`
      <g>
        <rect x="${tagX}" y="150" width="${tw}" height="26" rx="7" fill="${colors.panel}" stroke="${colors.border}" stroke-width="1"/>
        <text x="${tagX + tw / 2}" y="167" text-anchor="middle" font-size="11.5" fill="${colors.muted}">${esc(tag)}</text>
      </g>`);
    tagX -= 8;
  }

  const css = `
    @keyframes pjSq {
      0%, 4% { opacity: 0.15; transform: scale(0.6); }
      14%, 88% { opacity: 1; transform: scale(1); }
      95%, 100% { opacity: 0.15; }
    }
    @keyframes pjText {
      0%, 4% { opacity: 0; transform: translateY(6px); }
      16%, 88% { opacity: 1; transform: translateY(0); }
      95%, 100% { opacity: 0; }
    }
    .pj-sq { transform-box: fill-box; transform-origin: center; animation: pjSq 12s ease-out infinite; }
    .pj-body { animation: pjText 12s ease-out infinite; animation-delay: ${(idx * 0.08).toFixed(2)}s; }
  `;

  const body = `
    ${deco.join('\n    ')}
    <g class="pj-body rm-show">
      ${getIconSvg('repo', 20, colors.squares[3], 28, 28)}
      <text x="56" y="44" font-size="18" font-weight="700" fill="${colors.text}">${esc(proj.name)}</text>
      ${lines.map((l, li) => `<text x="28" y="${84 + li * 25}" font-size="14" fill="${colors.muted}">${esc(l)}</text>`).join('\n      ')}
      <line x1="28" y1="134" x2="${W - 28}" y2="134" stroke="${colors.border}" stroke-width="1"/>
      <circle cx="35" cy="163" r="5" fill="${colors.squares[3]}"/>
      <text x="48" y="167.5" font-size="13" font-weight="700" fill="${colors.text}">${esc(proj.language)}</text>
      ${tagNodes.join('')}
    </g>
  `;

  return svgDoc({ width: W, height: H, title: `${proj.name} project card`, css, body, colors, fontCss });
}

// ---------------------------------------------------------------------------
// 8. Link Cards (300 x 84 — 23% width clickable buttons)
// ---------------------------------------------------------------------------

async function renderLinkCard(link, idx, themeName, colors) {
  const W = 300;
  const H = 84;
  const textPool = `${link.label} ${link.handle}`;
  const fontCss = await fontFaceCss(textPool, { needBold: true });

  const css = `
    @keyframes lkIn {
      0%, 2% { opacity: 0.25; transform: translateY(4px); }
      12%, 88% { opacity: 1; transform: translateY(0); }
      95%, 100% { opacity: 0.25; }
    }
    .lk-g { animation: lkIn 12s ease-out infinite; animation-delay: ${(idx * 0.1).toFixed(2)}s; }
  `;

  const body = `
    <g class="lk-g rm-show">
      <rect x="18" y="18" width="48" height="48" rx="12" fill="${colors.panel}" stroke="${colors.border}" stroke-width="1"/>
      ${getIconSvg(link.icon, 24, colors.squares[3], 30, 30)}
      <text x="80" y="38" font-size="15.5" font-weight="700" fill="${colors.text}">${esc(link.label)}</text>
      <text x="80" y="58" font-size="12" fill="${colors.muted}">${esc(link.handle)}</text>
    </g>
  `;

  return svgDoc({ width: W, height: H, title: `${link.label} link`, css, body, colors, fontCss });
}

// ---------------------------------------------------------------------------
// 9. Footer Card (1280 x 118 — git push origin main progress bar)
// ---------------------------------------------------------------------------

async function renderFooter(themeName, colors) {
  const W = 1280;
  const H = 118;
  const fontCss = await fontFaceCss('$ git push origin main Everything up-to-date ✓', { needBold: true });

  const count = 48;
  const cell = 18;
  const gap = 7;
  const barW = count * cell + (count - 1) * gap;
  const x0 = Math.round((W - barW) / 2);
  const y0 = 56;

  const squares = [];
  for (let i = 0; i < count; i++) {
    const shade = i > count - 6 ? colors.squares[4] : i > count - 16 ? colors.squares[3] : colors.squares[2];
    const rx = x0 + i * (cell + gap);
    const delay = (0.2 + i * 0.045).toFixed(2);
    squares.push(`<rect x="${rx}" y="${y0}" width="${cell}" height="${cell}" rx="4" fill="${colors.squares[0]}"/>`);
    squares.push(`<rect class="ft-sq rm-show" style="animation-delay:${delay}s" x="${rx}" y="${y0}" width="${cell}" height="${cell}" rx="4" fill="${shade}"/>`);
  }

  const css = `
    @keyframes ftFill {
      0%, 2% { opacity: 0; transform: scale(0.5); }
      7%, 88% { opacity: 1; transform: scale(1); }
      95%, 100% { opacity: 0; }
    }
    @keyframes ftDone {
      0%, 19% { opacity: 0; transform: translateX(-6px); }
      26%, 88% { opacity: 1; transform: translateX(0); }
      95%, 100% { opacity: 0; }
    }
    .ft-sq { transform-box: fill-box; transform-origin: center; animation: ftFill 12s ease-out infinite; }
    .ft-done { animation: ftDone 12s ease-out infinite; }
  `;

  const body = `
    <text x="${x0}" y="38" font-size="14" font-weight="700" fill="${colors.squares[3]}">$</text>
    <text x="${x0 + 18}" y="38" font-size="14" fill="${colors.text}">git push origin main</text>
    <text class="ft-done rm-show" x="${x0 + barW}" y="38" text-anchor="end" font-size="13.5" font-weight="700" fill="${colors.squares[3]}">Everything up-to-date</text>
    ${squares.join('\n    ')}
    <text x="${x0}" y="98" font-size="11.5" fill="${colors.muted}">${esc(`github.com/${config.username}`)}</text>
    <text x="${x0 + barW}" y="98" text-anchor="end" font-size="11.5" fill="${colors.muted}">auto-updated daily via GitHub Actions</text>
  `;

  return svgDoc({ width: W, height: H, title: 'git push origin main', css, body, colors, fontCss });
}

// ---------------------------------------------------------------------------
// Generate all light & dark SVGs + README.md
// ---------------------------------------------------------------------------

const outputs = [];
for (const themeName of ['light', 'dark']) {
  const colors = config.theme[themeName];
  const writeCard = async (file, content) => {
    await fs.writeFile(path.join(cardsDir, file), content, 'utf8');
    outputs.push(file);
  };

  await writeCard(`header-${themeName}.svg`, await renderHeader(themeName, colors));
  await writeCard(`about-${themeName}.svg`, await renderAbout(themeName, colors));
  await writeCard(`stack-${themeName}.svg`, await renderStack(themeName, colors));
  await writeCard(`stats-${themeName}.svg`, await renderStats(themeName, colors));
  await writeCard(`languages-${themeName}.svg`, await renderLanguages(themeName, colors));
  await writeCard(`streak-${themeName}.svg`, await renderStreak(themeName, colors));
  await writeCard(`projects-heading-${themeName}.svg`, await renderProjectsHeading(themeName, colors));

  const projects = (config.projects || []).slice(0, 4);
  for (let i = 0; i < projects.length; i++) {
    await writeCard(`project-${i + 1}-${themeName}.svg`, await renderProjectCard(projects[i], i, themeName, colors));
  }

  const links = (config.links || []).slice(0, 4);
  for (let i = 0; i < links.length; i++) {
    await writeCard(`link-${i + 1}-${themeName}.svg`, await renderLinkCard(links[i], i, themeName, colors));
  }

  await writeCard(`footer-${themeName}.svg`, await renderFooter(themeName, colors));
}

function pic(base, alt, width) {
  return `<picture>
  <source media="(prefers-color-scheme: dark)" srcset="profile/cards/${base}-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="profile/cards/${base}-light.svg">
  <img alt="${esc(alt)}" src="profile/cards/${base}-light.svg" width="${width}">
</picture>`;
}

const projects = (config.projects || []).slice(0, 4);
const links = (config.links || []).slice(0, 4);

const readme = `<div align="center">

${pic('header', `${config.fullName} — ${config.role}`, '100%')}

${pic('about', `About ${config.fullName} — git log`, '100%')}

${pic('stack', 'Tech stack', '100%')}

${pic('stats', 'GitHub stats', '49%')}
${pic('languages', 'Most used languages', '49%')}

${pic('streak', 'GitHub contribution streak', '100%')}

${pic('projects-heading', 'Featured projects', '100%')}

<a href="${projects[0]?.url}">${pic('project-1', `${projects[0]?.name} — ${projects[0]?.description}`, '49%')}</a>
<a href="${projects[1]?.url}">${pic('project-2', `${projects[1]?.name} — ${projects[1]?.description}`, '49%')}</a>

<a href="${projects[2]?.url}">${pic('project-3', `${projects[2]?.name} — ${projects[2]?.description}`, '49%')}</a>
<a href="${projects[3]?.url}">${pic('project-4', `${projects[3]?.name} — ${projects[3]?.description}`, '49%')}</a>

${links.map((l, i) => `<a href="${l.url}">${pic(`link-${i + 1}`, `${l.label} — ${l.handle}`, '23%')}</a>`).join('\n')}

${pic('footer', 'git push origin main — Everything up-to-date', '100%')}

</div>
`;

await fs.writeFile(path.join(rootDir, 'README.md'), readme, 'utf8');
console.log(`Rendered ${outputs.length} SVG cards into profile/cards/ and updated README.md (sampleData=${isSample}).`);
