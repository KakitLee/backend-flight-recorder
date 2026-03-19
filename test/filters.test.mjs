import test from "node:test";
import assert from "node:assert/strict";

import {
  allRecordFilters,
  anyRecordFilter,
  matchActorIds,
  matchHeader,
  matchRoutes,
  notRecordFilter,
} from "../dist/index.js";

test("route and actor filters compose for targeted recording", async () => {
  const filter = allRecordFilters(
    matchRoutes(["/api/orders", /^\/api\/users\/.+/], { methods: ["POST"] }),
    anyRecordFilter(matchActorIds(["user_1"]), matchHeader("x-debug-session", ["on"])),
  );

  assert.equal(
    await filter({
      method: "POST",
      path: "/api/orders",
      actor: { id: "user_1" },
      headers: {},
      requestId: "req_1",
    }),
    true,
  );

  assert.equal(
    await filter({
      method: "GET",
      path: "/api/orders",
      actor: { id: "user_1" },
      headers: {},
      requestId: "req_2",
    }),
    false,
  );

  assert.equal(
    await filter({
      method: "POST",
      path: "/api/orders",
      actor: { id: "user_2" },
      headers: { "x-debug-session": "on" },
      requestId: "req_3",
    }),
    true,
  );
});

test("notRecordFilter inverts a matcher", async () => {
  const filter = notRecordFilter(matchRoutes(["/health"]));

  assert.equal(
    await filter({
      method: "GET",
      path: "/health",
      headers: {},
      requestId: "req_4",
    }),
    false,
  );

  assert.equal(
    await filter({
      method: "GET",
      path: "/api/orders",
      headers: {},
      requestId: "req_5",
    }),
    true,
  );
});
