# CoffeeNow – cafe preorder and pickup demo

A demo cafe website where customers customise a drink, choose a pickup time and collect it, with a live barista queue. **Fictional business, demo data only.**
Languages: English (default), Dutch, French (`/en`, `/nl`, `/fr`).

## What it does
- **Customer:** browse the menu with dietary and allergen labels (demo content, not an assurance), customise a drink with size, milk and extras (required single choices, extras with a maximum, sold-out options disabled), add to an order (kept in the browser), then pick a **pickup slot**. Each 15-minute slot shows how many items it can still take and slots that cannot fit your order are disabled. Payment is **simulated**. The private tracking link updates itself every few seconds (polling), allows cancelling until the barista starts, and has a one-click **Order again**.
- **Server-side rules:** every line is priced from the database (base + modifier prices); modifier minimum/maximum and availability are enforced; opening hours, cut-off before closing, minimum preparation time and the 7-day horizon are checked again when the order is placed; slot capacity is counted in **items** and enforced under an advisory lock per day, so simultaneous orders can never exceed the configured capacity. Cancelling frees the capacity.
- **Staff admin (`/en/admin`):** dashboard (orders in progress, orders today, sales estimate from demo data, popular drinks, **busy periods** by hour), the **barista queue** sorted by pickup time with one-click next step (received -> preparing -> ready -> collected; cancel only while still received; auto-refresh), menu (baristas can mark an option sold out during service; owners also edit price, availability and allergens), and for owners: opening hours, cut-off, preparation time and slot capacity, and the activity log.

## Stack
Next.js 16 (App Router) · TypeScript · Tailwind CSS 4 · PostgreSQL + Prisma 7 · Auth.js (credentials) · Zod · Vitest · Playwright

## Setup
```bash
npm install
cp .env.example .env        # fill DATABASE_URL, DIRECT_URL, AUTH_SECRET
npx prisma migrate deploy   # create tables
npx prisma db seed          # demo data (this also RESETS the database)
npm run dev
```
Local PostgreSQL option: `docker run -e POSTGRES_PASSWORD=pw -p 5432:5432 postgres:16`, then use `postgresql://postgres:pw@localhost:5432/postgres` for both URLs.

Demo logins (fake accounts, password `demo1234`): `owner@coffeenow.demo` (owner), `barista@coffeenow.demo` (barista).
**Reset the demo:** `npm run db:seed` wipes everything and recreates the demo data.

## Tests
```bash
npm test                    # unit + integration tests (integration tests use the database in .env; settings are restored afterwards)
npm run build && npx playwright test   # end-to-end workflow (BASE_URL=... to test a deployment)
node scripts/check-i18n.mjs # EN/NL/FR dictionaries have identical keys
```

## Deployment (free tier)
Vercel (Hobby) + Neon (free Postgres). Set `DATABASE_URL` (pooled), `DIRECT_URL`, `AUTH_SECRET`, `AUTH_TRUST_HOST=true`, `NEXT_PUBLIC_SITE_URL` in the Vercel project settings, then deploy.

## SEO and privacy notes
Unique titles/descriptions, canonical + hreflang, Open Graph, `sitemap.xml`, `robots.txt`, Schema.org JSON-LD (`CafeOrCoffeeShop` with opening hours generated from the real settings, `Menu`/`MenuSection`/`MenuItem` with offers and diet); no invented address, rating or phone. Cart, checkout, tracking, lookup, login and admin pages are `noindex`, disallowed in robots and not in the sitemap. Technical SEO does not guarantee rankings.
Only name and email are collected (plus an optional note). No card data. The privacy page is a placeholder to replace before real use. **Allergen and dietary data in the seed is sample content** that a real cafe must verify.

## Simulated / simplified
- No emails, no payments. Drink images are drawn illustrations. Live status uses polling (no WebSockets).
- Shop times are interpreted as UTC wall-clock (no timezone/DST handling). Customers are not accounts: "Order again" works from the private order link.
