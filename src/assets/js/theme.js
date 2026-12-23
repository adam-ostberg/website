// Sun/moon toggle between light and dark. With no saved choice, the system preference applies.
// Which icon shows is handled in CSS; this only flips the theme and keeps the label accurate.
const root = document.documentElement;
const button = document.querySelector(".theme-toggle");
const systemDark = matchMedia("(prefers-color-scheme: dark)");

const current = () => root.dataset.theme || (systemDark.matches ? "dark" : "light");
const label = () => button.setAttribute("aria-label", `Switch to ${current() === "dark" ? "light" : "dark"} mode`);

button.addEventListener("click", () => {
  const next = current() === "dark" ? "light" : "dark";
  root.dataset.theme = next;
  try { localStorage.setItem("theme", next); } catch (e) {}
  label();
});
// A restored document can still have the theme from before the user navigated away.
function syncTheme() {
  try {
    const saved = localStorage.getItem("theme");
    if (saved === "dark" || saved === "light") root.dataset.theme = saved;
    else delete root.dataset.theme;
  } catch {}
  label();
}
addEventListener("pageshow", event => { if (event.persisted) syncTheme(); });
addEventListener("storage", event => { if (!event.key || event.key === "theme") syncTheme(); });
systemDark.addEventListener("change", label);
label();
