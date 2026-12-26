import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import { observe } from "../lib/metrics.js";
import { log, requests } from "../lib/log.js";

// Public pages skip requireAuth. Only attribute a signed, unexpired access
// cookie for logging. Never populate req.user or grant access here.
function loggedUser(req, res) {
  const authenticated = req.user?.id ?? res.locals.userId;
  if (authenticated || !req.cookies?.token) return authenticated;
  try {
    const { id } = jwt.verify(req.cookies.token, process.env.JWT_SECRET);
    return typeof id === "string" ? id : undefined;
  } catch {
    return undefined;
  }
}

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
      requestId, method: req.method, route, status, userId: loggedUser(req, res),
      durationMs: Number((performance.now() - start).toFixed(2)), cache: res.get("X-Cache"),
    };
    observe(fields);
    log(status >= 500 ? "error" : "info", "request", fields);
  });
  requests.run(requestId, next);
}
