import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { preview } from "vite";
const server = await preview({ preview: { host: "127.0.0.1" } });
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 500 } });
  page.setDefaultTimeout(8000);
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
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForSelector("canvas");
  await page.screenshot({ path: "preview.png" });
  for (const mode of ["Comfort", "Normal", "Extreme"]) {
    await page.getByText(mode, { exact: true }).click();
    await page.click("#go");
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
