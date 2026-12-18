import { createServer } from "vite";
import { chromium } from "playwright-core";
import { writeFile } from "node:fs/promises";
const server = await createServer({ server: { host: "127.0.0.1" } });
await server.listen();
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage();
  await page.route("**/bake.html", (r) =>
    r.fulfill({ contentType: "text/html", body: "<body></body>" }),
  );
  await page.goto(server.resolvedUrls.local[0] + "bake.html");
  const png = await page.evaluate(async () => {
    const T = await import("/node_modules/three/build/three.module.js");
    const { GLTFLoader } =
      await import("/node_modules/three/examples/jsm/loaders/GLTFLoader.js");
    const { scene } = await new GLTFLoader().loadAsync(
      "/assets/fir_sapling/fir_sapling_1k.gltf",
    );
    const box = new T.Box3().setFromObject(scene),
      center = box.getCenter(new T.Vector3()),
      size = box.getSize(new T.Vector3());
    const radius = Math.max(size.y, size.x, size.z) * 0.52;
    const camera = new T.OrthographicCamera(
      -radius,
      radius,
      radius,
      -radius,
      0.001,
      1000,
    );
    camera.position.copy(center);
    camera.position.z += radius * 4;
    camera.lookAt(center);
    const light = new T.DirectionalLight(0xffe1af, 3.6);
    light.position.set(2, 4, 1);
    scene.add(new T.HemisphereLight(0xe0efff, 0x898277, 2.4), light);
    const renderer = new T.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setSize(1536, 512);
    renderer.autoClear = false;
    for (let i = 0; i < 3; i++) {
      camera.position
        .set(Math.sin(i * 2.08), 0.04, Math.cos(i * 2.08))
        .multiplyScalar(radius * 4)
        .add(center);
      camera.lookAt(center);
      renderer.setViewport(i * 512, 0, 512, 512);
      renderer.render(scene, camera);
    }
    return renderer.domElement.toDataURL("image/webp", 0.93);
  });
  await writeFile(
    "public/models/fir.webp",
    Buffer.from(png.split(",")[1], "base64"),
  );
} finally {
  await browser.close();
  await server.close();
}
