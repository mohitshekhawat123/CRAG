import { readFile, writeFile, mkdir } from "node:fs/promises";
import { pages, metadata } from "./src/seo.js";

const escape = value => value.replaceAll("&", "&amp;").replaceAll('"', "&quot;")
  .replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export default function seoBuild() {
  let env;
  return {
    name: "crag-public-pages",
    apply: "build",
    configResolved(config) { env = config.env; },
    async writeBundle({ dir }) {
      const origin = new URL(env.VITE_SITE_URL || "http://localhost:8080").origin;
      const routes = new Map(Object.keys(pages).map(path => [path, null]));
      // Same-origin Compose serves the current product sitemap from Express.
      if (/^https?:\/\//.test(env.VITE_API_URL || "")) {
        try {
          const response = await fetch(new URL("/api/products", env.VITE_API_URL),
            { signal: AbortSignal.timeout(30000) });
          if (!response.ok) throw new Error("Catalogue unavailable");
          for (const item of await response.json()) {
            if (/^[a-z0-9_-]+$/i.test(item.slug)) routes.set("/product/" + item.slug, item);
          }
        } catch {
          this.warn("Catalogue unavailable. Rebuild when online to include product links.");
        }
      }
      const template = await readFile(dir + "/index.html", "utf8");
      const links = [];
      for (const [path, product] of routes) {
        const { title, ...tags } = metadata(path, origin, product);
        const head = Object.entries(tags).map(([key, value]) =>
          `<meta ${key === "description" ? "name" : "property"}="${key}" content="${escape(value)}" />`).join("\n");
        const html = template.replace(/<title>.*?<\/title>/, () => "<title>" + escape(title) + "</title>")
          .replace(/<meta name="description"[^>]*>/, () => head);
        const folder = dir + (path === "/" ? "" : path);
        await mkdir(folder, { recursive: true });
        await writeFile(folder + "/index.html", html);
        links.push("<url><loc>" + escape(origin + path) + "</loc></url>");
      }
      await writeFile(dir + "/sitemap.xml", '<?xml version="1.0" encoding="UTF-8"?>\n' +
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + links.join("\n") + "</urlset>");
      const robots = await readFile(dir + "/robots.txt", "utf8");
      await writeFile(dir + "/robots.txt", robots + "\nSitemap: " + origin + "/sitemap.xml\n");
    },
  };
}
