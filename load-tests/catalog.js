import http from "k6/http";
import { check, sleep } from "k6";

const base = __ENV.BASE_URL || "http://127.0.0.1:5000";
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base)) {
  throw new Error("Use a loopback API with an explicit local port.");
}

export const options = {
  maxRedirects: 0,
  scenarios: {
    browse: {
      executor: "ramping-vus",
      startVUs: 1,
      stages: [
        { duration: "10s", target: 5 },
        { duration: "20s", target: 5 },
        { duration: "10s", target: 0 },
      ],
    },
  },
  thresholds: {
    http_req_duration: ["p(95)<500"],
    http_req_failed: ["rate<0.01"],
    checks: ["rate>0.99"],
  },
};

export function setup() {
  const response = http.get(base + "/api/products?limit=10");
  const products = response.status === 200 && response.json("products");
  if (!products?.length) throw new Error("Seed the local catalog before testing.");
  return products.map(product => product.id);
}

export default function (ids) {
  const id = ids[(__VU + __ITER) % ids.length];
  const responses = http.batch([
    ["GET", base + "/api/products?limit=10"],
    ["GET", base + "/api/products/" + encodeURIComponent(id), null, { tags: { name: "product detail" } }],
    ["GET", base + "/api/categories"],
  ]);
  check(responses[0], { "list returned products": r => r.status === 200 && r.json("products").length > 0 });
  check(responses[1], { "detail matched ID": r => r.status === 200 && r.json("product.id") === id });
  check(responses[2], { "category tree returned": r => r.status === 200 && Array.isArray(r.json("categories")) });
  sleep(2);
}
