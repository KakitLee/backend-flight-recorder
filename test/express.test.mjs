import test from "node:test";
import assert from "node:assert/strict";

import {
  InMemoryFlightRecorderStore,
  createFlightRecorder,
} from "../dist/index.js";
import { createExpressMiddleware } from "../dist/express.js";

test("express middleware records request and response metadata", async () => {
  const store = new InMemoryFlightRecorderStore();
  const recorder = createFlightRecorder({
    includeRequestHeaders: ["x-request-id"],
    store,
  });
  const middleware = createExpressMiddleware(recorder);

  await new Promise((resolve, reject) => {
    const req = {
      method: "GET",
      originalUrl: "/health",
      headers: { "x-request-id": "abc-1" },
      query: { verbose: "1" },
      params: {},
    };

    const listeners = {};
    const res = {
      statusCode: 200,
      getHeaders() {
        return {};
      },
      on(event, listener) {
        listeners[event] = listener;
        return this;
      },
      json(body) {
        this.body = body;
        return body;
      },
    };

    middleware(req, res, (error) => {
      if (error) {
        reject(error);
        return;
      }
      res.json({ ok: true });
      listeners.finish();
      resolve(undefined);
    });
  });

  const [record] = store.listRecords();
  assert.equal(record.request.headers["x-request-id"], "abc-1");
  assert.equal(record.request.path, "/health");
  assert.deepEqual(record.response.body, { ok: true });
});
