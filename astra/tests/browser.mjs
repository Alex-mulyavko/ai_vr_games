import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { preview } from "vite";
const shots = "artifacts/screenshots/";
mkdirSync(shots, { recursive: true });
const server = await preview({ preview: { host: "127.0.0.1" } });
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 500 } });
  page.setDefaultTimeout(8000);
  page.on("response", (r) => {
    if (r.url().includes("/models/") && !r.ok() && r.status() !== 304) {
      console.error(r.url(), r.status());
      process.exitCode = 1;
    }
  });
  page.on("pageerror", (e) => {
    console.error(e);
    process.exitCode = 1;
  });
  page.on("console", (m) => {
    if (m.type() === "error" && !m.text().includes("404")) {
      console.error(m.text());
      process.exitCode = 1;
    }
  });
  await page.goto(server.resolvedUrls.local[0], { waitUntil: "networkidle" });
  await page.waitForSelector("canvas");
  await page.screenshot({ path: shots + "preview.png" });
  await page.click("main [data-mixer]");
  await page.screenshot({ path: shots + "mixer.png" });
  for (const [key, level] of Object.entries({
    wind: 21,
    cart: 48,
    nature: 92,
  })) {
    await page.locator("#volume-" + key).fill(String(level));
  }
  await page.reload({ waitUntil: "networkidle" });
  for (const [key, level] of Object.entries({
    wind: 21,
    cart: 48,
    nature: 92,
  })) {
    assert.equal(await page.inputValue("#volume-" + key), String(level));
  }
  await page.click("#settings");
  assert.equal(await page.locator("#effects input").count(), 10);
  for (const name of ["Performance", "High", "Ultra", "Balanced"]) {
    await page.selectOption("#preset", name);
    await page.waitForTimeout(400);
    assert.equal(await page.inputValue("#preset"), name);
    if (name === "High")
      await page.screenshot({ path: shots + "graphics.png" });
  }
  for (const check of await page.locator("#effects input").all()) {
    await check.click();
    assert.equal(await page.inputValue("#preset"), "custom");
    await check.click();
  }
  await page.selectOption("#shadows", "0");
  await page.reload({ waitUntil: "networkidle" });
  assert.equal(await page.inputValue("#shadows"), "0");
  await page.click("main [data-mixer]");
  await page.screenshot({ path: shots + "mixer.png" });
  for (const [key, level] of Object.entries({
    wind: 21,
    cart: 48,
    nature: 92,
  })) {
    await page.locator("#volume-" + key).fill(String(level));
  }
  await page.reload({ waitUntil: "networkidle" });
  for (const [key, level] of Object.entries({
    wind: 21,
    cart: 48,
    nature: 92,
  })) {
    assert.equal(await page.inputValue("#volume-" + key), String(level));
  }
  await page.click("#settings");
  await page.selectOption("#preset", "High");
  await page.click("#graphics button");
  await page.click("main [data-supports]");
  await page.reload({ waitUntil: "networkidle" });
  for (const mode of ["Comfort", "Normal", "Extreme"]) {
    await page.getByText(mode, { exact: true }).click();
    assert.equal(
      await page.getAttribute("main [data-supports]", "aria-pressed"),
      "false",
    );
    await page.click("#go");
    await page.click("aside [data-mixer]");
    await page.click("#mixer button");
    await page.click("aside [data-supports]");
    assert.equal(
      await page.getAttribute("aside [data-supports]", "aria-pressed"),
      "true",
    );
    await page.click("aside [data-supports]");
    await page.click("#pause");
    if (mode === "Comfort") {
      const view = () =>
        page.screenshot({ clip: { x: 150, y: 145, width: 500, height: 160 } });
      const drag = async () => {
        await page.mouse.move(400, 250);
        await page.mouse.down();
        await page.mouse.move(600, 195, { steps: 5 });
        await page.mouse.up();
      };
      const initial = await view();
      await page.click("#look button:first-child");
      await drag();
      assert(!initial.equals(await view()), "mouse drag should turn camera");
      await page.keyboard.press("r");
      assert(initial.equals(await view()), "R should restore camera");
      await drag();
      await page.keyboard.press("m");
      await drag();
      assert(initial.equals(await view()), "fixed view should ignore dragging");
    }
    await page.getByText("Продолжить", { exact: true }).click();
    await page.click("#menu");
    console.log(mode, "OK");
  }
} finally {
  await browser.close();
  server.httpServer.close();
}
