import test from "node:test";
import assert from "node:assert/strict";

import {
  InMemoryFlightRecorderStore,
  createFlightRecorder,
} from "../dist/index.js";

test("recorder builds an LLM prompt and persists a record", async () => {
  const store = new InMemoryFlightRecorderStore();
  const recorder = createFlightRecorder({
    appVersion: "0.1.0-test",
    environment: "test",
    includeRequestHeaders: ["x-request-id"],
    store,
  });

  await recorder.runWithRequest(
    {
      requestId: "req_123",
      method: "POST",
      path: "/api/orders",
      headers: { "x-request-id": "req_123" },
      body: { sku: "sku_1", password: "secret" },
    },
    async () => {
      recorder.recordTimeline("service.call", "OrderService.createOrder");
      recorder.recordMutation({
        model: "Order",
        operation: "create",
        where: { id: "ord_1" },
        after: { id: "ord_1", status: "PENDING" },
      });
      await recorder.finalizeRequest({
        routePath: "/api/orders",
        statusCode: 500,
        responseBody: { error: "boom" },
        responseHeaders: {},
      });
    },
  );

  const allRecords = store.listRecords();
  assert.equal(allRecords.length, 1);
  assert.match(allRecords[0].llmPrompt, /Order/);
  assert.equal(allRecords[0].response.statusCode, 500);
});
