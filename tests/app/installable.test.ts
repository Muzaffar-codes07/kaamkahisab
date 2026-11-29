// The app can be installed and opens offline: manifest, icons and the service worker in public/.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "../..");
const file = (path: string) => readFileSync(resolve(root, path));

function pngSize(bytes: Buffer): [number, number] {
  expect(bytes.subarray(1, 4).toString("ascii")).toBe("PNG");
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
}

describe("installable app", () => {
  const manifest = JSON.parse(file("public/manifest.webmanifest").toString("utf8"));
  it("the manifest names the app in Hindi context and opens standalone from /", () => {
    expect(manifest).toMatchObject({ short_name: "KaamKaHisab", lang: "hi", start_url: ".", scope: ".", display: "standalone", theme_color: "#0b6e4f" });
  });
  it("every manifest icon exists at its stated size, including a maskable one", () => {
    for (const icon of manifest.icons as { src: string; sizes: string }[]) {
      expect(icon.src.startsWith("/")).toBe(false); // relative: works under a sub-path
      const [w, h] = pngSize(file(`public/${icon.src}`));
      expect(`${w}x${h}`).toBe(icon.sizes);
    }
    expect(manifest.icons.some((i: { purpose: string }) => i.purpose === "maskable")).toBe(true);
  });
  it("the page links the manifest, icon and theme colour", () => {
    const html = file("index.html").toString("utf8");
    for (const part of ['rel="manifest" href="/manifest.webmanifest"', 'rel="icon" href="/favicon.svg"', 'name="theme-color"', 'rel="apple-touch-icon"']) expect(html).toContain(part);
  });
  // These tests read public/, and the Docker build runs them, so the image build fails if
  // .dockerignore ever leaves public/ out of the build context.
});

/** Runs public/sw.js against stand-ins for the service worker globals. */
function serviceWorker(online: boolean, scriptUrl = "https://app.test/sw.js") {
  const stores = new Map<string, Map<string, Response>>([["kkh-app-v0", new Map()], ["someone-else", new Map()]]);
  const listeners: Record<string, (event: unknown) => void> = {};
  const keyOf = (r: Request | string) => (typeof r === "string" ? new URL(r, "https://app.test").pathname : new URL(r.url).pathname);
  const caches = {
    open: async (name: string) => {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name)!;
      return {
        addAll: async (paths: string[]) => { for (const p of paths) store.set(keyOf(p), new Response(`cached ${p}`)); },
        put: async (r: Request, res: Response) => { store.set(keyOf(r), res); },
      };
    },
    match: async (r: Request | string) => { for (const s of stores.values()) { const hit = s.get(keyOf(r)); if (hit) return hit.clone(); } return undefined; },
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  };
  const fetch = async (r: Request) => {
    if (!online) throw new TypeError("offline");
    return Object.defineProperty(new Response(`network ${new URL(r.url).pathname}`), "type", { value: "basic" });
  };
  const self = {
    location: new URL(scriptUrl),
    addEventListener: (type: string, fn: (event: unknown) => void) => { listeners[type] = fn; },
    skipWaiting: async () => {}, clients: { claim: async () => {} },
  };
  runInNewContext(file("public/sw.js").toString("utf8"), { self, caches, fetch, URL, Response, Promise, console });
  return {
    stores,
    async lifecycle(type: "install" | "activate") { let done: Promise<unknown> = Promise.resolve(); listeners[type]!({ waitUntil: (p: Promise<unknown>) => { done = p; } }); await done; },
    async request(url: string, init: { mode?: string; method?: string } = {}) {
      let responded: Promise<Response> | null = null;
      const request = { url, method: init.method ?? "GET", mode: init.mode ?? "cors" } as unknown as Request;
      listeners.fetch!({ request, respondWith: (p: Promise<Response>) => { responded = p; } });
      return responded ? await (responded as Promise<Response>).then((r) => r.text()) : null;
    },
  };
}

describe("offline service worker", () => {
  it("installs the app shell, and on activate removes only its own old caches", async () => {
    const sw = serviceWorker(true);
    await sw.lifecycle("install");
    expect([...sw.stores.get("kkh-app-v1")!.keys()]).toEqual(expect.arrayContaining(["/", "/manifest.webmanifest"]));
    await sw.lifecycle("activate");
    expect(sw.stores.has("kkh-app-v0")).toBe(false);
    expect(sw.stores.has("someone-else")).toBe(true);
  });
  it("offline, opening the app serves the cached page", async () => {
    const sw = serviceWorker(false);
    await sw.lifecycle("install");
    expect(await sw.request("https://app.test/", { mode: "navigate" })).toBe("cached https://app.test/");
    expect(await sw.request("https://app.test/?demo", { mode: "navigate" })).toBe("cached https://app.test/");
  });
  it("online, a page visit goes to the network first, so a new version shows", async () => {
    const sw = serviceWorker(true);
    await sw.lifecycle("install");
    expect(await sw.request("https://app.test/", { mode: "navigate" })).toBe("network /");
  });
  it("built files are served from the cache once fetched", async () => {
    const online = serviceWorker(true);
    expect(await online.request("https://app.test/assets/main-abc.js")).toBe("network /assets/main-abc.js");
    await new Promise((r) => setTimeout(r, 0));
    expect(online.stores.get("kkh-app-v1")?.has("/assets/main-abc.js")).toBe(true);
  });
  it("under a sub-path (GitHub Pages) it caches and serves that path, not the site root", async () => {
    const sw = serviceWorker(false, "https://app.test/kaamkahisab/sw.js");
    await sw.lifecycle("install");
    expect([...sw.stores.get("kkh-app-v1")!.keys()]).toEqual(expect.arrayContaining(["/kaamkahisab/", "/kaamkahisab/manifest.webmanifest"]));
    expect(await sw.request("https://app.test/kaamkahisab/", { mode: "navigate" })).toBe("cached https://app.test/kaamkahisab/");
  });
  it("never handles other sites or anything but GET", async () => {
    const sw = serviceWorker(true);
    expect(await sw.request("https://wa.me/?text=hisaab")).toBeNull();
    expect(await sw.request("https://app.test/", { method: "POST" })).toBeNull();
  });
});
