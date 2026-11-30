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

/** Runs public/sw.js against stand-ins for the service worker globals. The fake site serves a built
 * page that links its hashed JS and CSS, like Vite's output. */
function serviceWorker(scriptUrl = "https://app.test/sw.js") {
  const base = new URL("./", scriptUrl).pathname;
  const page = `<!doctype html><link rel="manifest" href="${base}manifest.webmanifest"><link rel="icon" href="${base}favicon.svg">
<script type="module" crossorigin src="${base}assets/main-abc.js"></script><link rel="stylesheet" crossorigin href="${base}assets/main-def.css">
<link rel="preconnect" href="https://elsewhere.test/x.js"><img src="/outside-scope.png">`;
  let online = true;
  const stores = new Map<string, Map<string, Response>>([["kkh-app-v0", new Map()], ["someone-else", new Map()]]);
  const listeners: Record<string, (event: unknown) => void> = {};
  const urlOf = (r: Request | string) => new URL(typeof r === "string" ? r : r.url, "https://app.test");
  const keyOf = (r: Request | string) => urlOf(r).pathname;
  const fetch = async (r: Request | string) => {
    if (!online) throw new TypeError("offline");
    const url = urlOf(r);
    const body = url.pathname === base ? page : `network ${url.pathname}`;
    return Object.defineProperty(new Response(body), "type", { value: "basic" });
  };
  const caches = {
    open: async (name: string) => {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name)!;
      return {
        // Like the real addAll: fetch every URL, and fail as a whole if any fetch fails.
        addAll: async (urls: string[]) => { const got = await Promise.all(urls.map(async (u) => [keyOf(u), await fetch(u)] as const)); for (const [k, res] of got) store.set(k, res); },
        put: async (r: Request | string, res: Response) => { store.set(keyOf(r), res); },
      };
    },
    match: async (r: Request | string) => { for (const s of stores.values()) { const hit = s.get(keyOf(r)); if (hit) return hit.clone(); } return undefined; },
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  };
  const self = {
    location: new URL(scriptUrl),
    addEventListener: (type: string, fn: (event: unknown) => void) => { listeners[type] = fn; },
    skipWaiting: async () => {}, clients: { claim: async () => {} },
  };
  runInNewContext(file("public/sw.js").toString("utf8"), { self, caches, fetch, URL, Response, Promise, Set, console });
  return {
    stores,
    cached: () => [...(stores.get("kkh-app-v1")?.keys() ?? [])],
    goOffline: () => { online = false; },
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
  it("install caches the page and every file it links in scope (its hashed JS and CSS), nothing outside", async () => {
    const sw = serviceWorker();
    await sw.lifecycle("install");
    expect(sw.cached()).toEqual(expect.arrayContaining(["/", "/manifest.webmanifest", "/favicon.svg", "/assets/main-abc.js", "/assets/main-def.css"]));
    expect(sw.cached().some((k) => k.includes("elsewhere") || k === "/x.js")).toBe(false);
  });
  it("offline right after the first install, with no reload in between, the app still opens", async () => {
    const sw = serviceWorker();
    await sw.lifecycle("install");
    await sw.lifecycle("activate");
    sw.goOffline();
    expect(await sw.request("https://app.test/", { mode: "navigate" })).toContain('src="/assets/main-abc.js"');
    expect(await sw.request("https://app.test/?demo", { mode: "navigate" })).toContain("main-abc.js");
    expect(await sw.request("https://app.test/assets/main-abc.js")).toBe("network /assets/main-abc.js"); // the copy cached at install
    expect(await sw.request("https://app.test/assets/main-def.css")).toBe("network /assets/main-def.css");
  });
  it("activate removes only its own old caches", async () => {
    const sw = serviceWorker();
    await sw.lifecycle("install");
    await sw.lifecycle("activate");
    expect(sw.stores.has("kkh-app-v0")).toBe(false);
    expect(sw.stores.has("someone-else")).toBe(true);
  });
  it("installing without a network fails as a whole instead of leaving a half-cached app", async () => {
    const sw = serviceWorker();
    sw.goOffline();
    await expect(sw.lifecycle("install")).rejects.toThrow();
    expect(sw.cached()).toEqual([]);
  });
  it("online, a page visit goes to the network first, so a new version shows", async () => {
    const sw = serviceWorker();
    await sw.lifecycle("install");
    expect(await sw.request("https://app.test/", { mode: "navigate" })).toContain("main-abc.js");
    expect(sw.cached()).toContain("/"); // and refreshes the cached page
  });
  it("files not cached at install are cached once fetched", async () => {
    const sw = serviceWorker();
    expect(await sw.request("https://app.test/assets/late-xyz.js")).toBe("network /assets/late-xyz.js");
    await new Promise((r) => setTimeout(r, 0));
    expect(sw.cached()).toContain("/assets/late-xyz.js");
  });
  it("under a sub-path (GitHub Pages) it caches and serves that path, not the site root", async () => {
    const sw = serviceWorker("https://app.test/kaamkahisab/sw.js");
    await sw.lifecycle("install");
    expect(sw.cached()).toEqual(expect.arrayContaining(["/kaamkahisab/", "/kaamkahisab/manifest.webmanifest", "/kaamkahisab/assets/main-abc.js"]));
    expect(sw.cached()).not.toContain("/outside-scope.png");
    sw.goOffline();
    expect(await sw.request("https://app.test/kaamkahisab/", { mode: "navigate" })).toContain("/kaamkahisab/assets/main-abc.js");
  });
  it("never handles other sites or anything but GET", async () => {
    const sw = serviceWorker();
    expect(await sw.request("https://wa.me/?text=hisaab")).toBeNull();
    expect(await sw.request("https://app.test/", { method: "POST" })).toBeNull();
  });
});
