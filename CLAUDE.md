# Tay Photo Studio — Project Reference

## What this is
Photographer portfolio website for Tay Photo Studio (Toronto). Served by IIS on port 80 from `C:\inetpub\tayphotostudio`. Static HTML/CSS/JS — no server-side rendering. Dynamic features run through a Node.js API on port 3002.

## Architecture

```
C:\inetpub\tayphotostudio\
├── index.html          # Homepage (featured portfolio only)
├── portfolio.html      # Full portfolio page with category filtering
├── about.html          # About / story page
├── prices.html         # Services page
├── contact.html        # Contact form page
├── contact.php         # PHP contact form handler (GoDaddy only)
├── gallery/
│   └── index.html      # Customer private gallery portal (login → view/download photoshoot)
├── stylesheets/
│   └── redesign.css    # Shared stylesheet — bold/dark theme
├── scripts/
│   └── site.js         # Dynamic logo + hero image overrides (loaded on all pages)
├── images/
│   ├── portfolio/      # All 29 portfolio photos (served by IIS/Apache)
│   ├── site/           # Custom uploaded site images (logo, hero overrides)
│   ├── photoshoots/    # Per-shoot folders — BLOCKED from direct access via .htaccess
│   │   └── .htaccess   # Deny from all (GoDaddy protection for private client photos)
│   └── favicon/
├── data/
│   ├── portfolio.json       # Portfolio photo list with metadata
│   ├── site-settings.json   # Logo config + site image slot overrides
│   ├── photoshoots.json     # Client photoshoot records (BLOCKED via .htaccess)
│   ├── page-content.json    # Editable About + Services text/pricing
│   ├── social-links.json    # Social link list (footer, nav, contact, about)
│   └── .htaccess            # Protects photoshoots.json only
└── admin/
    ├── index.html      # Admin SPA (6-tab interface)
    ├── server.js       # Node.js API server — port 3002 (local development)
    └── api.php         # PHP API backend — all same routes (GoDaddy production)
```

## IIS Setup
- Site: **Tay Photo Studio** on port 80
- Root: `C:\inetpub\tayphotostudio`
- IIS modules: static files only (no ASP, no URL Rewrite, no CGI)
- Default Web Site moved to port 8888 (stopped)

## Dual-environment design

The site auto-detects its environment in JavaScript:
```javascript
var isLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
```
- **Local (IIS + Node.js):** API calls go to `http://localhost:3002` with Bearer token auth
- **GoDaddy (Apache + PHP):** API calls go to `api.php?r=/api/...` with PHP session cookie auth

Both backends implement identical routes and data formats. The same `data/`, `images/`, and admin panel work in both environments.

## Node.js Admin API — port 3002 (local development)
- Entry: `C:\inetpub\tayphotostudio\admin\server.js`
- Auto-start: Windows Scheduled Task named **TayPhotoAdmin** (runs as SYSTEM on boot)
- Admin credentials: username `admin`, password `support*1`
- Admin session TTL: 30 minutes (in-memory token map)
- Customer session TTL: 8 hours (separate in-memory token map)

## PHP Admin API — `admin/api.php` (GoDaddy production)
- Single file routing via `?r=/api/some/path` query parameter
- Auth via PHP sessions (`session_name('tay_admin')`)
  - Admin: `$_SESSION['admin_exp']` — 30-minute TTL, refreshed on each request
  - Gallery: `$_SESSION['gallery_shoot_id']` + `$_SESSION['gallery_exp']` — 8-hour TTL
- On login, returns `{token: "session"}` — JS stores this placeholder for state tracking
- Same password hashing as Node.js: `sha256(password + shootId)`
- Photo streaming via `readfile()` with proper MIME headers
- `images/photoshoots/` protected by `.htaccess` (Deny from all) — photos served through API only
- `data/photoshoots.json` protected by `data/.htaccess`

### Extra PHP-only route
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/check-session` | Returns `{ok:true}` if admin session valid (used for auto-login on page load) |
| GET | `/api/photoshoots/:id/photo/:filename` | Serve shoot photo with admin auth (admin panel thumbnail display) |

### API endpoints — Admin (require admin Bearer token)
| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/login` | `{ username, password }` → `{ token }` |
| POST | `/api/logout` | Invalidate admin session |
| GET | `/api/photos` | Array of portfolio photo objects |
| POST | `/api/upload` | `{ filename, data: base64 }` → add portfolio photo |
| PUT | `/api/photos/:filename` | Update `{ featured, categories, alt }` |
| DELETE | `/api/photos/:filename` | Remove photo + file |
| GET | `/api/settings` | Full site-settings.json |
| PUT | `/api/settings` | Replace site-settings.json |
| POST | `/api/upload-site-asset` | `{ slot?, filename, data: base64 }` → saves to `images/site/` |
| GET | `/api/photoshoots` | Array of all photoshoot records |
| POST | `/api/photoshoots` | Create shoot: `{ name, date, username, password }` → `{ id, ... }` |
| PUT | `/api/photoshoots/:id` | Update `{ name, date, username, password? }` |
| DELETE | `/api/photoshoots/:id` | Delete shoot record + all photos in `images/photoshoots/{id}/` |
| POST | `/api/photoshoots/:id/upload` | `{ filename, data: base64 }` → add photo to shoot |
| DELETE | `/api/photoshoots/:id/photos/:filename` | Remove one photo from shoot |

### API endpoints — Customer gallery (require customer Bearer token or `?token=`)
| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/gallery/login` | `{ username, password }` → `{ token, shootId, name, date }` |
| POST | `/api/gallery/logout` | Invalidate customer session |
| GET | `/api/gallery/photos` | Array of photo filenames for authenticated shoot |
| GET | `/api/gallery/photo/:filename` | Stream photo file; `?download=1` → attachment |

## Data formats

### data/photoshoots.json — array of shoot objects
```json
[
  {
    "id": "a1b2c3d4e5f6a7b8",
    "name": "Smith Family — May 2026",
    "date": "2026-05-15",
    "username": "smithfamily",
    "passwordHash": "<sha256(password + id)>",
    "photos": ["DSC001.jpg", "DSC002.jpg"],
    "createdAt": "2026-05-20T12:00:00.000Z"
  }
]
```
- Password is hashed as `sha256(plaintext + shootId)` — shoot ID is the salt
- Photo files live at `images/photoshoots/{id}/{filename}` — served only through authenticated API, not directly via IIS
- Customer gallery link format: `http://{host}/gallery/?u={username}`

### data/portfolio.json — array of objects
```json
[
  {
    "filename": "960x960_thegirl.jpg",
    "alt": "Portrait",
    "featured": true,
    "categories": ["portraits"]
  }
]
```
- `featured: true` → shown on homepage
- `categories` → used for filter buttons on portfolio page

### data/site-settings.json
```json
{
  "logo": {
    "type": "text",        // "text" | "image" | "both"
    "image": null,         // filename in images/site/
    "text": "Tay Photo Studio"
  },
  "siteImages": {
    "homeHero": null,      // overrides inline style on index.html hero
    "homeCta": null,
    "aboutHero": null,
    "aboutStory": null,    // overrides <img> src on about page
    "pricesHero": null,
    "contactHero": null,
    "portfolioHero": null
  }
}
```
When a slot value is `null`, the page uses its hardcoded fallback image.

## Design system
- Theme: bold/dramatic dark — black background, gold accents
- CSS variables: `--bg: #080808`, `--surface: #111`, `--gold: #c89b3c`
- Fonts: Playfair Display (serif headings) + Inter (sans body)
- Portfolio grid: CSS `columns: 3` masonry (no fixed aspect ratios)
- Animations: IntersectionObserver fade-ins (`.fade-in` → `.visible`)

## Page-specific data-slot attributes
Each hero background and the about story image carry `data-slot="<key>"`. `scripts/site.js` reads `data/site-settings.json` and swaps the image if a custom one is configured:
- `index.html` hero → `homeHero`
- `index.html` CTA → `homeCta`
- `about.html` hero → `aboutHero`
- `about.html` story `<img>` → `aboutStory`
- `prices.html` hero → `pricesHero`
- `contact.html` hero → `contactHero`
- `portfolio.html` hero → `portfolioHero`

## Admin panel tabs
1. **Portfolio** — upload photos (drag-drop or browse), toggle featured, add/remove category tags, delete
2. **Client Galleries** — create/manage/delete photoshoot sections; set per-shoot username+password; upload/delete shoot photos; copy shareable gallery link
3. **Pages** — edit About Us text (bio, heading, quote, stats) and Services text + pricing table; changes save to `data/page-content.json` and take effect on next page load
4. **Social Links** — add/edit/delete social links; changes save to `data/social-links.json` and update every footer, mobile nav, contact page, and About page automatically
5. **Site Images** — upload custom images per slot (7 slots)
6. **Logo** — switch logo type (text/image/both), upload logo image, edit logo text

## Dynamic content system
`scripts/site.js` fetches three data files on every page load:
- `data/site-settings.json` → logo + hero image overrides (via `data-slot`)
- `data/social-links.json` → social link lists (via `data-social-links`)
- `data/page-content.json` → page text + pricing (via `data-content`; only fetched if page has `[data-content]` elements)

### `data-content` keys
| Key | Element | Page |
|-----|---------|------|
| `about.storyHeading` | h2 | about.html |
| `about.bio` | div | about.html — blank lines = paragraphs, `*text*` = italic |
| `about.quote` | blockquote p | about.html |
| `about.quoteCite` | cite | about.html |
| `about.stats` | div.stats-grid | about.html — replaces with rendered stat-block divs |
| `services.introQuote` | p.intro-quote | prices.html |
| `services.introBody` | div | prices.html |
| `services.pricing` | div.pricing-grid | prices.html — shows `[data-pricing-section]` only if rows have a price |
| `services.customNote` | p | prices.html |

## Customer gallery (`/gallery/`)
- Customers log in with username + password set by admin per photoshoot
- Token stored in `localStorage` for 8-hour sessions (persists across tab close/reopen)
- Auto-validates token on page load to restore session without re-login
- Masonry photo grid with hover overlay; lightbox with prev/next (arrow keys), download button
- `?u=username` query param pre-fills the username field (for sharing direct links)
- Sign-out invalidates server-side session and clears localStorage

## Contact form (`contact.php`)
PHP file that must be uploaded alongside `contact.html` on GoDaddy. Handles both GET (returns CAPTCHA question) and POST (validates and sends email).

- **Recipient:** `photo@daliadesign.ca`
- **From:** `noreply@daliadesign.ca`
- **CAPTCHA:** Stateless math question (`A + B = ?`) signed with HMAC-SHA256. No sessions, no external API. Token valid for up to 2 hours.
- **Honeypot:** Hidden `<input name="website">` — bots fill it, humans don't; server rejects filled submissions
- **Header injection protection:** `preg_replace('/[\r\n\t]/', ...)` on name, `FILTER_SANITIZE_EMAIL` on email
- **Requires PHP** — works on GoDaddy shared hosting (cPanel). Does NOT work on local IIS unless PHP is installed.

## Starting the admin server manually (local)
```
node C:\inetpub\tayphotostudio\admin\server.js
```

## Restarting after changes to server.js (local)
```
# In bash (WSL/Git Bash):
pid=$(netstat -ano | grep ':3002' | grep LISTEN | awk '{print $5}' | head -1)
taskkill //F //PID $pid
node "C:/inetpub/tayphotostudio/admin/server.js" &
```

## GoDaddy deployment (upload via cPanel File Manager or FTP)

Upload everything **except** `admin/server.js` (Node.js won't run on shared hosting):
```
index.html, portfolio.html, about.html, prices.html, contact.html, contact.php
gallery/index.html
stylesheets/redesign.css
scripts/site.js
images/portfolio/*          (all portfolio photos)
images/site/*               (custom uploaded site images)
images/photoshoots/.htaccess
images/favicon/*
data/portfolio.json
data/site-settings.json
data/page-content.json
data/social-links.json
data/photoshoots.json       (keep existing client data)
data/.htaccess
admin/index.html
admin/api.php
```

Do NOT upload `admin/server.js` — it won't execute on Apache/PHP hosting.

After upload, test:
1. Visit `/admin/` → login with `admin` / `support*1`
2. Visit `/gallery/` → log in as a test client
3. Contact form → requires PHP `mail()` to be enabled on GoDaddy
