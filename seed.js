// Seed realistic test data based on user's homelab.
const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new Database(path.join(DATA_DIR, 'dashboard.db'));

// Schema is also created by server.js on boot; keeping idempotent CREATE here
// so this script works standalone before the server has ever run.
db.exec(`
  CREATE TABLE IF NOT EXISTS apps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    logo TEXT,
    internal_ip TEXT,
    domain TEXT,
    show_on_home INTEGER NOT NULL DEFAULT 1,
    notes TEXT,
    host_id INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS hosts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    internal_ip TEXT,
    public_ipv4 TEXT,
    public_ipv6 TEXT,
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

const HOME = '192.168.0.162';
const ERP  = '192.168.0.168';
const DB   = '192.168.0.163';
const PI   = '192.168.0.155';

const apps = [
  // homelab (192.168.0.162)
  { name: 'Wikidocs',              internal_ip: `${HOME}:85`,    domain: null,              show: 1, notes: 'Interní wiki / dokumentace.' },
  { name: 'Audiobookshelf',        internal_ip: `${HOME}:13378`, domain: 'audio.vanhat.cz', show: 1, notes: 'Audioknihy a podcasty.' },
  { name: 'Traefik',               internal_ip: `${HOME}:80`,    domain: null,              show: 1, notes: 'Reverse proxy / dashboard.' },
  { name: 'Calibre',               internal_ip: `${HOME}:8083`,  domain: null,              show: 1, notes: 'Knihovna ebooků.' },
  { name: 'Nextcloud',             internal_ip: `${HOME}:8080`,  domain: 'cloud.vanhat.cz', show: 1, notes: 'Osobní cloud, soubory a kalendář.' },
  { name: 'Plex',                  internal_ip: `${HOME}:32400`, domain: 'media.vanhat.cz', show: 1, notes: 'Filmy a seriály.' },
  { name: 'Drawio',                internal_ip: `${HOME}:81`,    domain: null,              show: 1, notes: 'Diagramy. Container port 8080 → host 81.' },
  { name: 'Cloudflared',           internal_ip: HOME,            domain: null,              show: 0, notes: 'Cloudflare tunnel daemon — kontejner cloudflared. Bez webového UI.' },
  { name: 'Cloudflared (basicsx)', internal_ip: HOME,            domain: null,              show: 0, notes: 'Cloudflare tunnel daemon — kontejner cloudflared_basicsx. Bez webového UI.' },

  // erp host (192.168.0.168)
  { name: 'ERP',                   internal_ip: `${ERP}:8987`,   domain: null,              show: 1, notes: 'Produkční ERP aplikace. Kontejner erp-app, container port 3000 → host 8987.' },
  { name: 'ERP (test)',            internal_ip: `${ERP}:8988`,   domain: null,              show: 1, notes: 'Testovací ERP. Kontejner erp-app-test, container port 3000 → host 8988.' },
  { name: 'ERP Gotenberg',         internal_ip: ERP,             domain: null,              show: 0, notes: 'Gotenberg (PDF/Office) pro produkční ERP. Pouze interní síť dockeru.' },
  { name: 'ERP Gotenberg (test)',  internal_ip: ERP,             domain: null,              show: 0, notes: 'Gotenberg pro testovací ERP. Pouze interní síť dockeru.' },

  // dbcore host (192.168.0.163)
  { name: 'CloudBeaver',           internal_ip: `${DB}:8978`,    domain: null,              show: 1, notes: 'Webové DB admin GUI. Port 8978.' },
  { name: 'PostgreSQL',            internal_ip: `${DB}:5432`,    domain: null,              show: 0, notes: 'Postgres 16. Není webové UI — používat přes CloudBeaver nebo psql.' },
  { name: 'MariaDB',               internal_ip: `${DB}:3306`,    domain: null,              show: 0, notes: 'MariaDB 11. Není webové UI — používat přes CloudBeaver nebo mysql client.' },

  // my-pi host (192.168.0.155)
  { name: 'Home Assistant',        internal_ip: `${PI}:8123`,    domain: 'home.vanhat.cz',  show: 1, notes: 'Smart home. Host network mode — port 8123 je default HA UI.' },
  { name: 'Zigbee2MQTT',           internal_ip: `${PI}:8084`,    domain: null,              show: 1, notes: 'Bridge Zigbee → MQTT. Container 8080 → host 8084.' },
  { name: 'Speedtest Tracker',     internal_ip: `${PI}:8085`,    domain: null,              show: 1, notes: 'Měření rychlosti internetu v čase.' },
  { name: 'Portainer',             internal_ip: `${PI}:9000`,    domain: null,              show: 1, notes: 'Docker management UI.' },
  { name: 'Open WebUI',            internal_ip: `${PI}:3000`,    domain: 'chat.vanhat.cz',  show: 1, notes: 'Chat UI pro lokální LLM (Ollama / LiteLLM).' },
  { name: 'Mealie',                internal_ip: `${PI}:9925`,    domain: 'jidlo.vanhat.cz', show: 1, notes: 'Recepty / kuchařka. Container 9000 → host 9925.' },
  { name: 'LiteLLM',               internal_ip: `${PI}:4000`,    domain: null,              show: 1, notes: 'LLM proxy / gateway.' },
  { name: 'Prometheus',            internal_ip: `${PI}:9090`,    domain: null,              show: 1, notes: 'Metriky (běží pro LiteLLM stack).' },
  { name: 'Mosquitto',             internal_ip: `${PI}:1883`,    domain: null,              show: 0, notes: 'MQTT broker. Porty 1883 (MQTT), 9001 (websockets). Bez webového UI.' },
  { name: 'Speedtest MariaDB',     internal_ip: PI,              domain: null,              show: 0, notes: 'DB pro speedtest-tracker. Pouze interní docker síť.' },
  { name: 'PostgreSQL (LiteLLM)',  internal_ip: `${PI}:5432`,    domain: null,              show: 0, notes: 'Postgres 16 pro LiteLLM. Pozor: stejný port jako Postgres na dbcore — odlišný host.' },
  { name: 'Cloudflared (my-pi)',   internal_ip: PI,              domain: null,              show: 0, notes: 'Cloudflare tunnel daemon na my-pi. Bez webového UI.' },
];

const count = db.prepare('SELECT COUNT(*) AS c FROM apps').get().c;
if (count > 0) {
  console.log(`Skipping seed: ${count} apps already exist.`);
  process.exit(0);
}

const stmt = db.prepare(`
  INSERT INTO apps (name, logo, internal_ip, domain, show_on_home, notes)
  VALUES (?, NULL, ?, ?, ?, ?)
`);
const insertMany = db.transaction((rows) => {
  for (const r of rows) stmt.run(r.name, r.internal_ip, r.domain, r.show, r.notes);
});
insertMany(apps);
console.log(`Seeded ${apps.length} apps.`);
