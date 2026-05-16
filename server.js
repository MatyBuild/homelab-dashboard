const express = require('express');
const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');
const https = require('https');

const PORT = process.env.PORT || 3023;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'dashboard.db');
const APP_NAME = process.env.APP_NAME || 'Apps Dashboard';
const APP_LANG = (() => {
  const v = (process.env.APP_LANG || 'cz').toLowerCase();
  return ['cz', 'en'].includes(v) ? v : 'cz';
})();

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS apps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    logo TEXT,
    internal_ip TEXT,
    domain TEXT,
    show_on_home INTEGER NOT NULL DEFAULT 1,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS hosts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    internal_ip TEXT,
    public_ipv4 TEXT,
    public_ipv6 TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

const appCols = db.prepare(`PRAGMA table_info(apps)`).all().map((c) => c.name);
if (!appCols.includes('host_id')) {
  db.exec(`ALTER TABLE apps ADD COLUMN host_id INTEGER REFERENCES hosts(id) ON DELETE SET NULL`);
}

const hostCols = db.prepare(`PRAGMA table_info(hosts)`).all().map((c) => c.name);
if (!hostCols.includes('position')) {
  db.exec(`ALTER TABLE hosts ADD COLUMN position INTEGER NOT NULL DEFAULT 0`);
  // Seed positions for legacy rows so up/down arrows have something to swap.
  const existing = db.prepare('SELECT id FROM hosts ORDER BY name COLLATE NOCASE').all();
  const update = db.prepare('UPDATE hosts SET position = ? WHERE id = ?');
  db.transaction(() => existing.forEach((h, i) => update.run((i + 1) * 10, h.id)))();
}

// Auto-link existing apps to bootstrapped hosts by IP prefix on first boot.
const hostCount = db.prepare('SELECT COUNT(*) AS c FROM hosts').get().c;
if (hostCount === 0) {
  const defaults = [
    { name: 'homelab', internal_ip: '192.168.0.162', public_ipv4: null, public_ipv6: null },
    { name: 'RPI',     internal_ip: '192.168.0.155', public_ipv4: null, public_ipv6: null },
    { name: 'dbcore',  internal_ip: '192.168.0.163', public_ipv4: null, public_ipv6: null },
    { name: 'erp',     internal_ip: '192.168.0.168', public_ipv4: null, public_ipv6: null },
  ];
  const insertHost = db.prepare('INSERT INTO hosts (name, internal_ip, public_ipv4, public_ipv6) VALUES (?, ?, ?, ?)');
  const linkApps = db.prepare('UPDATE apps SET host_id = ? WHERE host_id IS NULL AND internal_ip LIKE ?');
  db.transaction(() => {
    for (const h of defaults) {
      const res = insertHost.run(h.name, h.internal_ip, h.public_ipv4, h.public_ipv6);
      if (h.internal_ip) linkApps.run(res.lastInsertRowid, `${h.internal_ip}%`);
    }
  })();
}

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const sanitize = (v) => (v == null ? null : String(v).trim() || null);

const computeVisibility = (row) => {
  const hasInternal = !!row.internal_ip;
  const hasDomain = !!row.domain;
  if (hasInternal && hasDomain) return 'both';
  if (hasInternal) return 'private';
  if (hasDomain) return 'public';
  return 'none';
};

const serializeApp = (row) => ({
  id: row.id,
  name: row.name,
  logo: row.logo,
  internal_ip: row.internal_ip,
  domain: row.domain,
  show_on_home: !!row.show_on_home,
  notes: row.notes || '',
  host_id: row.host_id || null,
  visibility: computeVisibility(row),
  created_at: row.created_at,
  updated_at: row.updated_at,
});

const serializeHost = (row) => ({
  id: row.id,
  name: row.name,
  internal_ip: row.internal_ip,
  public_ipv4: row.public_ipv4,
  public_ipv6: row.public_ipv6,
  position: row.position ?? 0,
  created_at: row.created_at,
  updated_at: row.updated_at,
});

app.get('/api/apps', (_req, res) => {
  const rows = db.prepare('SELECT * FROM apps ORDER BY name COLLATE NOCASE').all();
  res.json(rows.map(serializeApp));
});

const resolveHostId = (val) => {
  if (val === null || val === undefined || val === '' || val === 0 || val === '0') return null;
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  const exists = db.prepare('SELECT id FROM hosts WHERE id = ?').get(n);
  return exists ? n : null;
};

app.post('/api/apps', (req, res) => {
  const { name, logo, internal_ip, domain, show_on_home, notes, host_id } = req.body || {};
  const cleanName = sanitize(name);
  if (!cleanName) return res.status(400).json({ error: 'name is required' });
  const cleanInternal = sanitize(internal_ip);
  const cleanDomain = sanitize(domain);
  if (!cleanInternal && !cleanDomain) {
    return res.status(400).json({ error: 'internal_ip or domain required' });
  }
  const stmt = db.prepare(`
    INSERT INTO apps (name, logo, internal_ip, domain, show_on_home, notes, host_id)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const result = stmt.run(
    cleanName,
    sanitize(logo),
    cleanInternal,
    cleanDomain,
    show_on_home === false ? 0 : 1,
    sanitize(notes),
    resolveHostId(host_id)
  );
  const row = db.prepare('SELECT * FROM apps WHERE id = ?').get(result.lastInsertRowid);
  res.status(201).json(serializeApp(row));
});

app.put('/api/apps/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM apps WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'not found' });
  const { name, logo, internal_ip, domain, show_on_home, notes, host_id } = req.body || {};
  const cleanName = sanitize(name) ?? existing.name;
  const cleanInternal = internal_ip === undefined ? existing.internal_ip : sanitize(internal_ip);
  const cleanDomain = domain === undefined ? existing.domain : sanitize(domain);
  if (!cleanInternal && !cleanDomain) {
    return res.status(400).json({ error: 'internal_ip or domain required' });
  }
  db.prepare(`
    UPDATE apps
    SET name = ?, logo = ?, internal_ip = ?, domain = ?, show_on_home = ?, notes = ?, host_id = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(
    cleanName,
    logo === undefined ? existing.logo : sanitize(logo),
    cleanInternal,
    cleanDomain,
    show_on_home === undefined ? existing.show_on_home : (show_on_home ? 1 : 0),
    notes === undefined ? existing.notes : sanitize(notes),
    host_id === undefined ? existing.host_id : resolveHostId(host_id),
    id
  );
  const row = db.prepare('SELECT * FROM apps WHERE id = ?').get(id);
  res.json(serializeApp(row));
});

// --- Hosts CRUD ---
app.get('/api/hosts', (_req, res) => {
  const rows = db.prepare('SELECT * FROM hosts ORDER BY position, name COLLATE NOCASE').all();
  res.json(rows.map(serializeHost));
});

app.post('/api/hosts/:id/move', (req, res) => {
  const id = Number(req.params.id);
  const direction = req.body?.direction;
  if (direction !== 'up' && direction !== 'down') {
    return res.status(400).json({ error: 'direction must be "up" or "down"' });
  }
  const current = db.prepare('SELECT * FROM hosts WHERE id = ?').get(id);
  if (!current) return res.status(404).json({ error: 'not found' });
  const neighbor = direction === 'up'
    ? db.prepare('SELECT * FROM hosts WHERE position < ? OR (position = ? AND id < ?) ORDER BY position DESC, id DESC LIMIT 1').get(current.position, current.position, id)
    : db.prepare('SELECT * FROM hosts WHERE position > ? OR (position = ? AND id > ?) ORDER BY position ASC, id ASC LIMIT 1').get(current.position, current.position, id);
  if (!neighbor) return res.status(200).json(serializeHost(current)); // already at edge — no-op
  db.transaction(() => {
    db.prepare('UPDATE hosts SET position = ? WHERE id = ?').run(neighbor.position, current.id);
    db.prepare('UPDATE hosts SET position = ? WHERE id = ?').run(current.position, neighbor.id);
  })();
  const updated = db.prepare('SELECT * FROM hosts WHERE id = ?').get(id);
  res.json(serializeHost(updated));
});

const handleHostMutation = (res, fn) => {
  try { return fn(); }
  catch (err) {
    if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({ error: 'host name already exists' });
    }
    throw err;
  }
};

app.post('/api/hosts', (req, res) => {
  const { name, internal_ip, public_ipv4, public_ipv6 } = req.body || {};
  const cleanName = sanitize(name);
  if (!cleanName) return res.status(400).json({ error: 'name is required' });
  handleHostMutation(res, () => {
    const maxPos = db.prepare('SELECT COALESCE(MAX(position), 0) AS m FROM hosts').get().m;
    const result = db.prepare(`
      INSERT INTO hosts (name, internal_ip, public_ipv4, public_ipv6, position)
      VALUES (?, ?, ?, ?, ?)
    `).run(cleanName, sanitize(internal_ip), sanitize(public_ipv4), sanitize(public_ipv6), maxPos + 10);
    const row = db.prepare('SELECT * FROM hosts WHERE id = ?').get(result.lastInsertRowid);
    res.status(201).json(serializeHost(row));
  });
});

app.put('/api/hosts/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM hosts WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'not found' });
  const { name, internal_ip, public_ipv4, public_ipv6 } = req.body || {};
  handleHostMutation(res, () => {
    db.prepare(`
      UPDATE hosts SET name = ?, internal_ip = ?, public_ipv4 = ?, public_ipv6 = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      sanitize(name) ?? existing.name,
      internal_ip === undefined ? existing.internal_ip : sanitize(internal_ip),
      public_ipv4 === undefined ? existing.public_ipv4 : sanitize(public_ipv4),
      public_ipv6 === undefined ? existing.public_ipv6 : sanitize(public_ipv6),
      id
    );
    const row = db.prepare('SELECT * FROM hosts WHERE id = ?').get(id);
    res.json(serializeHost(row));
  });
});

app.delete('/api/hosts/:id', (req, res) => {
  const id = Number(req.params.id);
  // host_id on apps has ON DELETE SET NULL → apps remain but lose host link.
  const info = db.prepare('DELETE FROM hosts WHERE id = ?').run(id);
  if (info.changes === 0) return res.status(404).json({ error: 'not found' });
  res.status(204).end();
});

app.delete('/api/apps/:id', (req, res) => {
  const id = Number(req.params.id);
  const info = db.prepare('DELETE FROM apps WHERE id = ?').run(id);
  if (info.changes === 0) return res.status(404).json({ error: 'not found' });
  res.status(204).end();
});

// Image search via DuckDuckGo (unofficial). Two-step: get vqd token, then query i.js.
const ddgFetch = (url, headers = {}) => new Promise((resolve, reject) => {
  const req = https.get(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
      'Accept': 'text/html,application/json',
      ...headers,
    },
  }, (res) => {
    const chunks = [];
    res.on('data', (c) => chunks.push(c));
    res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8'), headers: res.headers }));
  });
  req.on('error', reject);
  req.setTimeout(10000, () => req.destroy(new Error('timeout')));
});

app.get('/api/image-search', async (req, res) => {
  const q = sanitize(req.query.q);
  if (!q) return res.status(400).json({ error: 'q required' });
  try {
    const tokenResp = await ddgFetch(`https://duckduckgo.com/?q=${encodeURIComponent(q)}&iax=images&ia=images`);
    const match = tokenResp.body.match(/vqd=["']?([\d-]+)["']?/);
    if (!match) return res.status(502).json({ error: 'failed to obtain ddg token' });
    const vqd = match[1];
    const url = `https://duckduckgo.com/i.js?l=us-en&o=json&q=${encodeURIComponent(q)}&vqd=${vqd}&f=,,,&p=1`;
    const imagesResp = await ddgFetch(url, { Referer: 'https://duckduckgo.com/' });
    const data = JSON.parse(imagesResp.body);
    const results = (data.results || []).slice(0, 20).map((r) => ({
      thumbnail: r.thumbnail,
      image: r.image,
      title: r.title,
      source: r.source,
      width: r.width,
      height: r.height,
    }));
    res.json({ results });
  } catch (err) {
    console.error('image-search error', err);
    res.status(502).json({ error: 'image search failed', detail: String(err.message || err) });
  }
});

app.get('/api/health', (_req, res) => res.json({ ok: true }));

app.get('/api/config', (_req, res) => res.json({ appName: APP_NAME, lang: APP_LANG }));

app.listen(PORT, () => {
  console.log(`${APP_NAME} (${APP_LANG}) listening on http://localhost:${PORT}`);
  console.log(`Data dir: ${DATA_DIR}`);
});
