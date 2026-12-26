import { randomUUID } from "node:crypto";
import { observe } from "../lib/metrics.js";
import { log, requests } from "../lib/log.js";

export function observeRequest(req, res, next) {
  const start = performance.now();
  const supplied = req.get("x-request-id");
  const requestId = supplied && /^[\w:-]{1,80}$/.test(supplied) ? supplied : randomUUID();
  res.set("X-Request-Id", requestId);
  res.once("finish", () => {
    // All router mounts are literal. Never use the URL or query as a label.
    const prefix = req.baseUrl.toLowerCase();
    const pattern = req.route?.path;
    const route = pattern ? prefix + (prefix && pattern === "/" ? "" : pattern) : "unmatched";
    const status = res.statusCode;
    const fields = {
      requestId, method: req.method, route, status, userId: req.user?.id ?? res.locals.userId,
      durationMs: Number((performance.now() - start).toFixed(2)), cache: res.get("X-Cache"),
    };
    observe(fields);
    log(status >= 500 ? "error" : "info", "request", fields);
  });
  requests.run(requestId, next);
}
