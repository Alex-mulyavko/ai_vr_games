import assert from "node:assert/strict";
import {
  copyFile,
  stat,
  mkdir,
  mkdtemp,
  unlink,
  rmdir,
} from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

await mkdir("artifacts", { recursive: true });
const source = process.argv[2] ?? "standalone/standalone.html";
const size = (await stat(source)).size;
assert(size <= 12000000, "Standalone size over 12 MB: " + size);
const dir = await mkdtemp("artifacts/offline-");
const file = dir + "/standalone.html";
await copyFile(source, file);
const url = pathToFileURL(file);
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    offline: true,
    viewport: { width: 800, height: 500 },
  });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.message.slice(0, 250));
  });
  page.on("console", (m) => {
    if (m.type() === "error") {
      errors.push(m.text());
      console.error(m.text().slice(0, 200));
    }
  });
  page.on("request", (r) => {
    if (
      !r.url().startsWith("blob:") &&
      !r.url().startsWith("data:") &&
      r.url().split("?")[0] !== url.href
    )
      errors.push(r.url());
  });
  await page.addInitScript(() => {
    window.assets = [];
    const create = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (blob) => {
      window.assets.push(blob.type);
      return create(blob);
    };
    window.decoded = 0;
    const decode = BaseAudioContext.prototype.decodeAudioData;
    BaseAudioContext.prototype.decodeAudioData = async function (...args) {
      const data = await decode.apply(this, args);
      window.decoded++;
      return data;
    };
  });
  await page.goto(url.href);
  await page.click("#settings");
  await page.selectOption("#preset", "High");
  await page.click("#graphics button");
  for (const map of ["valley", "polar"]) {
    if (map === "polar")
      await Promise.all([
        page.waitForNavigation(),
        page.selectOption("#biome", map),
      ]);
    assert.equal(await page.inputValue("#biome"), map);
    await page.getByText("Extreme", { exact: true }).click();
    await page.click("#go");
    await page.waitForTimeout(1300);
    console.log(
      map,
      await page.evaluate(() => [window.assets.length, window.decoded]),
    );
    await page.waitForFunction(
      (count) => window.decoded === 4 && window.assets.length >= count,
      map === "polar" ? 27 : 23,
    );
    await page.click("#menu");
    assert.deepEqual(errors, []);
  }
} finally {
  await browser.close();
  await unlink(file);
  await rmdir(dir);
}
