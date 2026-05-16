# Apps Dashboard

Jednoduchý self-hosted přehled vlastních služeb a aplikací. Karty s logy a popisem, seskupené podle hosta. Bez registrace — autentizaci očekává reverse proxy / Cloudflare Access před kontejnerem.

[English version below ↓](#english)

---

## Stack

- **Backend:** Node 20 + Express + better-sqlite3
- **Frontend:** vanilla HTML / CSS / JS (žádný build step)
- **Storage:** SQLite v Docker named volume (`/data/dashboard.db`)
- **Port:** 3023 (default)

## Funkce

- **Karty aplikací** se seskupují pod sekce podle hosta (např. `RPI`, `HOMELAB`).
- **3 filtry:** Všechny / Veřejné / Soukromé. Filtr je odvozen z dat:
  - aplikace s interní IP = soukromá
  - aplikace s doménou = veřejná
  - obojí = obě
- **Klik na kartu** otevře aplikaci v novém okně podle filtru. Při filtru „Všechny" a aplikaci s oběma cestami se nabídne modal s volbou.
- **Hosti** (mini-databáze serverů): name, internal IP, public IPv4, public IPv6. Šipky ▲/▼ určují pořadí sekcí na hlavní stránce.
- **Vyhledávání log** přes DuckDuckGo Images (zdarma, bez API klíče). Lze vložit i URL ručně.
- **Přepínač „Zobrazit na hlavní"** — služby bez UI (DB, MQTT brokeři, tunnel daemoni) zůstanou v seznamu, ale nezobrazí se na úvodní mřížce.
- **Seznam všech aplikací** (tlačítko ☰ vpravo nahoře) — kompletní tabulka s řazením podle Název / Doména / IP / Poznámky a možností Upravit / Smazat.
- **Dvojjazyčné UI:** čeština / angličtina, přepínání přes ENV proměnnou.
- **Vlastní název:** v hlavičce může být cokoli (např. „Matyho služby"), nastavuje se přes ENV.

## Konfigurace

Nastavuje se přes environment proměnné v `docker-compose.yml`:

| Proměnná | Default | Popis |
|---|---|---|
| `PORT` | `3023` | HTTP port |
| `DATA_DIR` | `/data` | Kam ukládat SQLite |
| `APP_NAME` | `Apps Dashboard` | Text v `<title>` a v headeru |
| `APP_LANG` | `cz` | UI jazyk — `cz` nebo `en` |

## Spuštění lokálně (bez Dockeru)

```bash
npm install
node seed.js            # volitelně: testovací data
APP_NAME="Matyho služby" APP_LANG=cz node server.js
```

Otevři <http://localhost:3023>.

## Spuštění v Dockeru

```bash
docker compose up -d --build
docker compose exec dashboard node seed.js   # volitelně
```

Pro úpravu názvu / jazyka edituj `docker-compose.yml` a spusť `docker compose up -d`.

## Produkce za Cloudflare

1. `git pull && docker compose up -d --build` na VPS.
2. Cloudflare Tunnel: `dash.example.com → http://localhost:3023`.
3. Zapni **Cloudflare Access** policy na dané doméně — bez auth nikdo neprojde a dashboard zůstává bez vlastního loginu.

## Datová struktura

**`apps`** — aplikace
| Sloupec | Typ | Popis |
|---|---|---|
| id | INTEGER | PK |
| name | TEXT | povinné |
| logo | TEXT | URL na obrázek (volitelné) |
| internal_ip | TEXT | např. `192.168.0.162:8080` |
| domain | TEXT | např. `cloud.example.com` |
| host_id | INTEGER | FK na `hosts.id`, nullable (ON DELETE SET NULL) |
| show_on_home | INTEGER | 0/1, default 1 |
| notes | TEXT | volné poznámky |

**`hosts`** — fyzické / virtuální servery
| Sloupec | Typ | Popis |
|---|---|---|
| id | INTEGER | PK |
| name | TEXT | unikátní |
| internal_ip | TEXT | např. `192.168.0.155` |
| public_ipv4 | TEXT | volitelné |
| public_ipv6 | TEXT | volitelné |
| position | INTEGER | určuje pořadí sekcí na hlavní |

Schema se vytvoří automaticky při prvním běhu, migrace jsou idempotentní (`ALTER TABLE … IF NOT EXISTS`-stylem ručně).

## REST API

| Metoda | Endpoint | Účel |
|---|---|---|
| GET | `/api/health` | Liveness |
| GET | `/api/config` | `{ appName, lang }` pro frontend |
| GET | `/api/apps` | Seznam aplikací |
| POST | `/api/apps` | Vytvořit aplikaci |
| PUT | `/api/apps/:id` | Upravit aplikaci |
| DELETE | `/api/apps/:id` | Smazat aplikaci |
| GET | `/api/hosts` | Seznam hostů, řazeno podle `position` |
| POST | `/api/hosts` | Vytvořit hosta |
| PUT | `/api/hosts/:id` | Upravit hosta |
| DELETE | `/api/hosts/:id` | Smazat hosta (apps si nechají záznam, jen ztratí host_id) |
| POST | `/api/hosts/:id/move` | Body `{direction:"up"\|"down"}` — prohodí pozici se sousedem |
| GET | `/api/image-search?q=…` | Proxy na DuckDuckGo Images |

## Persistance dat

SQLite DB je v Docker volume `dashboard-data` namountovaná na `/data`. Rebuild kontejneru data zachovává; pro smazání: `docker compose down -v`.

## Bezpečnost

- **Žádný vlastní login.** Spoléhá se na **Cloudflare Access** / reverse proxy s auth před kontejnerem.
- **Bez Cloudflare** je dashboard veřejný — vystav ho pouze do interní sítě nebo přidej basic-auth na reverse proxy.

---

# English

Simple self-hosted dashboard for your own services. Cards with logos, grouped by host. No built-in login — authentication is expected to be handled by a reverse proxy (e.g. Cloudflare Access).

## Stack

Node 20 + Express + better-sqlite3, vanilla HTML/CSS/JS, SQLite in a Docker volume. Default port 3023.

## Features

- App cards grouped by host (RPI, HOMELAB, etc.)
- Three filters: All / Public / Private — derived from data
- Click opens app in a new tab; if filter is "All" and the app has both internal IP and a domain, a modal asks which to open
- Hosts mini-database (name, internal IP, public IPv4/IPv6) with up/down arrows to reorder sections
- Logo search via DuckDuckGo Images (no API key)
- "Show on home" toggle for services without a UI (DBs, MQTT brokers, tunnel daemons)
- Sortable list view of all apps (name / domain / IP / notes)
- Bilingual UI (Czech / English) via env var
- Custom header title via env var

## Configuration

| Env var | Default | Purpose |
|---|---|---|
| `PORT` | `3023` | HTTP port |
| `DATA_DIR` | `/data` | SQLite location |
| `APP_NAME` | `Apps Dashboard` | `<title>` and header text |
| `APP_LANG` | `cz` | UI language — `cz` or `en` |

## Local run (no Docker)

```bash
npm install
node seed.js            # optional sample data
APP_NAME="My Services" APP_LANG=en node server.js
```

Open <http://localhost:3023>.

## Docker

```bash
docker compose up -d --build
docker compose exec dashboard node seed.js   # optional
```

Edit `docker-compose.yml` to set `APP_NAME` / `APP_LANG`, then `docker compose up -d`.

## Production behind Cloudflare

1. `git pull && docker compose up -d --build` on the VPS.
2. Cloudflare Tunnel: `dash.example.com → http://localhost:3023`.
3. Enable **Cloudflare Access** policy on that hostname — nobody gets in without auth.

## REST API

Same endpoints as above (Czech section).

## Data persistence

SQLite lives in the `dashboard-data` Docker volume mounted at `/data`. Rebuilding the image preserves data; `docker compose down -v` wipes it.
