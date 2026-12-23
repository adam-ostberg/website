import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";
import sharp from "sharp";
import { localPage, origin, pages, settle } from "./browser.js";

const [, , baseline, candidate = "_site"] = process.argv;
assert(baseline, "Pass a baseline build directory to npm run visual -- <directory>");
const reports = "test-results";
await mkdir(reports, { recursive: true });
const browser = await chromium.launch();
const errors = [];

async function capture(page, path, file) {
  await page.goto(origin + path);
  await settle(page);
  const state = await page.evaluate(() => ({
    text: document.body.innerText,
    images: [...document.querySelectorAll(".thumb img, .portrait")].map(image => {
      const { x, y, width, height } = image.getBoundingClientRect();
      return { x, y, width, height, src: image.currentSrc };
    }),
  }));
  state.png = await page.screenshot({ fullPage: true, path: file });
  return state;
}

// Pixel-exact outside responsive images. Check each resized image separately.
async function compare(a, b) {
  if (a.png.equals(b.png)) return "identical";
  const { data: before, info } = await sharp(a.png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const after = await sharp(b.png).removeAlpha().raw().toBuffer();
  assert.equal(after.length, before.length, "page size changed");
  const errors = [];
  for (const [i, image] of a.images.entries()) {
    const { src, ...box } = image;
    const { src: next, ...newBox } = b.images[i];
    assert.deepEqual(newBox, box, "image moved");
    if (src === next) continue;
    let sum = 0, count = 0;
    for (let y = Math.floor(box.y); y < Math.ceil(box.y + box.height); y++) {
      for (let x = Math.floor(box.x); x < Math.ceil(box.x + box.width); x++) {
        const offset = (y * info.width + x) * 3;
        for (let k = offset; k < offset + 3; k++) {
          sum += Math.abs(before[k] - after[k]);
          count++;
          before[k] = after[k];
        }
      }
    }
    errors.push(sum / count);
  }
  assert(before.equals(after), "pixels changed outside resized images");
  const max = Math.max(0, ...errors);
  assert(max < 6, "image mean absolute difference " + max.toFixed(2));
  return "largest image mean channel difference " + max.toFixed(2) + "/255";
}

try {
  const paths = pages(candidate);
  const previous = pages(baseline);
  for (const width of [390, 1440]) for (const colorScheme of ["light", "dark"]) {
    const opts = { viewport: { width, height: 900 }, colorScheme };
    const pair = await Promise.all([baseline, candidate].map(root => localPage(browser, root, opts)));
    for (const path of paths) {
      const name = width + "-" + colorScheme + path.replaceAll("/", "_");
      if (!previous.includes(path)) { console.log(name, "new page"); continue; }
      const [a, b] = await Promise.all(pair.map((page, i) =>
        capture(page, path, reports + "/" + name + (i ? "after.png" : "before.png"))));
      try {
        if (a.text !== b.text && process.env.ALLOW_CONTENT_CHANGES === "1") {
          console.log(name, "content changed, review screenshots");
          continue;
        }
        assert(a.text === b.text, "visible text changed");
        console.log(name, await compare(a, b));
      } catch (error) {
        errors.push(name + " " + error.message);
      }
    }
    await Promise.all(pair.map(page => page.close()));
  }
  assert(!errors.length, errors.join("\n"));
} finally {
  await browser.close();
}
