import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";
import { curtainT, timeAt } from "../src/ride/extreme.ts";
import { createServer } from "vite";
import { chromium } from "playwright-core";
const shots = "artifacts/screenshots/";
mkdirSync(shots, { recursive: true });
const server = await createServer({
  server: { host: "127.0.0.1", watch: null },
  plugins: [
    {
      name: "test-ride",
      enforce: "pre",
      transform(code, id) {
        if (id.endsWith("/src/main.ts"))
          return (
            "import {timeAt as longitude,curtainT as wetStart} from './ride/extreme.ts';window.iceTimes=[longitude(.3),longitude(.96),wetStart,longitude(.022),longitude(.253),longitude(.435),longitude(.521),longitude(.273),longitude(.94),... [.11,.142,.242,.389,.391,.531,.904,1.736,1.895].map(longitude)];" +
            code
              .replace(
                "renderer.render(scene, camera);",
                "if(window.focusIsland){camera.updateWorldMatrix(true,false);const dir=head.worldToLocal(window.focusIsland.clone());camera.rotation.set(Math.atan2(dir.y,Math.hypot(dir.z,dir.x)),Math.atan2(-dir.x,-dir.z),0,'YXZ')};renderer.render(scene,camera);",
              )
              .replace(
                "let last = 0;",
                `
 window.plants=["conifers","deciduous","shorePlants"].map(name=>scene.getObjectByName(name)?.count??0); window.fallsCount=(scene.getObjectByName("skyfalls")?.geometry.attributes.position.count??0)/100;window.islandData=scene.getObjectByName("archipelago")?.userData.islands??[];window.archCount=scene.getObjectByName("gorge")?.userData.archCount??0;
window.grove=()=>{
 let best=Infinity
 for(const island of window.islandData.filter(i=>i.green&&i.r>20)){
 const target=new T.Vector3(island.x,island.y-island.depth*.18,island.z)
 for(let s=0;s<ride.path.length;s+=4){
 const {p,q}=ride.path.at(s)
 if(new T.Vector3(0,1,0).applyQuaternion(q).dot(target.clone().sub(p).normalize())<-.28||new T.Vector3(0,0,-1).applyQuaternion(q).dot(target.clone().sub(p).normalize())<.42||p.y<island.y+8||Math.abs(p.y-96)<16)continue
 const cost=p.distanceTo(target)/island.r+Math.abs(new T.Vector3(0,1,0).applyQuaternion(q).y-1)*2
 if(cost<best){best=cost;ride.s=s;window.focusIsland=target}
 }
 }
}
window.wet=()=>ride.wetTime;window.seek=(t)=>{
 running=false
 let lo=0,hi=ride.path.length
 for(let i=0;i<24;i++){
 const m=(lo+hi)/2
 if(ride.path.at(m).t<t)lo=m;else hi=m
 }
 ride.s=0;ride.v=0;while(ride.s<lo && ride.s<ride.path.length)ride.advance(1/90)
 }
 let last = 0;`,
              )
          );
      },
    },
  ],
});
await server.listen();
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
  page.on("console", (m) => {
    if (m.type() === "error" && !m.text().includes("404")) {
      console.error(m.text());
      process.exitCode = 1;
    }
  });
  page.on("pageerror", (e) => {
    console.error(e);
    process.exitCode = 1;
  });
  await page.goto(server.resolvedUrls.local[0], { waitUntil: "networkidle" });
  const islands = await page.evaluate(() => window.islandData);
  console.log(islands.length, islands.filter((i) => i.green).length);
  assert.equal(islands.length, 126);
  assert(
    islands.every((i) => Math.abs(Math.hypot(i.x, i.z) - 245) > 54 + i.r * 1.3),
  );

  for (const map of ["polar", "valley"]) {
    await Promise.all([
      page.waitForNavigation({ waitUntil: "networkidle" }),
      page.selectOption("#biome", map),
    ]);
    assert.equal(await page.inputValue("#biome"), map);
    const n = await page.evaluate(() => window.fallsCount);
    const plants = await page.evaluate(() => window.plants);
    console.log(map, "cascades", n, "vegetation", plants);
    assert(
      plants[0] > 0 &&
        plants[2] > 0 &&
        (map === "polar" ? plants[1] === 0 : plants[1] > 0),
    );
    assert(map === "polar" ? n === 0 : n > 0);
    if (map === "polar") {
      assert.deepEqual(
        await page.evaluate(() => [window.islandData.length, window.archCount]),
        [0, 6],
      );
      await page.screenshot({ path: shots + "polar-menu.png" });
      await page.click("#settings");
      await page.selectOption("#preset", "High");
      await page.click("#graphics button");
      await page.getByText("Extreme", { exact: true }).click();
      await page.click("#go");
      const polarShots = await page.evaluate(() => window.iceTimes.slice(9));
      for (const [name, t] of Object.entries({
        polar: 0.034,
        ...Object.fromEntries(
          [
            "lip",
            "dive",
            "roll",
            "wallBefore",
            "wallAfter",
            "falling",
            "avalanche",
            "sea",
            "zero",
          ].map((k, i) => [k, polarShots[i]]),
        ),
        hall: await page.evaluate(() => window.iceTimes[6]),
        crystals: await page.evaluate(() => window.iceTimes[7]),
        icicles: await page.evaluate(() => window.iceTimes[8]),
        arch: await page.evaluate(() => window.iceTimes[3]),
        portal: await page.evaluate(() => window.iceTimes[4]),
        gorge: await page.evaluate(() => window.iceTimes[5]),
        cave: await page.evaluate(() => window.iceTimes[0]),
        glacier: await page.evaluate(() => window.iceTimes[1]),
        ice: (await page.evaluate(() => window.iceTimes[2])) + 0.008,
        aurora: 0.04,
      })) {
        await page.evaluate((t) => window.seek(t), t);
        await page.waitForTimeout(450);
        await page.screenshot({ path: shots + name + ".png" });
      }
      await page.click("#menu");
    }
  }
  const levels = await page.evaluate(
    async ([tunnel, falls]) => {
      const { soundscape } = await import("/src/audio/audio.ts");
      const rate = 44100;
      const ctx = new OfflineAudioContext(2, rate * 8, rate);
      const sound = soundscape(ctx);
      await sound.ready;
      const stops = [0.6, 1, 2, 3, 4, 5, 6, 7].map((t) => ctx.suspend(t));
      sound.update(0, 14, 0.01, 2, 40);
      const mix = ctx.startRendering();
      for (let i = 0; i < stops.length; i++) {
        await stops[i];
        if (i === 0) sound.update(5, 14, 0.01, 2, 40);
        if (i === 1) sound.update(200, 48, tunnel, 2, 120);
        if (i === 2) sound.update(400, 55, falls, 2, 0.35);
        if (i >= 3 && i <= 6) {
          sound.setMix({
            wind: i === 3 ? 100 : 0,
            cart: i === 4 ? 100 : 0,
            nature: i === 5 ? 100 : 0,
          });
          sound.update(20, 30, 0.01, 2, 10);
        }
        if (i === 7) sound.stop();
        await ctx.resume();
      }
      const buffer = await mix;
      return [0, 1].map((channel) => {
        const samples = buffer.getChannelData(channel);
        const peaks = Array(8).fill(0);
        samples.forEach((v, i) => {
          const j = Math.floor(i / rate);
          if (i % rate > rate * 0.35)
            peaks[j] = Math.max(peaks[j], Math.abs(v));
        });
        return peaks;
      });
    },
    [timeAt(0.72), curtainT],
  );
  console.log("Audio peaks", levels);
  for (const peaks of levels) {
    assert(peaks.slice(0, 6).every((v) => v > 0.001 && v < 0.95));
    assert(peaks[6] < 0.001 && peaks[7] < 0.001);
  }
  await page.click("#settings");
  await page.selectOption("#preset", "High");
  await page.click("#graphics button");
  await page.waitForLoadState("networkidle");
  await page.getByText("Extreme", { exact: true }).click();
  await page.click("#go");
  for (const [name, t] of Object.entries({
    start: 0,
    islands: 0.034,
    drop: 0.04,
    clouds: 0.044,
    bank: timeAt(0.42),
    valleyDive: timeAt(0.14),
    valleyRoll: timeAt(0.24),
    valleyZero: timeAt(1.895),
    falls: 0.101,
    spiral: timeAt(0.72),
    ceiling: timeAt(0.6945),
    wall: timeAt(0.68175),
    valley: 0.35,
    loop: timeAt(0.18),
    tunnel: timeAt(1.32),
    approach: curtainT - 0.003,
    curtain: curtainT - 0.00028,
    splash: curtainT + 0.002,
    skim: curtainT + 0.008,
    draining: curtainT + 0.027,
    dry: curtainT + 0.09,
  })) {
    await page.evaluate((t) => window.seek(t), t);
    await page.waitForTimeout(300);

    const age = await page.evaluate(() => window.wet());
    if (name === "skim") {
      assert(age > 0 && age < 2.5);
      await page.waitForTimeout(150);
      assert.equal(await page.evaluate(() => window.wet()), age);
    }
    if (name === "dry") assert(age >= 6);
    await page.screenshot({ path: shots + name + ".png" });
  }
  await page.evaluate(() => window.grove());
  await page.waitForTimeout(450);
  await page.screenshot({ path: shots + "grove.png" });
  await page.evaluate(() => (window.focusIsland = null));
  await page.click("#menu");
  await page.click("#go");
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => window.wet()), 0);
} finally {
  await browser.close();
  await server.close();
}
