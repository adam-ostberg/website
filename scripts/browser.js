import { existsSync, readdirSync } from "node:fs";
import { resolve, sep } from "node:path";

export const origin = "https://portfolio.test";
export function pages(root) {
  return readdirSync(root, { recursive: true }).filter(file => file.endsWith(".html"))
    .map(file => "/" + file.replaceAll("\\", "/").replace(/index\.html$/, "")).sort();
}

export function localFile(root, path) {
  const full = resolve(root, "." + decodeURIComponent(path), path.endsWith("/") ? "index.html" : "");
  if (!full.startsWith(resolve(root) + sep)) throw new Error("Invalid site path " + path);
  return full;
}

// Serve the built HTML and its assets only. Tests never visit external sites.
export async function localPage(browser, root, options = {}) {
  const page = await browser.newPage({ reducedMotion: "reduce", ...options });
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    const file = localFile(root, url.pathname);
    if (url.origin !== origin || !existsSync(file)) return route.abort();
    return route.fulfill({ path: file });
  });
  return page;
}

export async function settle(page) {
  await page.evaluate(async () => {
    const loaded = Array.from(document.images, image => {
      image.loading = "eager";
      return image.decode();
    });
    await Promise.all([...loaded, document.fonts.ready]);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}
