import { AsyncLocalStorage } from "node:async_hooks";

import type { FlightRecorderRequestContext } from "./types.js";

const storage = new AsyncLocalStorage<FlightRecorderRequestContext>();

export function runWithFlightRecorderContext<T>(
  context: FlightRecorderRequestContext,
  callback: () => T,
): T {
  return storage.run(context, callback);
}

export function getFlightRecorderContext(): FlightRecorderRequestContext | undefined {
  return storage.getStore();
}
