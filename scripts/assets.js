import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { transform } from "esbuild";
import sharp from "sharp";
import subsetFont from "subset-font";
import { optimize } from "svgo";

// Source files stay editable. Only the generated site gets optimized assets.
export default function assets(config) {
  const urls = new Map();
  const images = new Map();
  config.addFilter("imageSize", src => images.get(src));
  config.addWatchTarget("src/assets/");
  config.addPassthroughCopy({ "src/assets/img": "assets/img" });
  config.addPassthroughCopy({ "src/assets/fonts/*.txt": "assets/fonts" });
  config.addFilter("asset", name => urls.get(name));

  config.on("eleventy.before", async ({ directories }) => {
    urls.clear();
    images.clear();
    const out = join(directories.output, "assets/build");
    await mkdir(out, { recursive: true });

    async function emit(name, data) {
      const hash = createHash("sha256").update(data).digest("hex").slice(0, 12);
      const file = basename(name, extname(name)) + "." + hash + extname(name);
      await writeFile(join(out, file), data);
      urls.set(name, "/assets/build/" + file);
      return file;
    }

    const site = JSON.parse(await readFile("src/_data/site.json", "utf8"));
    let css = await readFile("src/assets/css/style.css", "utf8");
    for (const name of await readdir("src/assets/fonts")) {
      if (!name.endsWith(".woff2")) continue;
      const font = await readFile("src/assets/fonts/" + name);
      const data = name.startsWith("caveat-")
        ? await subsetFont(font, site.name, { targetFormat: "woff2" }) : font;
      const file = await emit(name, data);
      css = css.replaceAll("../fonts/" + name, "./" + file);
    }
    await emit("style.css", (await transform(css, { loader: "css", minify: true })).code);
    for (const name of ["theme.js", "toc.js"]) {
      const js = await readFile("src/assets/js/" + name, "utf8");
      await emit(name, (await transform(js, { minify: true, format: "iife" })).code);
    }

    // Keep every path coordinate in the logo intact.
    const logo = "KTH_logo_RGB_vit.svg";
    const svg = await readFile("src/assets/img/" + logo, "utf8");
    await emit(logo, optimize(svg, { plugins: [
      "removeXMLProcInst", "removeComments", "removeMetadata", "inlineStyles",
      "convertStyleToAttrs", "removeUnusedNS", "cleanupIds",
    ] }).data);

    // Metadata also supplies preview dimensions. Resize only images used on cards or About.
    const files = await readdir("src/assets/img", { recursive: true });
    await Promise.all(files.map(async name => {
      if (!/\.(webp|jpe?g|png)$/i.test(name)) return;
      const src = "/assets/img/" + name.replaceAll("\\", "/");
      const { width, height } = await sharp("src" + src).metadata();
      images.set(src, { width, height, resize: () => variants(src, width) });
    }));

    async function variants(src, width) {
      const original = await readFile("src" + src);
      const candidates = [];
      for (const w of [400, 640, 960]) {
        if (w >= width) break;
        const data = await sharp(original).resize(w).webp({ quality: 94, effort: 5 }).toBuffer();
        if (data.length >= original.length) continue;
        const file = await emit(basename(src, extname(src)) + "-" + w + ".webp", data);
        candidates.push(`/assets/build/${file} ${w}w`);
      }
      candidates.push(`${src} ${width}w`);
      return candidates.join(", ");
    }
  });

  // Runs before Eleventy's URL rewriting, for both Markdown and Nunjucks images.
  config.htmlTransformer.addPosthtmlPlugin("html", () => async tree => {
    const pending = [];
    tree.match({ tag: "img" }, node => {
      const a = node.attrs;
      if (a.src === "/assets/img/KTH_logo_RGB_vit.svg") a.src = urls.get(basename(a.src));
      const image = images.get(a.src);
      if (!image) return node;
      a.width ??= image.width;
      a.height ??= image.height;
      if (a.srcset || (!("data-thumbnail" in a) && a.class !== "portrait")) return node;
      delete a["data-thumbnail"];
      if (image.width <= 540) return node;
      // The slot includes overscan for object-fit: cover, especially on narrow tablets.
      a.sizes = a.class === "portrait"
        ? "(max-width: 34rem) 240px, (max-width: 48rem) 480px, 260px"
        : "(max-width: 34rem) calc(100vw - 2rem), 250px";
      image.srcset ??= image.resize();
      pending.push(image.srcset.then(value => { a.srcset = value; }));
      return node;
    });
    await Promise.all(pending);
    return tree;
  });
}
