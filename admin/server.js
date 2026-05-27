const http = require('http');
const fs   = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = 3002;
const ADMIN_USER = 'admin';
const ADMIN_PASS = 'support*1';

const DATA_DIR          = path.join(__dirname, '../data');
const PORTFOLIO_JSON    = path.join(DATA_DIR, 'portfolio.json');
const SETTINGS_JSON     = path.join(DATA_DIR, 'site-settings.json');
const PHOTOSHOOTS_JSON  = path.join(DATA_DIR, 'photoshoots.json');
const PAGE_CONTENT_JSON = path.join(DATA_DIR, 'page-content.json');
const SOCIAL_LINKS_JSON = path.join(DATA_DIR, 'social-links.json');
const PORTFOLIO_DIR   = path.join(__dirname, '../images/portfolio');
const SITE_DIR        = path.join(__dirname, '../images/site');
const PHOTOSHOOTS_DIR = path.join(__dirname, '../images/photoshoots');
const ALLOWED_EXT     = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp']);
const MIME            = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp' };

[SITE_DIR, PHOTOSHOOTS_DIR].forEach(function(d) { if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true }); });

// ── Sessions ──────────────────────────────────────
const sessions        = new Map(); // admin: token → expiry
const gallerySessions = new Map(); // customer: token → { shootId, expiry }
const SESSION_TTL     = 30 * 60 * 1000;
const GALLERY_TTL     = 8  * 60 * 60 * 1000;

function genToken() { return crypto.randomBytes(32).toString('hex'); }

function isAuth(req) {
  const token = (req.headers['authorization'] || '').replace('Bearer ', '');
  if (!token) return false;
  const exp = sessions.get(token);
  if (!exp || Date.now() > exp) { sessions.delete(token); return false; }
  sessions.set(token, Date.now() + SESSION_TTL);
  return true;
}

function galleryAuth(req) {
  const u = new URL(req.url, `http://localhost:${PORT}`);
  const token = (req.headers['authorization'] || '').replace('Bearer ', '') || u.searchParams.get('token') || '';
  if (!token) return null;
  const sess = gallerySessions.get(token);
  if (!sess || Date.now() > sess.expiry) { gallerySessions.delete(token); return null; }
  return sess.shootId;
}

// ── Helpers ───────────────────────────────────────
function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}
function json(res, status, data) { cors(res); res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); }
function readBody(req) {
  return new Promise(function(resolve, reject) {
    let b = '';
    req.on('data', function(c) { b += c; if (b.length > 25e6) reject(new Error('too large')); });
    req.on('end', function() { resolve(b); });
    req.on('error', reject);
  });
}
function safeBase(filename) { return path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, '_'); }
function decodeBase64(data) { return Buffer.from(data.replace(/^data:[^;]+;base64,/, ''), 'base64'); }

// ── Data helpers ──────────────────────────────────
function loadPortfolio() {
  try { return JSON.parse(fs.readFileSync(PORTFOLIO_JSON, 'utf8')).map(function(item) { return typeof item === 'string' ? { filename: item, alt: '', featured: false, categories: [] } : Object.assign({ alt: '', featured: false, categories: [] }, item); }); }
  catch { return []; }
}
function savePortfolio(list) { fs.writeFileSync(PORTFOLIO_JSON, JSON.stringify(list, null, 2)); }

function loadSettings() {
  try { return JSON.parse(fs.readFileSync(SETTINGS_JSON, 'utf8')); }
  catch { return { logo: { type: 'text', image: null, text: 'Tay Photo Studio' }, siteImages: {} }; }
}
function saveSettings(s) { fs.writeFileSync(SETTINGS_JSON, JSON.stringify(s, null, 2)); }

function loadPhotoshoots() {
  try { return JSON.parse(fs.readFileSync(PHOTOSHOOTS_JSON, 'utf8')); } catch { return []; }
}
function savePhotoshoots(list) { fs.writeFileSync(PHOTOSHOOTS_JSON, JSON.stringify(list, null, 2)); }
function hashPw(pw, id) { return crypto.createHash('sha256').update(pw + id).digest('hex'); }
function rmDir(dir) { try { fs.readdirSync(dir).forEach(function(f) { fs.unlinkSync(path.join(dir, f)); }); fs.rmdirSync(dir); } catch {} }

function loadPageContent() { try { return JSON.parse(fs.readFileSync(PAGE_CONTENT_JSON, 'utf8')); } catch { return {}; } }
function savePageContent(d) { fs.writeFileSync(PAGE_CONTENT_JSON, JSON.stringify(d, null, 2)); }
function loadSocialLinks() { try { return JSON.parse(fs.readFileSync(SOCIAL_LINKS_JSON, 'utf8')); } catch { return []; } }
function saveSocialLinks(d) { fs.writeFileSync(SOCIAL_LINKS_JSON, JSON.stringify(d, null, 2)); }

// ── Route helpers ─────────────────────────────────
function pathSeg(pathname, n) { return pathname.split('/').filter(Boolean)[n] || ''; }

// ══════════════════════════════════════════════════
const server = http.createServer(async function(req, res) {
  const url    = new URL(req.url, `http://localhost:${PORT}`);
  const p      = url.pathname;
  const method = req.method.toUpperCase();

  if (method === 'OPTIONS') { cors(res); res.writeHead(204); res.end(); return; }

  // ── POST /api/login ──────────────────────────────
  if (method === 'POST' && p === '/api/login') {
    let body; try { body = JSON.parse(await readBody(req)); } catch { return json(res, 400, { error: 'bad request' }); }
    if (body.username === ADMIN_USER && body.password === ADMIN_PASS) {
      const t = genToken(); sessions.set(t, Date.now() + SESSION_TTL);
      return json(res, 200, { token: t });
    }
    return json(res, 401, { error: 'invalid credentials' });
  }

  // ── POST /api/logout ─────────────────────────────
  if (method === 'POST' && p === '/api/logout') {
    sessions.delete((req.headers['authorization'] || '').replace('Bearer ', ''));
    return json(res, 200, { ok: true });
  }

  // ── POST /api/gallery/login ──────────────────────
  if (method === 'POST' && p === '/api/gallery/login') {
    let body; try { body = JSON.parse(await readBody(req)); } catch { return json(res, 400, { error: 'bad request' }); }
    const shoots = loadPhotoshoots();
    const shoot = shoots.find(function(s) { return s.username === body.username; });
    if (!shoot || shoot.passwordHash !== hashPw(body.password, shoot.id)) return json(res, 401, { error: 'invalid credentials' });
    const t = genToken();
    gallerySessions.set(t, { shootId: shoot.id, expiry: Date.now() + GALLERY_TTL });
    return json(res, 200, { token: t, name: shoot.name, date: shoot.date, photoCount: (shoot.photos || []).length });
  }

  // ── POST /api/gallery/logout ─────────────────────
  if (method === 'POST' && p === '/api/gallery/logout') {
    gallerySessions.delete((req.headers['authorization'] || '').replace('Bearer ', ''));
    return json(res, 200, { ok: true });
  }

  // ── GET /api/gallery/photos ──────────────────────
  if (method === 'GET' && p === '/api/gallery/photos') {
    const shootId = galleryAuth(req);
    if (!shootId) return json(res, 401, { error: 'unauthorized' });
    const shoot = loadPhotoshoots().find(function(s) { return s.id === shootId; });
    if (!shoot) return json(res, 404, { error: 'not found' });
    return json(res, 200, { name: shoot.name, date: shoot.date, photos: shoot.photos || [] });
  }

  // ── GET /api/gallery/photo/:filename ─────────────
  if (method === 'GET' && p.startsWith('/api/gallery/photo/')) {
    const shootId = galleryAuth(req);
    if (!shootId) { cors(res); res.writeHead(401); res.end('Unauthorized'); return; }
    const filename = path.basename(p.slice('/api/gallery/photo/'.length));
    const filepath = path.join(PHOTOSHOOTS_DIR, shootId, filename);
    if (!fs.existsSync(filepath)) { cors(res); res.writeHead(404); res.end('Not found'); return; }
    const mime = MIME[path.extname(filename).toLowerCase()] || 'application/octet-stream';
    cors(res);
    const headers = { 'Content-Type': mime, 'Cache-Control': 'private, max-age=3600' };
    if (url.searchParams.get('download') === '1') headers['Content-Disposition'] = 'attachment; filename="' + filename + '"';
    res.writeHead(200, headers);
    fs.createReadStream(filepath).pipe(res);
    return;
  }

  // ── All routes below require admin auth ──────────
  if (!isAuth(req)) return json(res, 401, { error: 'unauthorized' });

  // ── GET /api/photos ──────────────────────────────
  if (method === 'GET' && p === '/api/photos') return json(res, 200, loadPortfolio());

  // ── POST /api/upload ─────────────────────────────
  if (method === 'POST' && p === '/api/upload') {
    let body; try { body = JSON.parse(await readBody(req)); } catch { return json(res, 400, { error: 'bad request' }); }
    const ext = path.extname(body.filename || '').toLowerCase();
    if (!ALLOWED_EXT.has(ext)) return json(res, 400, { error: 'unsupported file type' });
    const safe = safeBase(body.filename);
    try { fs.writeFileSync(path.join(PORTFOLIO_DIR, safe), decodeBase64(body.data)); } catch(e) { return json(res, 500, { error: e.message }); }
    const list = loadPortfolio();
    if (!list.find(function(p) { return p.filename === safe; })) { list.push({ filename: safe, alt: '', featured: false, categories: [] }); savePortfolio(list); }
    return json(res, 200, { filename: safe });
  }

  // ── PUT /api/photos/:filename ────────────────────
  if (method === 'PUT' && p.startsWith('/api/photos/')) {
    const filename = decodeURIComponent(path.basename(p.slice('/api/photos/'.length)));
    let body; try { body = JSON.parse(await readBody(req)); } catch { return json(res, 400, { error: 'bad request' }); }
    const list = loadPortfolio();
    const idx = list.findIndex(function(p) { return p.filename === filename; });
    if (idx === -1) return json(res, 404, { error: 'not found' });
    if (body.featured !== undefined) list[idx].featured = !!body.featured;
    if (Array.isArray(body.categories)) list[idx].categories = body.categories;
    if (body.alt !== undefined) list[idx].alt = String(body.alt);
    savePortfolio(list); return json(res, 200, list[idx]);
  }

  // ── DELETE /api/photos/:filename ─────────────────
  if (method === 'DELETE' && p.startsWith('/api/photos/')) {
    const filename = decodeURIComponent(path.basename(p.slice('/api/photos/'.length)));
    try { const f = path.join(PORTFOLIO_DIR, filename); if (fs.existsSync(f)) fs.unlinkSync(f); } catch(e) { return json(res, 500, { error: e.message }); }
    savePortfolio(loadPortfolio().filter(function(x) { return x.filename !== filename; }));
    return json(res, 200, { ok: true });
  }

  // ── GET /api/settings ────────────────────────────
  if (method === 'GET' && p === '/api/settings') return json(res, 200, loadSettings());

  // ── PUT /api/settings ────────────────────────────
  if (method === 'PUT' && p === '/api/settings') {
    let body; try { body = JSON.parse(await readBody(req)); } catch { return json(res, 400, { error: 'bad request' }); }
    saveSettings(body); return json(res, 200, { ok: true });
  }

  // ── POST /api/upload-site-asset ──────────────────
  if (method === 'POST' && p === '/api/upload-site-asset') {
    let body; try { body = JSON.parse(await readBody(req)); } catch { return json(res, 400, { error: 'bad request' }); }
    const ext = path.extname(body.filename || '').toLowerCase();
    if (!ALLOWED_EXT.has(ext)) return json(res, 400, { error: 'unsupported file type' });
    const safe = safeBase(body.filename);
    try { fs.writeFileSync(path.join(SITE_DIR, safe), decodeBase64(body.data)); } catch(e) { return json(res, 500, { error: e.message }); }
    if (body.slot) {
      const s = loadSettings();
      if (body.slot === 'logo') s.logo.image = safe;
      else { if (!s.siteImages) s.siteImages = {}; s.siteImages[body.slot] = safe; }
      saveSettings(s);
    }
    return json(res, 200, { filename: safe });
  }

  // ════════════════════════════════════════════════
  //  PHOTOSHOOTS
  // ════════════════════════════════════════════════

  // ── GET /api/photoshoots ─────────────────────────
  if (method === 'GET' && p === '/api/photoshoots') {
    return json(res, 200, loadPhotoshoots().map(function(s) {
      return { id: s.id, name: s.name, date: s.date, username: s.username, photoCount: (s.photos || []).length, createdAt: s.createdAt };
    }));
  }

  // ── POST /api/photoshoots ────────────────────────
  if (method === 'POST' && p === '/api/photoshoots') {
    let body; try { body = JSON.parse(await readBody(req)); } catch { return json(res, 400, { error: 'bad request' }); }
    if (!body.name || !body.username || !body.password) return json(res, 400, { error: 'name, username and password are required' });
    const list = loadPhotoshoots();
    if (list.find(function(s) { return s.username === body.username; })) return json(res, 400, { error: 'username already exists' });
    const id = crypto.randomBytes(8).toString('hex');
    const shoot = { id, name: body.name, date: body.date || '', username: body.username, passwordHash: hashPw(body.password, id), photos: [], createdAt: new Date().toISOString() };
    fs.mkdirSync(path.join(PHOTOSHOOTS_DIR, id), { recursive: true });
    list.push(shoot);
    savePhotoshoots(list);
    return json(res, 201, { id, name: shoot.name, date: shoot.date, username: shoot.username, photoCount: 0, createdAt: shoot.createdAt });
  }

  // ── PUT /api/photoshoots/:id ─────────────────────
  if (method === 'PUT' && /^\/api\/photoshoots\/[^/]+$/.test(p)) {
    const id = pathSeg(p, 2);
    let body; try { body = JSON.parse(await readBody(req)); } catch { return json(res, 400, { error: 'bad request' }); }
    const list = loadPhotoshoots();
    const idx = list.findIndex(function(s) { return s.id === id; });
    if (idx === -1) return json(res, 404, { error: 'not found' });
    if (body.name)     list[idx].name = body.name;
    if (body.date !== undefined) list[idx].date = body.date;
    if (body.username) {
      if (list.find(function(s, i) { return i !== idx && s.username === body.username; })) return json(res, 400, { error: 'username already in use' });
      list[idx].username = body.username;
    }
    if (body.password) list[idx].passwordHash = hashPw(body.password, id);
    savePhotoshoots(list);
    return json(res, 200, { ok: true });
  }

  // ── DELETE /api/photoshoots/:id ──────────────────
  if (method === 'DELETE' && /^\/api\/photoshoots\/[^/]+$/.test(p)) {
    const id = pathSeg(p, 2);
    const list = loadPhotoshoots();
    const idx = list.findIndex(function(s) { return s.id === id; });
    if (idx === -1) return json(res, 404, { error: 'not found' });
    rmDir(path.join(PHOTOSHOOTS_DIR, id));
    list.splice(idx, 1);
    savePhotoshoots(list);
    return json(res, 200, { ok: true });
  }

  // ── POST /api/photoshoots/:id/upload ─────────────
  if (method === 'POST' && /^\/api\/photoshoots\/[^/]+\/upload$/.test(p)) {
    const id = pathSeg(p, 2);
    let body; try { body = JSON.parse(await readBody(req)); } catch { return json(res, 400, { error: 'bad request' }); }
    const ext = path.extname(body.filename || '').toLowerCase();
    if (!ALLOWED_EXT.has(ext)) return json(res, 400, { error: 'unsupported file type' });
    const safe = safeBase(body.filename);
    const shootDir = path.join(PHOTOSHOOTS_DIR, id);
    if (!fs.existsSync(shootDir)) return json(res, 404, { error: 'shoot not found' });
    try { fs.writeFileSync(path.join(shootDir, safe), decodeBase64(body.data)); } catch(e) { return json(res, 500, { error: e.message }); }
    const list = loadPhotoshoots();
    const shoot = list.find(function(s) { return s.id === id; });
    if (!shoot) return json(res, 404, { error: 'not found' });
    if (!(shoot.photos || []).includes(safe)) { shoot.photos = (shoot.photos || []).concat([safe]); savePhotoshoots(list); }
    return json(res, 200, { filename: safe });
  }

  // ── DELETE /api/photoshoots/:id/photos/:filename ─
  if (method === 'DELETE' && /^\/api\/photoshoots\/[^/]+\/photos\/.+$/.test(p)) {
    const id       = pathSeg(p, 2);
    const filename = decodeURIComponent(path.basename(p));
    try { const f = path.join(PHOTOSHOOTS_DIR, id, filename); if (fs.existsSync(f)) fs.unlinkSync(f); } catch(e) { return json(res, 500, { error: e.message }); }
    const list = loadPhotoshoots();
    const shoot = list.find(function(s) { return s.id === id; });
    if (shoot) { shoot.photos = (shoot.photos || []).filter(function(f) { return f !== filename; }); savePhotoshoots(list); }
    return json(res, 200, { ok: true });
  }

  // ── GET /api/page-content ────────────────────────
  if (method === 'GET' && p === '/api/page-content') return json(res, 200, loadPageContent());

  // ── PUT /api/page-content ────────────────────────
  if (method === 'PUT' && p === '/api/page-content') {
    let body; try { body = JSON.parse(await readBody(req)); } catch { return json(res, 400, { error: 'bad request' }); }
    savePageContent(body); return json(res, 200, { ok: true });
  }

  // ── GET /api/social-links ────────────────────────
  if (method === 'GET' && p === '/api/social-links') return json(res, 200, loadSocialLinks());

  // ── PUT /api/social-links ────────────────────────
  if (method === 'PUT' && p === '/api/social-links') {
    let body; try { body = JSON.parse(await readBody(req)); } catch { return json(res, 400, { error: 'bad request' }); }
    if (!Array.isArray(body)) return json(res, 400, { error: 'expected array' });
    saveSocialLinks(body); return json(res, 200, { ok: true });
  }

  json(res, 404, { error: 'not found' });
});

server.listen(PORT, function() { console.log('Admin API on port ' + PORT); });
