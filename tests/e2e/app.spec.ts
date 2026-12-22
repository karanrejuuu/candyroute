import { expect, test, type Page } from "@playwright/test";

const FRESH = "http://localhost:3202";

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("PIN").fill("1234");
  await page.getByRole("button", { name: "Open" }).click();
  await expect(page.getByRole("heading", { name: "Demo Candy Supply" })).toBeVisible();
}
const openShop = async (page: Page, name: string) => {
  await page.goto(`/shops?q=${encodeURIComponent(name)}`);
  await page.getByRole("link", { name }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
};

test("nothing is visible or changeable without the PIN", async ({ page, request }) => {
  await page.goto("/shops");
  await expect(page).toHaveURL(/login/);
  expect((await request.post("/api/act/saveShop", { data: { id: null, shop: { name: "X" } } })).status()).toBe(401);
  expect((await request.get("/api/export/backup")).status()).toBe(401);
  await page.getByLabel("PIN").fill("9999");
  await page.getByRole("button", { name: "Open" }).click();
  await expect(page.getByText("That PIN is not right")).toBeVisible();
});

test("requests from other sites are blocked", async ({ page }) => {
  await signIn(page);
  const r = await page.request.post("/api/act/setShopActive", { headers: { origin: "https://evil.example" }, data: { id: 1, active: false } });
  expect(r.status()).toBe(403);
});

test("call, note, order, deliver, collect money", async ({ page }) => {
  await signIn(page);
  await openShop(page, "Royal Medical & General");
  await page.getByRole("button", { name: "Log call" }).click();
  const call = page.getByRole("dialog");
  await call.getByLabel("What did they say?").fill("Ginger finished, peanut 4 left. Send 20 each today.");
  await call.getByRole("button", { name: "Fill in the form" }).click();
  await expect(call.getByText("Used the simple reader instead")).toBeVisible();
  await expect(call.getByLabel("Ginger candy left", { exact: true }).last()).toHaveValue("0");
  await expect(call.getByLabel("Peanut candy left", { exact: true }).last()).toHaveValue("4");
  await call.getByRole("button", { name: "Save call and order" }).click();
  await expect(call).toBeHidden();
  await expect(page.getByRole("heading", { name: "Delivery today" })).toBeVisible();

  await page.goto("/round");
  await page.getByRole("button", { name: /Find the shortest order|Plan again/ }).click();
  await expect(page.getByText("Best order set.")).toBeVisible();
  const stop = page.getByRole("listitem").filter({ hasText: "Royal Medical & General" });
  await stop.getByRole("button", { name: "Mark delivered" }).click();
  const deliver = page.getByRole("dialog");
  await deliver.getByLabel("Money received (₹)").fill("1000");
  await deliver.getByRole("button", { name: "UPI" }).click();
  await expect(deliver.getByText("they owe ₹800")).toBeVisible();
  await deliver.getByRole("button", { name: "Save as delivered" }).click();
  await expect(page.getByRole("heading", { name: "Done today" })).toBeVisible();

  await openShop(page, "Royal Medical & General");
  await expect(page.getByText("₹800", { exact: true })).toBeVisible();
  await expect(page.getByText("Paid ₹1,000 by UPI")).toBeVisible();
});

test("a delivery marked with no signal is sent once when signal returns", async ({ page, context }) => {
  await signIn(page);
  await page.goto("/round");
  const stop = page.getByRole("listitem").filter({ hasText: "City Bakery" });
  // The second visit goes through the service worker, which saves the page.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await stop.getByRole("button", { name: "Mark delivered" }).click();
  await context.setOffline(true);
  await page.getByRole("button", { name: "Save as delivered" }).click();
  await expect(page.getByText("City Bakery is saved on this phone")).toBeVisible();
  await expect(stop.getByText("Waiting for signal")).toBeVisible();
  await page.reload();
  await expect(stop.getByText("Waiting for signal")).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText("saved on this phone")).toBeHidden({ timeout: 25_000 });
  await openShop(page, "City Bakery");
  await expect(page.getByRole("heading", { name: /^Delivery/ })).toHaveCount(0);
});

test("the assistant proposes and only approval changes anything", async ({ page }) => {
  await signIn(page);
  await page.goto("/ask");
  await page.getByLabel("Your question").fill("send green leaf 15 ginger");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(page.getByText("waiting for your approval")).toBeVisible();
  const card = page.getByRole("heading", { name: /Deliver 15 Ginger candy to Green Leaf Mart/ });
  await expect(card).toBeVisible();

  const other = await page.context().newPage();
  await openShop(other, "Green Leaf Mart");
  await expect(other.getByRole("heading", { name: /^Delivery/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("Approved and saved")).toBeVisible();
  await other.reload();
  await expect(other.getByRole("heading", { name: "Delivery in 2 days" })).toBeVisible();
});

test("a shop name with HTML in it stays text on the map", async ({ page }) => {
  await signIn(page);
  await page.goto("/shops/new");
  await page.getByLabel("Shop name").fill("<img src=x onerror=alert(1)>");
  await page.getByLabel(/Paste a Google Maps link/).fill("https://www.google.com/maps/@18.60,73.95,15z");
  await expect(page.getByText("Set at 18.6, 73.95")).toBeVisible();
  let alerted = false;
  page.on("dialog", (d) => { alerted = true; void d.dismiss(); });
  await page.getByRole("button", { name: "Save shop" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("<img src=x onerror=alert(1)>");
  await page.goto("/round?show=all");
  await page.getByTitle("<img src=x onerror=alert(1)>").dispatchEvent("click");
  await expect(page.locator(".leaflet-popup-content strong")).toHaveText("<img src=x onerror=alert(1)>");
  expect(alerted).toBe(false);
});

test("a new user can set up and import shops", async ({ page }) => {
  await page.goto(`${FRESH}/`);
  await page.getByLabel("Choose a PIN (6 to 12 digits)").fill("246810");
  await page.getByRole("button", { name: "Start" }).click();
  await page.getByLabel("Business name").fill("Papa Candy");
  await page.getByRole("button", { name: "Save and add shops" }).click();
  await page.getByLabel("Or paste from Excel or Google Sheets").fill("name,phone,area\nGanesh Stores,9000000001,Camp\n,123,");
  await page.getByRole("button", { name: "Add 2 shops" }).click();
  await expect(page.getByText("1 shop added.")).toBeVisible();
  await expect(page.getByText("Row 2 skipped")).toBeVisible();
  await page.goto(`${FRESH}/`);
  await expect(page.getByRole("heading", { name: "1 to call" })).toBeVisible();
  await page.goto(`${FRESH}/ask`);
  await expect(page.getByText("The assistant needs an AI key.")).toBeVisible();
});

test("every page fits a small phone without errors", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e)));
  page.on("console", (m) => m.type() === "error" && !/tile\.openstreetmap|ERR_/.test(m.text() + m.location().url) && problems.push(m.text()));
  await page.setViewportSize({ width: 340, height: 700 });
  await signIn(page);
  for (const url of ["/", "/calls", "/round", "/round?show=all", "/shops", "/shops/6", "/shops/6/edit", "/shops/import", "/ask", "/settings"]) {
    await page.goto(url);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), url).toBeLessThanOrEqual(340);
  }
  expect(problems).toEqual([]);
});
