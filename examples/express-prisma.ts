import express from "express";
import { Pool } from "pg";
import { PrismaClient } from "@prisma/client";
import {
  allRecordFilters,
  createFlightRecorder,
  createPostgresFlightRecorderStore,
  matchActorIds,
  matchHeader,
  matchRoutes,
} from "../src/index.js";
import { createExpressMiddleware } from "../src/express.js";
import { attachPrismaFlightRecorder } from "../src/prisma.js";

const app = express();
app.use(express.json());

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient();

const recorder = createFlightRecorder({
  environment: process.env.NODE_ENV,
  appVersion: process.env.APP_VERSION,
  includeRequestHeaders: ["x-request-id", "user-agent", "x-debug-session"],
  includeResponseHeaders: ["content-type"],
  shouldRecord: allRecordFilters(
    matchRoutes([/^\/api\//], { methods: ["POST", "PUT", "PATCH", "DELETE"] }),
    matchHeader("x-debug-session", ["on"]),
  ),
  redact: {
    headers: ["authorization", "cookie"],
    bodyPaths: ["password", "token", "creditCard.number"],
  },
  store: createPostgresFlightRecorderStore({
    executor: {
      query: (sql, params) => pool.query(sql, params),
    },
  }),
});

app.use(
  createExpressMiddleware(recorder, {
    actorExtractor: (req) => ({
      id: typeof req.user === "object" && req.user ? (req.user as { id?: string }).id : undefined,
    }),
  }),
);

attachPrismaFlightRecorder(recorder, prisma, {
  captureBefore: true,
});

app.post("/api/orders", async (req, res) => {
  const order = await prisma.order.create({
    data: {
      sku: req.body.sku,
      createdById: req.body.userId,
    },
  });

  res.status(201).json(order);
});

app.post("/api/debug/users/:id/replay", async (req, res) => {
  const targetedRecorder = createFlightRecorder({
    shouldRecord: allRecordFilters(
      matchRoutes(["/api/debug/users/:id/replay"]),
      matchActorIds([req.params.id]),
    ),
  });

  void targetedRecorder;
  res.json({ ok: true });
});
