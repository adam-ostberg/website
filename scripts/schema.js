// Use the same values as the visible page and its open graph preview.
export default function schema(page, site, name, description, image, collection, title) {
  const author = {
    "@type": "Person",
    "@id": site.url + "/#person",
    name: site.name,
    url: site.url + "/",
    sameAs: site.links.filter(link => /^https:\/\//.test(link.url)).map(link => link.url),
  };
  const entry = {
    "@context": "https://schema.org",
    "@type": "WebPage",
    url: site.url + page.url,
    name, description, author,
    image: site.url + image,
    inLanguage: site.lang,
  };
  if (collection === "posts") {
    entry["@type"] = "BlogPosting";
    entry.headline = title;
    entry.datePublished = page.date.toISOString().slice(0, 10);
  } else if (collection === "projects") {
    entry["@type"] = "CreativeWork";
    entry.name = title;
  } else if (page.url === "/" || page.url === "/about/") {
    entry["@type"] = page.url === "/" ? "ProfilePage" : "AboutPage";
    entry.mainEntity = { "@id": author["@id"] };
  } else if (["/projects/", "/blog/"].includes(page.url)) {
    entry["@type"] = "CollectionPage";
  }
  return JSON.stringify(entry).replaceAll("<", "\\u003c");
}
