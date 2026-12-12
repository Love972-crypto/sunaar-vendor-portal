# Sunaar Bullion – Phone Vendor Portal

A mobile-first, installable web app that lets Sunaar's bullion vendors report every confirmed **BUY** order from their phone. Each report is signed on the device, kept safely on the phone until it is delivered, and then forwarded to a collector service that records it in the business's Google Sheet.

![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)
![vinext](https://img.shields.io/badge/vinext-Next.js%20API%20on%20Vite-000000?logo=nextdotjs&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind%20CSS-4-06B6D4?logo=tailwindcss&logoColor=white)
![Node](https://img.shields.io/badge/Node.js-%E2%89%A522.13-339933?logo=nodedotjs&logoColor=white)

---

## What problem it solves

Vendors in the Sunaar bullion network place BUY orders on the bullion supplier's trading website (Arihant). The business needs a clean record of every one of those orders, with the right vendor attached, and **no duplicate rows** when the same order is reported twice (for example, once from a PC and once from a phone).

This portal gives each vendor a simple phone screen to do exactly that:

1. Confirm the BUY on the supplier's site.
2. Type the order ID, product, quantity and rate into the portal.
3. Check the details and press **Confirm & save**.

The portal takes care of the rest: it signs the report with a key that only that phone holds, stores it locally, sends it to the collector, and shows the vendor a clear result (saved, already saved, mismatch, or pending).

**Who uses it:** vendors on their phones (the UI text is in simple Hinglish), and the business owner/admin who receives the reports in Google Sheets through the collector.

> This repository contains only the phone portal and its small server proxy. The **collector** (an external webhook workflow that checks tokens and writes to Google Sheets) is a separate service and is not part of this repo.

---

## Features

| Feature | What it does |
| --- | --- |
| Vendor sign-in | Vendor enters a Vendor ID and a 4–8 digit PIN. The collector checks them and returns a session token. |
| Device pairing | On first use the phone creates its own ECDSA P-256 key pair in IndexedDB. The private key is stored as non-extractable; the public key is sent during sign-in so the collector can recognise the device. |
| Signed BUY reports | Every report is wrapped in an "envelope" (event ID, device ID, vendor, sequence number, trade details), turned into canonical JSON, and signed with the phone's private key. |
| Two-step entry | Step 1: fill in order ID, product, quantity and rate (with a live total). Step 2: review everything and tick "I have matched the details" before saving. |
| Input checks | Order IDs are cleaned and upper-cased; product, quantity and price are validated in the browser before anything is sent. |
| Offline-safe queue | Reports are saved on the phone first (status **Sync pending**). If the network or collector is down, nothing is lost. The last 100 reports are kept. |
| Automatic retry | When the phone comes back online, pending reports are re-sent in sequence order. There is also a manual **Retry** button. |
| Clear result states | Each report ends up as **Sheet me saved**, **Already saved** (duplicate), **Details mismatch** (same order ID, different details), **Help needed** (rejected), or **Sync pending**. |
| Safe sign-out | You cannot sign out, or switch to a different Vendor ID, while reports are still pending. This stops reports being lost or sent under the wrong vendor. |
| Session expiry | If the collector answers 401/403, the session is marked expired and the vendor is asked to sign in again; the pending report stays on the phone. |
| Home dashboard | Shows today's saved reports and total quantity (India time), the latest report, a "3 simple steps" guide, and a button to open the supplier's live-rates page. |
| Orders ledger | Lists all reports sent from this phone, with search (order ID or product) and filters (All, Saved, Pending, Help needed). |
| Installable app | Ships a web app manifest (standalone, portrait) and Apple web-app metadata so vendors can add it to their home screen. |
| Server-side proxy | The browser never talks to the collector directly. Two API routes forward requests and add protections (see below). |
| Security reminder | Every screen reminds vendors that Sunaar never asks for their supplier password, OTP or payment details. |

---

## How it works

```mermaid
flowchart LR
    V["Vendor's phone<br/>React UI"] --> K["Device key<br/>ECDSA P-256 in IndexedDB"]
    V --> Q["Local report queue<br/>localStorage"]
    V -->|"POST /api/vendor/auth"| P["Server proxy<br/>app/api/vendor/_proxy.ts"]
    Q -->|"POST /api/vendor/report<br/>Bearer token"| P
    P -->|"auth webhook"| C["External collector<br/>webhook workflow"]
    P -->|"events webhook"| C
    C --> G["Google Sheet<br/>BUY records"]
    C -->|"status code"| P
    P -->|"JSON result"| V
```

Step by step:

1. **App loads.** `app/page.tsx` reads any saved session and saved reports from `localStorage` and listens for online/offline events.
2. **Sign in.** The vendor types a Vendor ID and PIN. `loginVendor()` in `app/lib/secure-client.ts` gets (or creates) the phone's key pair, then posts `{ kind: "PAIR_DEVICE", vendorCode, pin, deviceId, publicKeyJwk }` to `/api/vendor/auth`.
3. **Proxy forwards the sign-in.** The route in `app/api/vendor/auth/route.ts` calls `proxyCollector(request, "auth")`. The proxy checks the request comes from the same origin, applies a sign-in rate limit, checks the body size and JSON, and forwards it to the collector's auth webhook.
4. **Session saved.** The collector replies with a token, vendor details, an expiry time and the last sequence number it has seen. The portal stores the session and moves its own sequence counter forward so numbers never go backwards.
5. **Create a report.** The vendor fills the form, reviews it and confirms. `createReport()` builds the envelope (`schemaVersion`, `eventId`, `deviceId`, `vendorId`, `sequence`, `source: SUNAAR_PHONE_MANUAL`, and a `trade` block with `side: BUY`), signs its canonical JSON, and saves it on the phone as `PENDING_SYNC`.
6. **Deliver the report.** The signed envelope is posted to `/api/vendor/report` with `Authorization: Bearer <token>`. The proxy checks the token format and forwards it to the collector's events webhook.
7. **Read the answer.** The collector's response code decides the final status: saved, duplicate, conflict, rejected, or still pending (for network errors or other failures).
8. **Retry later if needed.** When the phone is online again (or the vendor taps Retry), `syncPending()` re-sends pending reports oldest-first and stops at the first one that still fails, so order is preserved.

### Collector contract (for anyone running their own collector)

The portal expects the collector to behave like this:

| Request | Successful response | Other responses the portal understands |
| --- | --- | --- |
| Auth (`kind: PAIR_DEVICE`) | JSON with `token` (32–256 chars, letters/digits/`_`/`-`), `vendor` (`id`, `code`, `name`, optional `mobileMasked`), optional `expiresAt`, optional `lastSequence` | Any non-OK status with a `message` is shown to the vendor |
| Report (signed envelope + `signature`) | `code: "REPORTED"` and `status: "REPORTED"` | `409` + `EVENT_DUPLICATE`, or OK + `ORDER_DUPLICATE` → duplicate; `ORDER_ID_CONFLICT` / `ORDER_CONFLICT` / `ORDER_DETAILS_CONFLICT` → conflict; `401`/`403` → session expired; `400`/`404`/`413`/`422` → rejected |

### What the server proxy protects

- **Same-origin only:** requests with a different `Origin` header get `403`.
- **Sign-in rate limit:** 12 attempts per 15 minutes per client IP (kept in memory, so it is per worker instance).
- **Size limits:** 12 KB for sign-in, 20 KB for reports.
- **Token format check:** reports without a valid-looking bearer token get `401` before reaching the collector.
- **No redirects:** the upstream call uses `redirect: "error"`.
- **No caching:** every response has `Cache-Control: no-store`, `nosniff` and `no-referrer` headers.
- **Collector down:** the proxy returns `503` and the report stays pending on the phone.

---

## Tech stack

| Layer | Technology |
| --- | --- |
| UI | React 19 (client component), plain CSS in `app/globals.css` with Tailwind CSS 4 via PostCSS |
| App framework | [vinext](https://github.com/cloudflare/vinext) – the Next.js App Router API running on Vite 8 |
| Runtime | Cloudflare Workers (`worker/index.ts`), built with `@cloudflare/vite-plugin` and Wrangler |
| Language | TypeScript 5.9 |
| Browser APIs | Web Crypto (ECDSA P-256, SHA-256), IndexedDB, localStorage, `navigator.onLine` |
| Database (optional) | Drizzle ORM + Cloudflare D1 scaffolding – present but **not used** by the portal (schema is empty) |
| Tests | Node.js built-in test runner (`node --test`) |
| Linting | ESLint 9 with TypeScript, React, React Hooks, jsx-a11y and Next.js rules |

---

## Run it locally

### Prerequisites

- Node.js **22.13.0 or newer**
- npm

### Commands

```bash
npm install        # install dependencies
npm run dev        # start the local dev server (vinext dev)
npm run build      # production build into dist/
npm run start      # serve the production build (vinext start)
npm run lint       # run ESLint
npm test           # build, then run the tests in tests/
npm run db:generate  # generate Drizzle migrations (only if you add tables)
```

Open the URL that `npm run dev` prints. You will see the sign-in screen. Signing in only works if the collector service the proxy points to is reachable and knows your Vendor ID and PIN.

---

## Configuration

This app does **not** read any environment variables of its own.

| Setting | Where | Meaning |
| --- | --- | --- |
| `COLLECTOR_ORIGIN` | constant at the top of `app/api/vendor/_proxy.ts` | Base URL of the collector service. The proxy appends the auth and events webhook paths to it. Change this to point at your own collector. |
| Auth / events webhook paths | `proxyCollector()` in the same file | The two collector endpoints used for sign-in and for reports. |
| `AUTH_WINDOW_MS`, `AUTH_LIMIT` | same file | Sign-in rate limit window and attempt count. |
| `ARIHANT_URL` | top of `app/page.tsx` | The supplier live-rates page opened by the "Open Arihant" button. |
| `.openai/hosting.json` | repo root | Hosting manifest. Declares optional D1 and R2 bindings; both are `null` in this project. |

`.gitignore` ignores all `.env*` files, so if you add secrets later keep them there, never in source.

---

## Tests

`npm test` first runs a full build, then:

- **`tests/rendered-html.test.mjs`** – loads the built worker from `dist/server/index.js`, renders `/`, and checks the page title, the Sunaar branding and the loading message. It also checks that the starter preview was removed and that the manifest is installable (`display: "standalone"`).
- **`tests/collector-origin.test.mjs`** – reads `_proxy.ts` and checks that the collector origin is a pinned HTTPS address, that no plain `http://` URL is used, and that redirects are refused. If you change `COLLECTOR_ORIGIN`, update this test too.

---

## Deploy

`npm run build` produces a Cloudflare Worker bundle in `dist/`. The worker entry (`worker/index.ts`) serves the app and also handles `/_vinext/image` for image optimisation. A small Vite plugin (`build/sites-vite-plugin.ts`) copies `.openai/hosting.json` and the `drizzle/` folder into `dist/.openai/` so the hosting platform can read them. There is no `wrangler.jsonc`; local bindings are simulated in `vite.config.ts`.

---

## Folder map

```text
.
├── app/
│   ├── page.tsx                 # The whole phone UI: sign-in, home, report form, review, result, orders, bottom nav
│   ├── layout.tsx               # HTML shell, page title, social/Apple web-app metadata, viewport
│   ├── manifest.ts              # Web app manifest (installable, standalone, portrait)
│   ├── globals.css              # All styles for the portal
│   ├── lib/
│   │   └── secure-client.ts     # Browser logic: device keys, signing, session, report queue, sync
│   ├── api/vendor/
│   │   ├── _proxy.ts            # Shared proxy to the collector with origin, rate-limit and size checks
│   │   ├── auth/route.ts        # POST /api/vendor/auth  -> collector sign-in webhook
│   │   └── report/route.ts      # POST /api/vendor/report -> collector events webhook
│   └── chatgpt-auth.ts          # Optional sign-in helpers left from the starter template (not used by the portal)
├── worker/index.ts              # Cloudflare Worker entry (image optimisation + app router)
├── build/sites-vite-plugin.ts   # Copies hosting manifest and migrations into dist/.openai after build
├── db/                          # Drizzle + D1 helpers; schema is intentionally empty
├── drizzle/                     # Drizzle migration journal (no migrations yet)
├── examples/d1/                 # Optional example "notes" API using D1 (not wired into the app)
├── public/                      # Brand mark, favicon and social preview image
├── tests/                       # Node test runner tests (rendered HTML + collector origin)
├── .openai/hosting.json         # Hosting manifest (D1/R2 bindings set to null)
├── vite.config.ts               # vinext + Cloudflare plugin config, local binding simulation
├── drizzle.config.ts            # Drizzle Kit config (SQLite dialect)
├── eslint.config.mjs            # Lint rules
└── package.json                 # Scripts and dependencies
```

---

## Good to know

- **You need a collector.** Without a running collector at `COLLECTOR_ORIGIN` that understands the contract above, sign-in fails and reports stay "Sync pending" forever. The collector, the vendor list and PINs, and the Google Sheet all live outside this repo.
- **Data lives on the phone.** Sessions and reports are in `localStorage`; the signing key is in IndexedDB. Clearing the browser's site data removes pending reports and the device key (the phone will pair again as a new device on next sign-in).
- **One phone, one key.** The device ID is derived from the public key, so each browser/phone is a separate device to the collector.
- **Sequence numbers only go up.** After sign-in, the local counter is set to the higher of the phone's value and the collector's `lastSequence`.
- **Rate limit is per worker instance.** The sign-in limit is kept in memory, so it resets when the worker restarts and is not shared across instances.
- **Self-reported data.** Reports are marked `confidence: SELF_REPORTED` and `mode: MANUAL`; the portal does not read anything from the supplier's site itself.
- **The D1/Drizzle files are scaffolding.** The portal does not use a database; you only need `npm run db:generate` if you add tables to `db/schema.ts`.
