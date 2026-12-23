import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { chromium, firefox, webkit } from "playwright";
import axe from "axe-core";
import { localFile, localPage, origin, pages, settle } from "./browser.js";
import site from "../src/_data/site.json" with { type: "json" };

const root = process.argv[2] || "_site";
const paths = pages(root);
const errors = new Set();
const widths = [1440, 1248, 1247, 1024, 820, 768, 641, 640, 600, 545, 544, 481, 480, 430, 390, 375, 360, 320];
const check = (condition, message) => { if (!condition) errors.add(message); };
assert(paths.includes("/") && paths.includes("/404.html"));
const sitemap = readFileSync(root + "/sitemap.xml", "utf8");
assert.deepEqual([...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(m => m[1]).sort(),
  paths.filter(path => path !== "/404.html").map(path => site.url + path).sort());
assert(readFileSync(root + "/robots.txt", "utf8").includes("Sitemap: " + site.url + "/sitemap.xml"));

async function audit(page, path) {
  const data = await page.evaluate(() => ({
    urls: [...document.querySelectorAll("a[href], link[href], [src]")].map(el => el.href || el.src),
    ids: [...document.querySelectorAll("[id]")].map(el => el.id),
    alt: !document.querySelector("img:not([alt]), img:not([width]), img:not([height])"),
    preview: document.querySelector('[property="og:image"]').content,
    canonical: document.querySelector('[rel="canonical"]')?.href,
    schema: document.querySelector('[type="application/ld+json"]')?.textContent,
    noindex: document.querySelector('meta[name="robots"]')?.content === "noindex",
    headings: document.querySelectorAll("h1").length,
    sources: [...document.images].flatMap(img => img.srcset ? img.srcset.split(",").map(s => s.trim().split(" ")[0]) : []),
  }));
  check(data.headings === 1 && data.alt, path + " missing heading, alt or image dimensions");
  check(new Set(data.ids).size === data.ids.length, path + " duplicate id");
  if (path === "/404.html") check(data.noindex, "404 should be noindex");
  else {
    const schema = JSON.parse(data.schema);
    check(data.canonical === site.url + path && schema.url === data.canonical && schema.image === data.preview,
      path + " canonical/structured data mismatch");
  }
  for (const href of [...data.urls, ...data.sources, data.preview]) {
    const url = new URL(href, origin);
    if (![site.url, origin].includes(url.origin)) continue;
    const file = localFile(root, url.pathname);
    if (!existsSync(file)) { errors.add(path + " missing " + href); continue; }
    if (url.hash) check(readFileSync(file, "utf8").includes('id="' + decodeURIComponent(url.hash.slice(1)) + '"'), path + " broken " + href);
    const limit = file.includes("/caveat-") ? 10000 : { css: 14000, js: 2200, woff2: 52000 }[file.split(".").pop()];
    if (limit) check(statSync(file).size <= limit, href + " exceeds " + limit + " bytes");
  }
  await page.addScriptTag({ content: axe.source });
  for (const colorScheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme });
    const violations = await page.evaluate(async () => (await window.axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] }
    })).violations.map(v => [v.id, v.nodes.map(n => n.target.join(" ")).join(", ")]));
    for (const [id, nodes] of violations) {
      // Changing inline link color or permanent underlines needs a design decision.
      if (id === "link-in-text-block") console.warn(path, colorScheme, id);
      else errors.add(path + " " + colorScheme + " " + id + " " + nodes);
    }
  }
}

// Hold the images until fonts and layout have settled. This catches jumps even
// below the fold, which a fast local navigation or a CLS score can miss.
async function delayedImages(browser) {
  const page = await localPage(browser, root);
  let gate;
  await page.route("**/*", async route => {
    if (route.request().resourceType() === "image") await gate;
    return route.fallback();
  });
  const positions = () => page.locator("main :is(h1,h2,h3,p),footer").evaluateAll(nodes =>
    nodes.map(node => node.getBoundingClientRect().top));
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of paths) {
      if (!readFileSync(localFile(root, path), "utf8").includes("<img ")) continue;
      let release;
      gate = new Promise(resolve => { release = resolve; });
      await page.goto(origin + path, { waitUntil: "domcontentloaded" });
      await page.evaluate(async () => {
        for (const img of document.images) img.loading = "eager";
        await document.fonts.ready;
      });
      const before = await positions();
      release();
      await settle(page);
      const after = await positions();
      const shift = Math.max(...after.map((top, index) => Math.abs(top - before[index])));
      check(shift <= 1, path + " at " + width + " moved " + shift + "px after image load");
    }
  }
  await page.close();
}

async function interactions(browser, name) {
  const page = await localPage(browser, root, { viewport: { width: 1440, height: 900 }, colorScheme: "dark" });
  page.setDefaultTimeout(5000);
  await page.goto(origin + "/");
  await settle(page);
  const toggle = page.locator(".theme-toggle");
  assert.equal(await toggle.getAttribute("aria-label"), "Switch to light mode");
  await toggle.focus();
  await page.keyboard.press("Enter");
  await page.reload();
  assert.equal(await toggle.getAttribute("aria-label"), "Switch to dark mode");
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior), "auto");
  await page.keyboard.press("Tab");
  await page.locator(".card-link").first().focus();
  assert(await page.locator(".card-link").first().evaluate(el => el.matches(":focus-visible")));
  // Discover the fragments so editing a heading doesn't require a test update.
  const article = "/projects/product-matcher/";
  await page.goto(origin + article);
  await settle(page);
  const fragments = await page.locator(".toc a").evaluateAll(links => links.map(a => a.hash));
  assert(fragments.length >= 3, "Need a long article for the history test");
  const active = hash => page.locator('.toc [aria-current="location"][href="' + hash + '"]').waitFor();
  await page.goto(origin + article + fragments[0]);
  await page.reload();
  await settle(page);
  await active(fragments[0]);
  await page.locator(".toc a").nth(1).click();
  await active(fragments[1]);
  await page.goBack();
  await active(fragments[0]);
  await page.goForward();
  await active(fragments[1]);
  await page.keyboard.press("End");
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await active(fragments.at(-1));
  await page.close();

  const touch = await localPage(browser, root, { hasTouch: true, colorScheme: "light", deviceScaleFactor: 2, viewport: { width: 390, height: 844 } });
  await touch.goto(origin + "/projects/");
  await settle(touch);
  const card = touch.locator('.project-cards > li.has-thumb:has(.card-link[href^="/"]):has(.card-links a[href^="/"])').first();
  const url = await card.locator(".card-link").getAttribute("href");
  const extra = card.locator('.card-links a[href^="/"]').first();
  const href = await extra.getAttribute("href");
  await extra.tap();
  await touch.waitForURL(origin + href, { timeout: 5000 });
  await touch.goBack();
  await touch.waitForURL(origin + "/projects/");
  await touch.locator(".theme-toggle").tap();
  assert.equal(await touch.locator("html").getAttribute("data-theme"), "dark");
  // The title link intentionally covers the image. Tap the physical centre of the thumbnail.
  const thumb = card.locator(".thumb");
  await settle(touch);
  await thumb.scrollIntoViewIfNeeded();
  const box = await thumb.boundingBox();
  await touch.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await touch.waitForURL(origin + url, { timeout: 5000 });
  await touch.close();
  console.log(name, "theme, keyboard, history, deep links and touch passed");
}

for (const browserType of [chromium, firefox, webkit]) {
  const browser = await browserType.launch();
  const name = browserType.name();
  try {
    if (browserType === chromium) await delayedImages(browser);
    const page = await localPage(browser, root);
    page.on("pageerror", e => errors.add(name + " " + e.message));
    page.on("console", msg => { if (msg.type() === "error") errors.add(name + " " + msg.text()); });
    for (const path of paths) {
      await page.goto(origin + path);
      await settle(page);
      for (const width of widths) {
        await page.setViewportSize({ width, height: width === 820 ? 390 : 900 });
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        check(overflow <= 1, name + " " + path + " overflows by " + overflow + " at " + width);
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      if (browserType === chromium) await audit(page, path);
      await page.setViewportSize({ width: 640, height: 450 });
      await page.addStyleTag({ content: "html { font-size: 125% }" });
      check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), name + " " + path + " enlarged text overflow");
    }
    await page.close();
    console.log(name, paths.length, "pages tested at", widths.length, "widths");
    await interactions(browser, name);
  } finally {
    await browser.close();
  }
}
assert(!errors.size, [...errors].join("\n"));
