import { DefaultLoadingManager } from "three";

// Keep the original glTF paths until Three resolves their relative dependencies.
export function mountAssets() {
  const payload = document.getElementById("astra-files")!;
  const files: Record<string, [string, string]> = JSON.parse(
    payload.textContent!,
  );
  payload.remove();
  const cache = new Map<string, string>();
  function resolve(path: string) {
    if (/^(blob|data):/.test(path)) return path;
    const key = path.replace(/^\.?\//, "");
    const existing = cache.get(key);
    if (existing) return existing;
    if (!Object.hasOwn(files, key))
      throw new Error("Missing embedded resource: " + path);
    const [type, base64] = files[key];
    const raw = atob(base64);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < bytes.length; i++) bytes[i] = raw.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([bytes], { type }));
    cache.set(key, url);
    delete files[key];
    return url;
  }
  DefaultLoadingManager.setURLModifier(resolve);
  const credits = document.querySelector<HTMLAnchorElement>(
    'a[href="./audio/credits.txt"]',
  )!;
  credits.href = resolve("audio/credits.txt");
}
