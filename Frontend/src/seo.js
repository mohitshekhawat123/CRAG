export const pages = {
  "/": ["Everyday fashion", "Shop CRAG clothing and accessories for everyday wear."],
  "/products": ["Shop all", "Explore the full CRAG collection and filter by size, colour and price."],
  "/categories": ["Categories", "Find clothing and accessories by category."],
  "/new-arrivals": ["New arrivals", "Discover the latest additions to the CRAG collection."],
  "/collections": ["Collections", "Browse curated CRAG outfits and seasonal edits."],
  "/sale": ["Sale", "Shop discounted styles and seasonal offers."],
  "/contacts": ["Contact us", "Get help with orders, payments and returns."],
  "/about": ["About us", "Learn about CRAG and our approach to everyday fashion."],
  "/terms": ["Terms of service", "Read the terms for placing and managing orders at CRAG."],
  "/privacy": ["Privacy policy", "How CRAG handles account, payment and delivery information."],
  "/refunds": ["Refund policy", "How to cancel orders, request returns and track refunds."],
  "/shipping": ["Shipping policy", "Delivery estimates, shipping fees and order tracking in India."],
};

export function metadata(path, origin, product) {
  const label = path.split("/").filter(Boolean).join(" / ").replaceAll("-", " ");
  const [name, description] = product ? [product.name, product.description || product.name]
    : pages[path] ?? [label, "CRAG store · " + label];
  const title = name + " | CRAG";
  return {
    title, description: description.slice(0, 160), "og:title": title,
    "og:description": description.slice(0, 160), "og:type": product ? "product" : "website",
    "og:url": origin + path, "og:image": product?.image || origin + "/FullLogo.png",
  };
}

export function setMeta(path, product) {
  const tags = metadata(path, location.origin, product);
  document.title = tags.title;
  for (const [key, value] of Object.entries(tags)) {
    if (key === "title") continue;
    const attr = key === "description" ? "name" : "property";
    const tag = document.head.querySelector(`meta[${attr}="${key}"]`) || document.createElement("meta");
    tag.setAttribute(attr, key);
    tag.content = value;
    document.head.append(tag);
  }
}
