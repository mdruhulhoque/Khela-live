// Khela Live (খেলা লাইভ) — standalone server.
// Node.js + Express, JSON-file database (data/db.json). No external DB account needed.
//
// SECURITY — read this before deploying:
// * The admin PIN is NEVER stored here. Only its SHA-256 hash is kept, in the
//   environment variable ADMIN_PIN_HASH (see .env.example and README-BN.md).
// * Admin tokens are HMAC-signed on the server and expire after 12 hours.
// * The PIN digits must never be written into any file, commit, screenshot or chat.

const crypto = require('crypto');
const express = require('express');
const fs = require('fs');
const path = require('path');

// Tiny .env loader (no extra dependency): reads .env in this folder, if present,
// and fills process.env for keys not already set. On Render, set the same
// variables in the dashboard instead — they take priority over .env.
try {
  const envPath = path.join(__dirname, '.env');
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
      if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].trim();
    }
  }
} catch (e) { console.warn('[khela-live] .env পড়া যায়নি:', e.message); }

const app = express();
const PORT = process.env.PORT || 3000;
// DB location: normal layout is data/db.json. If the files were uploaded
// flat to the repo root (no data/ folder — common on a phone), use db.json
// at the root instead. Same for public/ below.
const DB_PATH = fs.existsSync(path.join(__dirname, 'data', 'db.json'))
  ? path.join(__dirname, 'data', 'db.json')
  : path.join(__dirname, 'db.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
const PUBLIC_FLAT = !fs.existsSync(path.join(PUBLIC_DIR, 'index.html'));
const INDEX_PATH = PUBLIC_FLAT
  ? path.join(__dirname, 'index.html')
  : path.join(PUBLIC_DIR, 'index.html');
const ADMIN_PIN_HASH = (process.env.ADMIN_PIN_HASH || '').trim().toLowerCase();
const TOKEN_SECRET = process.env.ADMIN_TOKEN_SECRET || crypto.randomBytes(32).toString('hex');
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;

if (!ADMIN_PIN_HASH) {
  console.warn('[khela-live] WARNING: ADMIN_PIN_HASH is not set. Admin login is disabled until you set it (see README-BN.md).');
}
if (!process.env.ADMIN_TOKEN_SECRET) {
  console.warn('[khela-live] WARNING: ADMIN_TOKEN_SECRET is not set. A random one is used for this run only; admin sessions will end if the server restarts. Set a fixed secret in production.');
}

app.use(express.json({ limit: '100kb' }));
if (PUBLIC_FLAT) {
  // Flat layout: serve only the three public files from the repo root.
  app.get('/', (req, res) => res.sendFile(INDEX_PATH));
  app.get('/app.js', (req, res) => res.sendFile(path.join(__dirname, 'app.js')));
  app.get('/style.css', (req, res) => res.sendFile(path.join(__dirname, 'style.css')));
} else {
  app.use(express.static(PUBLIC_DIR));
}

// ---------- database ----------
function defaultDb() {
  // Fallback seed if data/db.json is ever missing. Categories + the 54 channels
  // (all urls null — no invented links). Matches and links start empty.
  return {
    categories: [
      { id: 1, name: 'ফুটবল', icon: 'football', sortOrder: 1 },
      { id: 2, name: 'ক্রিকেট', icon: 'cricket', sortOrder: 2 },
      { id: 3, name: 'বাস্কেটবল', icon: 'basketball', sortOrder: 3 },
      { id: 4, name: 'মোটরস্পোর্ট', icon: 'motorsport', sortOrder: 4 },
      { id: 5, name: 'বক্সিং', icon: 'boxing', sortOrder: 5 },
    ],
    matches: [],
    links: [],
    channels: [],
  };
}
let db;
try {
  db = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
} catch (e) {
  db = defaultDb();
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2));
}
function saveDb() {
  const tmp = DB_PATH + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_PATH);
}
function nextId(list) { return list.reduce((m, x) => Math.max(m, x.id || 0), 0) + 1; }
function sha256(s) { return crypto.createHash('sha256').update(String(s)).digest('hex'); }

// ---------- admin auth ----------
function makeToken() {
  const payload = Buffer.from(JSON.stringify({ exp: Date.now() + TOKEN_TTL_MS })).toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(payload).digest('base64url');
  return payload + '.' + sig;
}
function verifyToken(token) {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expect = crypto.createHmac('sha256', TOKEN_SECRET).update(payload).digest('base64url');
  const a = Buffer.from(sig), b = Buffer.from(expect);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return data.exp > Date.now();
  } catch { return false; }
}
function requireAdmin(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!verifyToken(token)) return res.status(401).json({ ok: false, error: 'অ্যাডমিন লগইন লাগবে।' });
  next();
}
function cleanUrl(u) {
  if (u === null || u === undefined || u === '') return null;
  const s = String(u).trim();
  if (!/^https:\/\//i.test(s)) throw new Error('লিংক https:// দিয়ে শুরু হতে হবে।');
  return s;
}

// ---------- public API ----------
app.get('/api/board', (req, res) => {
  res.json({
    ok: true,
    categories: [...db.categories].sort((a, b) => a.sortOrder - b.sortOrder),
    matches: [...db.matches].sort((a, b) => (a.status === 'live' ? 0 : 1) - (b.status === 'live' ? 0 : 1) || String(a.startTime || '').localeCompare(String(b.startTime || ''))),
    links: db.links,
    channels: [...db.channels].sort((a, b) => a.sortOrder - b.sortOrder),
  });
});
app.get('/api/health', (req, res) => res.json({ ok: true, adminConfigured: Boolean(ADMIN_PIN_HASH) }));

// ---------- admin login ----------
app.post('/api/admin/login', (req, res) => {
  if (!ADMIN_PIN_HASH) return res.status(503).json({ ok: false, error: 'অ্যাডমিন পিন এখনো সেট করা হয়নি।' });
  const pin = String(req.body && req.body.pin ? req.body.pin : '');
  const given = sha256(pin);
  const a = Buffer.from(given), b = Buffer.from(ADMIN_PIN_HASH);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ ok: false, error: 'ভুল পিন। আবার চেষ্টা করুন।' });
  }
  res.json({ ok: true, token: makeToken(), expiresInHours: 12 });
});

// ---------- admin CRUD: matches ----------
app.post('/api/matches', requireAdmin, (req, res) => {
  try {
    const b = req.body || {};
    if (!b.team1 || !b.team2 || !b.categoryId) return res.status(400).json({ ok: false, error: 'দুই দল আর ক্যাটাগরি লাগবে।' });
    const m = {
      id: nextId(db.matches),
      categoryId: Number(b.categoryId),
      team1: String(b.team1).slice(0, 80),
      team2: String(b.team2).slice(0, 80),
      score1: b.score1 === undefined || b.score1 === '' ? null : String(b.score1).slice(0, 20),
      score2: b.score2 === undefined || b.score2 === '' ? null : String(b.score2).slice(0, 20),
      status: ['live', 'upcoming', 'finished'].includes(b.status) ? b.status : 'upcoming',
      detail: String(b.detail || '').slice(0, 80),
      league: String(b.league || '').slice(0, 80),
      venue: String(b.venue || '').slice(0, 80),
      startTime: String(b.startTime || '').slice(0, 40),
    };
    db.matches.push(m); saveDb();
    res.json({ ok: true, match: m });
  } catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});
app.put('/api/matches/:id', requireAdmin, (req, res) => {
  const m = db.matches.find(x => x.id === Number(req.params.id));
  if (!m) return res.status(404).json({ ok: false, error: 'ম্যাচ পাওয়া যায়নি।' });
  const b = req.body || {};
  for (const k of ['team1', 'team2', 'score1', 'score2', 'status', 'detail', 'league', 'venue', 'startTime']) {
    if (b[k] !== undefined) m[k] = b[k] === '' ? null : String(b[k]).slice(0, 80);
  }
  if (b.categoryId !== undefined) m.categoryId = Number(b.categoryId);
  saveDb(); res.json({ ok: true, match: m });
});
app.post('/api/matches/:id/increment', requireAdmin, (req, res) => {
  const m = db.matches.find(x => x.id === Number(req.params.id));
  if (!m) return res.status(404).json({ ok: false, error: 'ম্যাচ পাওয়া যায়নি।' });
  const side = req.body && req.body.side === 'team2' ? 'score2' : 'score1';
  const cur = parseInt(m[side], 10);
  if (Number.isNaN(cur)) return res.status(400).json({ ok: false, error: 'এই স্কোরে +১ হবে না — সংখ্যা হলে (যেমন ২) +১ হবে, ২৫০/৭-এর মতো স্কোর এডিট করে লিখতে হবে।' });
  m[side] = String(cur + 1); saveDb(); res.json({ ok: true, match: m });
});
app.delete('/api/matches/:id', requireAdmin, (req, res) => {
  const i = db.matches.findIndex(x => x.id === Number(req.params.id));
  if (i < 0) return res.status(404).json({ ok: false, error: 'ম্যাচ পাওয়া যায়নি।' });
  db.matches.splice(i, 1); saveDb(); res.json({ ok: true });
});

// ---------- admin CRUD: categories ----------
app.post('/api/categories', requireAdmin, (req, res) => {
  const b = req.body || {};
  if (!b.name) return res.status(400).json({ ok: false, error: 'ক্যাটাগরির নাম লাগবে।' });
  const c = { id: nextId(db.categories), name: String(b.name).slice(0, 40), icon: String(b.icon || 'football').slice(0, 20), sortOrder: db.categories.length + 1 };
  db.categories.push(c); saveDb(); res.json({ ok: true, category: c });
});
app.put('/api/categories/:id', requireAdmin, (req, res) => {
  const c = db.categories.find(x => x.id === Number(req.params.id));
  if (!c) return res.status(404).json({ ok: false, error: 'ক্যাটাগরি পাওয়া যায়নি।' });
  if (req.body.name) c.name = String(req.body.name).slice(0, 40);
  if (req.body.icon) c.icon = String(req.body.icon).slice(0, 20);
  saveDb(); res.json({ ok: true, category: c });
});
app.delete('/api/categories/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (db.matches.some(m => m.categoryId === id) || db.links.some(l => l.categoryId === id)) {
    return res.status(400).json({ ok: false, error: 'এই ক্যাটাগরিতে ম্যাচ বা লিংক আছে, আগে সেগুলো মুছুন।' });
  }
  const i = db.categories.findIndex(x => x.id === id);
  if (i < 0) return res.status(404).json({ ok: false, error: 'ক্যাটাগরি পাওয়া যায়নি।' });
  db.categories.splice(i, 1); saveDb(); res.json({ ok: true });
});

// ---------- admin CRUD: links ----------
app.post('/api/links', requireAdmin, (req, res) => {
  try {
    const b = req.body || {};
    if (!b.title || !b.url) return res.status(400).json({ ok: false, error: 'নাম আর লিংক লাগবে।' });
    const l = { id: nextId(db.links), title: String(b.title).slice(0, 80), url: cleanUrl(b.url), categoryId: b.categoryId ? Number(b.categoryId) : null, note: String(b.note || '').slice(0, 120) };
    db.links.push(l); saveDb(); res.json({ ok: true, link: l });
  } catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});
app.put('/api/links/:id', requireAdmin, (req, res) => {
  try {
    const l = db.links.find(x => x.id === Number(req.params.id));
    if (!l) return res.status(404).json({ ok: false, error: 'লিংক পাওয়া যায়নি।' });
    const b = req.body || {};
    if (b.title) l.title = String(b.title).slice(0, 80);
    if (b.url !== undefined) l.url = cleanUrl(b.url);
    if (b.note !== undefined) l.note = String(b.note).slice(0, 120);
    if (b.categoryId !== undefined) l.categoryId = b.categoryId ? Number(b.categoryId) : null;
    saveDb(); res.json({ ok: true, link: l });
  } catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});
app.delete('/api/links/:id', requireAdmin, (req, res) => {
  const i = db.links.findIndex(x => x.id === Number(req.params.id));
  if (i < 0) return res.status(404).json({ ok: false, error: 'লিংক পাওয়া যায়নি।' });
  db.links.splice(i, 1); saveDb(); res.json({ ok: true });
});

// ---------- admin CRUD: channels ----------
const COUNTRIES = ['bangladesh', 'india', 'other'];
const KINDS = ['news', 'sports', 'general'];
app.post('/api/channels', requireAdmin, (req, res) => {
  try {
    const b = req.body || {};
    if (!b.name || !COUNTRIES.includes(b.country) || !KINDS.includes(b.kind)) {
      return res.status(400).json({ ok: false, error: 'চ্যানেলের নাম, দেশ আর ধরন (খবর/খেলা/সাধারণ) লাগবে।' });
    }
    const c = { id: nextId(db.channels), name: String(b.name).slice(0, 80), country: b.country, kind: b.kind, url: cleanUrl(b.url), note: String(b.note || '').slice(0, 120), sortOrder: db.channels.length + 1 };
    db.channels.push(c); saveDb(); res.json({ ok: true, channel: c });
  } catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});
app.put('/api/channels/:id', requireAdmin, (req, res) => {
  try {
    const c = db.channels.find(x => x.id === Number(req.params.id));
    if (!c) return res.status(404).json({ ok: false, error: 'চ্যানেল পাওয়া যায়নি।' });
    const b = req.body || {};
    if (b.name) c.name = String(b.name).slice(0, 80);
    if (b.country && COUNTRIES.includes(b.country)) c.country = b.country;
    if (b.kind && KINDS.includes(b.kind)) c.kind = b.kind;
    if (b.url !== undefined) c.url = cleanUrl(b.url);
    if (b.note !== undefined) c.note = String(b.note).slice(0, 120);
    saveDb(); res.json({ ok: true, channel: c });
  } catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});
app.delete('/api/channels/:id', requireAdmin, (req, res) => {
  const i = db.channels.findIndex(x => x.id === Number(req.params.id));
  if (i < 0) return res.status(404).json({ ok: false, error: 'চ্যানেল পাওয়া যায়নি।' });
  db.channels.splice(i, 1); saveDb(); res.json({ ok: true });
});

// SPA fallback
app.get('*', (req, res) => res.sendFile(INDEX_PATH));

app.listen(PORT, () => console.log(`Khela Live চলছে: http://localhost:${PORT}`));
