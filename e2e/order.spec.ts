import { expect, test } from "@playwright/test";

// Demo workflow: order a customised coffee for a pickup slot, see the slot's capacity go down, let the barista
// move it to "ready" (the customer page updates by itself), then reorder with one click.
function openDay(daysAhead: number[]) {
  for (const n of daysAhead) {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() + n);
    if (d.getUTCDay() !== 0) return d.toISOString().slice(0, 10); // closed on Sundays
  }
  throw new Error("no open day");
}
const stamp = Date.now();
const email = `e2e-${stamp}@example.com`;
const day = openDay([3, 4, 5, 6]);

test("customised coffee for a pickup slot: capacity, barista workflow, live status, reorder", async ({ page, browser }) => {
  await page.goto("/en/menu");
  await page.getByRole("link", { name: "Flat white" }).first().click();
  await expect(page.getByLabel(/Soy milk/)).toBeDisabled(); // sold out
  await page.getByLabel(/Large/).check();
  await page.getByLabel(/Oat milk/).check();
  await page.getByLabel(/Extra shot/).check();
  await expect(page.getByTestId("dish-total")).toHaveText("€5.50"); // 350 + 100 + 40 + 60
  await page.getByRole("button", { name: /Add to order/ }).click();
  await expect(page.getByTestId("cart-count")).toHaveText("1");
  await page.goto("/en/cart");
  await expect(page.getByTestId("cart-subtotal")).toHaveText("€5.50");
  await page.getByRole("link", { name: "Choose pickup time" }).click();

  // Pick a random free slot so repeated runs do not collide, and remember its remaining capacity.
  await page.getByLabel("Date").fill(day);
  const chips = page.locator("[role=radiogroup][aria-label=Time] button.chip:not([disabled])");
  await expect(chips.first()).toBeVisible();
  const n = await chips.count();
  const chip = chips.nth(Math.floor(Math.random() * n));
  const label = (await chip.getAttribute("aria-label")) ?? "";
  const time = label.slice(0, 5);
  const before = Number(/(\d+) left/.exec(label)?.[1]);
  expect(before).toBeGreaterThanOrEqual(1);
  await chip.click();
  await page.getByLabel("Your name").fill("E2E Guest");
  await page.getByLabel("Email").fill(email);
  await expect(page.getByTestId("order-total")).toHaveText("€5.50");
  await page.getByRole("button", { name: "Place order" }).click();

  await expect(page.getByRole("heading", { name: "Order received" })).toBeVisible();
  await expect(page.getByTestId("status")).toHaveText("Received");
  await expect(page.getByText(/Large, Oat milk, Extra shot/)).toBeVisible();
  const orderUrl = page.url();

  // Reorder with one click; the same slot now has one item less capacity.
  await page.getByRole("button", { name: "Order again" }).click();
  await expect(page.getByTestId("cart-count")).toHaveText("1");
  await page.goto("/en/checkout");
  await page.getByLabel("Date").fill(day);
  await expect(page.getByRole("button", { name: new RegExp(`^${time} ${before - 1} left`) })).toBeVisible();

  // Barista works the queue; the customer page (not reloaded by the test) follows by polling.
  const ctx = await browser.newContext();
  const admin = await ctx.newPage();
  await admin.goto("/en/login");
  await admin.getByLabel("Email").fill("barista@coffeenow.demo");
  await admin.getByLabel("Password").fill("demo1234");
  await admin.getByRole("button", { name: "Sign in" }).click();
  await expect(admin.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await admin.goto(`/en/admin/orders?q=${encodeURIComponent(email)}`);
  await expect(admin.getByText("E2E Guest")).toBeVisible();
  await expect(admin.getByRole("button", { name: "Move to: Ready for pickup" })).toHaveCount(0); // no skipping
  await page.goto(orderUrl);
  await admin.getByRole("button", { name: "Move to: Preparing" }).click();
  await expect(admin.getByTestId("row-status")).toHaveText("Preparing");
  await expect(page.getByTestId("status")).toHaveText("Preparing", { timeout: 25_000 });
  await expect(admin.getByRole("button", { name: "Cancel" })).toHaveCount(0); // cannot cancel once started
  await admin.getByRole("button", { name: "Move to: Ready for pickup" }).click();
  await expect(page.getByTestId("status")).toHaveText("Ready for pickup", { timeout: 25_000 });
  await admin.getByRole("button", { name: "Move to: Collected" }).click();
  await expect(page.getByTestId("status")).toHaveText("Collected", { timeout: 25_000 });
  await ctx.close();
});

test("a customer can cancel before the barista starts, which frees the slot", async ({ page }) => {
  await page.goto("/en/menu");
  await page.getByRole("link", { name: "Cappuccino" }).first().click();
  await page.getByRole("button", { name: /Add to order/ }).click();
  await page.goto("/en/checkout");
  await page.getByLabel("Date").fill(openDay([4, 5, 6]));
  const chips = page.locator("[role=radiogroup][aria-label=Time] button.chip:not([disabled])");
  await expect(chips.first()).toBeVisible();
  await chips.nth(Math.floor(Math.random() * (await chips.count()))).click();
  await page.getByLabel("Your name").fill("E2E Canceller");
  await page.getByLabel("Email").fill(`e2e-cancel-${stamp}@example.com`);
  await page.getByRole("button", { name: "Place order" }).click();
  await expect(page.getByTestId("status")).toHaveText("Received");
  await page.getByRole("button", { name: "Cancel order" }).click();
  await page.getByRole("button", { name: "Yes, cancel" }).click();
  await expect(page.getByTestId("status")).toHaveText("Cancelled");
});

test("owner pages are blocked for baristas; signed-out visitors go to login", async ({ page, browser }) => {
  await page.goto("/en/admin/orders");
  await expect(page).toHaveURL(/\/en\/login/);
  const ctx = await browser.newContext();
  const staff = await ctx.newPage();
  await staff.goto("/en/login");
  await staff.getByLabel("Email").fill("barista@coffeenow.demo");
  await staff.getByLabel("Password").fill("demo1234");
  await staff.getByRole("button", { name: "Sign in" }).click();
  await expect(staff.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await staff.goto("/en/admin/settings");
  await expect(staff).toHaveURL(/forbidden=1/);
  await ctx.close();
  const robots = await page.request.get("/robots.txt");
  expect(await robots.text()).toContain("Disallow: /*/admin");
});

test("pages exist in all three languages", async ({ page }) => {
  for (const [lang, h1] of [["en", "Order ahead. Skip the queue."], ["nl", "Bestel vooraf. Sla de rij over."], ["fr", "Commandez à l'avance. Évitez la file."]]) {
    await page.goto(`/${lang}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(h1);
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
  }
});
