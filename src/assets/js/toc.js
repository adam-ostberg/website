// Marks the "On this page" link for the section currently being read.
const links = [...document.querySelectorAll(".toc a")];
const headings = links.map((a) => document.getElementById(a.hash.slice(1)));
const OFFSET = 120; // a heading this close to the top of the window counts as being read

// A clicked link (or one in the URL on load) stays marked until the reader scrolls themselves.
// Short pages can't scroll its heading to the top, so the scroll position alone would pick another one.
const fromHash = () => links.findIndex((a) => a.hash === location.hash);
let pinned = fromHash();
let previous = -1;
const visible = matchMedia("(min-width: 78rem)");

function update() {
  queued = false;
  if (!visible.matches) return;
  const max = document.documentElement.scrollHeight - innerHeight;
  let active = pinned;
  if (active < 0 && max > 1) {
    // Over the last screen of scrolling, the reading line slides from OFFSET down to the bottom
    // of the window, so headings near the end still get their turn before the page runs out.
    const progress = Math.min(Math.max(1 - (max - scrollY) / Math.min(innerHeight, max), 0), 1);
    const line = OFFSET + progress * (innerHeight - OFFSET);
    active = headings.findLastIndex((h) => h.getBoundingClientRect().top <= line);
  }
  if (previous === active) return;
  links[previous]?.removeAttribute("aria-current");
  links[active]?.setAttribute("aria-current", "location");
  previous = active;
}

let queued = false;
const schedule = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };

if (links.length) {
  // Back and Forward change the fragment without clicking a link.
  addEventListener("hashchange", () => { pinned = fromHash(); schedule(); });
  links.forEach((a, i) => a.addEventListener("click", event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    pinned = i;
    schedule();
  }));
  // Input from the reader releases the pin; the smooth scroll a click starts does not.
  for (const type of ["wheel", "touchstart", "keydown", "pointerdown"]) {
    addEventListener(type, () => { if (pinned >= 0) { pinned = -1; schedule(); } }, { passive: true });
  }
  addEventListener("scroll", () => { if (visible.matches && pinned < 0) schedule(); }, { passive: true });
  addEventListener("pageshow", schedule);
  document.fonts.ready.then(schedule);
  addEventListener("resize", schedule, { passive: true });
  update();
}
