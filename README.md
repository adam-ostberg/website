# website_v2

Minimal portfolio built with [Eleventy](https://www.11ty.dev/). Content lives in data files, and templates only render it.

```sh
npm install
npm run dev     # http://localhost:8080
npm run build   # outputs to _site/
```

## Editing content

| What                    | Where                                  |
| ----------------------- | -------------------------------------- |
| Name, tagline, intro    | `src/_data/site.json`                  |
| Header nav / footer     | `site.json` → `nav`, `links`           |
| Skills                  | `src/_data/skills.json`                |
| Experience / education  | `src/_data/experience.json`, `education.json` |
| Projects                | `src/projects/*.md` (one file each)    |
| Blog posts              | `src/posts/*.md` (one file each)       |
| Home section order      | `sections:` in `src/index.njk`         |
| CV and other static files | `src/static/` (copied to site root, e.g. `cv.pdf`) |
| Figures                 | `src/assets/img/`                      |

### Projects

```yaml
---
title: Project name
date: 2026-09-01          # start; sorts newest first; year is shown
end: present              # optional: a year, a date or "present" → shows "2026–present"
summary: One sentence.
stack: [Python, PyTorch]
featured: true            # show on the home page
order: 1                  # optional, pins above date sorting
image: /assets/img/x.png  # optional thumbnail in home/projects lists
imageAlt: What it shows   # optional alt text
links:                    # any labels, rendered in order
  code: https://github.com/...
  paper: https://...
---
Optional write-up in Markdown.
```

- **Has a body** → gets its own page at `/projects/<filename>/`.
- **Front matter only** → listed, links to its first `links` entry.

### Blog

Each post is a Markdown file in `src/posts/`, published at `/blog/<filename>/` and listed newest first on `/blog/`.

```yaml
---
title: Post title
date: 2026-10-18
summary: One sentence, shown in the list and under the title.
shortTitle: Short name   # optional, used in the left-hand list
---
```

Project and blog pages share a layout: the left panel lists the section's pages, the right panel is an outline generated from the `##`/`###` headers. `{% note %}...{% endnote %}` makes a callout.

### Adding another tab

Copy the blog setup: a folder with a `*.11tydata.js` (layout, `sideNav`, `sideNavLabel`, permalink), a collection in `eleventy.config.js`, a list page, and an entry in `nav` in `site.json`.

### Adding a home section

Create `src/_includes/sections/<name>.njk` and add `<name>` to `sections:` in `src/index.njk`.

## Theme

Colors are CSS variables at the top of `src/assets/css/style.css`. Dark mode follows the system, and the header toggle overrides it (saved in localStorage).

## Deploy

Pushing to `main` builds and deploys via `.github/workflows/deploy.yml`. In the repo settings, set **Pages → Source** to **GitHub Actions**. The path prefix is handled automatically for both `user.github.io/repo` and a custom domain.

## Optimization and verification

Use Node 22.19 or newer. Keep editing the original files in `src/`. Eleventy
generates minified scripts, CSS, the signature font subset and responsive
images in `_site/assets/build/`. Their filenames change with their content.
Original images remain available for full-size views and social previews.
Local JPG, PNG and WebP files in `src/assets/img/` get dimensions automatically,
including images embedded in Markdown.

```sh
npm ci
npx playwright install chromium firefox webkit  # once per browser revision
npm test                                       # build and check the site
```

The checks cover layout at 18 widths, enlarged text, delayed images, navigation,
theme persistence, keyboard and touch interaction, local links, the sitemap,
structured data, asset sizes and accessibility. The inline link color warning
is reported separately because the default design uses color alone in paragraphs.

To compare a change locally, build a reference before editing, then run the
comparison in the same environment after editing.

```sh
npm run build -- --output=/tmp/portfolio-reference
# Make the change.
npm run build
npm run visual -- /tmp/portfolio-reference
```

The comparison writes full-page screenshots to `test-results/` in both themes
at 390 and 1440 pixels. It requires exact pixel matches outside resized images.
When a responsive image source changes, its position and size must match, and
its mean absolute channel difference must stay below 6 out of 255.

Pull requests and pushes to main compare against the base or previous commit.
Pages with changed text are saved for review and skipped in the automated
pixel comparison. Manual deployments run the browser checks without a previous
commit comparison. GitHub Actions retains the reports for seven days.
Lighthouse reports for five representative routes are informational. Browser
checks and asset size budgets gate deployment, so variable timing measurements
on shared runners do not block publishing.
