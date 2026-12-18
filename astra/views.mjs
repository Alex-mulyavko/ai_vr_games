import { createServer } from "vite";
import { chromium } from "playwright-core";
const server = await createServer({
  server: { host: "127.0.0.1" },
  plugins: [
    {
      name: "test-ride",
      enforce: "pre",
      transform(code, id) {
        if (id.endsWith("/main.ts"))
          return code.replace(
            "let last = 0;",
            `
 window.seek=(t)=>{
 running=false
 let lo=0,hi=ride.path.length
 for(let i=0;i<24;i++){
 const m=(lo+hi)/2
 if(ride.path.at(m).t<t)lo=m;else hi=m
 }
 ride.s=lo
 }
 let last = 0;`,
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
  await page.goto(server.resolvedUrls.local[0]);
  await page.getByText("Extreme", { exact: true }).click();
  await page.click("#go");
  for (const [name, t] of Object.entries({
    start: 0,
    drop: 0.2,
    valley: 0.44,
    loop: 0.504,
    tunnel: 0.71,
  })) {
    await page.evaluate((t) => window.seek(t), t);
    await page.waitForTimeout(300);
    await page.screenshot({ path: name + ".png" });
  }
} finally {
  await browser.close();
  await server.close();
}
