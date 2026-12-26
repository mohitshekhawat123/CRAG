import { AsyncLocalStorage } from "node:async_hooks";

export const requests = new AsyncLocalStorage();

// Callers provide static event names and explicitly selected, non-sensitive fields.
export function log(level, event, fields = {}) {
  process.stdout.write(JSON.stringify({
    timestamp: new Date().toISOString(), level, event,
    requestId: requests.getStore(), ...fields,
  }) + "\n");
}
