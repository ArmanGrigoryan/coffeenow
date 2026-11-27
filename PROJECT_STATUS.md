# PROJECT_STATUS – 07 CoffeeNow

**Status:** complete except the limitations below.

## Links
- Repo: https://github.com/ArmanGrigoryan/coffeenow (branch `main`)
- Live demo: https://coffeenow.vercel.app (Vercel Hobby + Neon free Postgres, eu-central-1)
- Demo logins (fake): `owner@coffeenow.demo` (owner), `barista@coffeenow.demo` (barista), password `demo1234`

## Architecture
Built on the DineFlow foundation (menu with modifier groups, weekday opening hours, 15-minute slots, advisory lock per day) with pickup only and **capacity counted in items per slot** (`Setting.capacityPerSlot`, `Order.itemCount`). Workflow received -> preparing -> ready -> collected. Barista queue and customer tracking use `AutoRefresh` polling. Baristas may toggle option availability; owners edit menu, hours and capacity.

## Verified (actually run)
- `npx vitest run`: 20 passed (hours/slots, pickup time validation incl. cut-off/too soon/closed/too far, modifier validation for size/milk/extras, server pricing 550 x 2, client price ignored, unavailable item, capacity decreasing 0 -> 3 -> rejects a 2-item order when 1 left -> exactly fills -> next slot free -> cancel frees items, 4 simultaneous orders for capacity 2 -> exactly 2 succeed, workflow with timestamps, no cancel once preparing).
- Playwright e2e locally: 4 passed (customise flat white with disabled soy, total EUR 5.50, pickup slot chosen with remaining capacity, capacity of the same slot drops by one after ordering, reorder with one click, barista moves preparing -> ready -> collected and the customer page updates by itself, no step skipping, no cancel once started; customer cancel before start; barista blocked from owner pages; EN/NL/FR homepages).
- Playwright e2e against the production URL: 4 passed.
- `npm run build`, `npx tsc --noEmit`, `npx eslint src prisma` clean; `node scripts/check-i18n.mjs` ok.

## Known limitations
- No emails/payments (simulated). Polling instead of WebSockets. Times are UTC wall-clock. No customer accounts.
- No menu item create/delete UI. No photos. The "estimated pickup time" is the chosen slot (no per-order queue estimate).
- Accessibility audit / Lighthouse not run; layouts not screenshot-reviewed.
- Demo and production share one Neon database; `npx prisma db seed` resets it. E2E runs leave a few `e2e-*@example.com` orders behind.

## Next action
Project 08 (CakeStudio).
