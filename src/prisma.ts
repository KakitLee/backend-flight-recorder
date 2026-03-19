import type { FlightRecorder } from "./core/recorder.js";
import type { JsonValue } from "./core/types.js";

export interface PrismaMiddlewareParams {
  model?: string;
  action: string;
  args?: Record<string, unknown>;
}

export interface PrismaMiddleware {
  $use(
    middleware: (
      params: PrismaMiddlewareParams,
      next: (params: PrismaMiddlewareParams) => Promise<unknown>,
    ) => Promise<unknown>,
  ): void;
}

export interface PrismaFlightRecorderOptions {
  captureBefore?: boolean;
  captureArgs?: boolean;
  operations?: string[];
}

const DEFAULT_OPERATIONS = new Set([
  "create",
  "createMany",
  "update",
  "updateMany",
  "upsert",
  "delete",
  "deleteMany",
]);

function cloneJson(value: unknown): JsonValue | undefined {
  if (value === undefined) {
    return undefined;
  }
  return JSON.parse(JSON.stringify(value)) as JsonValue;
}

async function inferBeforeState(
  prisma: PrismaMiddleware & Record<string, unknown>,
  params: PrismaMiddlewareParams,
): Promise<JsonValue | undefined> {
  if (!params.model || !params.args?.where) {
    return undefined;
  }

  const delegate = prisma[params.model.charAt(0).toLowerCase() + params.model.slice(1)] as
    | { findUnique?: (args: Record<string, unknown>) => Promise<unknown> }
    | undefined;

  if (!delegate?.findUnique) {
    return undefined;
  }

  try {
    const result = await delegate.findUnique({ where: params.args.where as Record<string, unknown> });
    return cloneJson(result);
  } catch {
    return undefined;
  }
}

export function attachPrismaFlightRecorder(
  recorder: FlightRecorder,
  prisma: PrismaMiddleware & Record<string, unknown>,
  options: PrismaFlightRecorderOptions = {},
): void {
  const allowedOperations = new Set(options.operations ?? [...DEFAULT_OPERATIONS]);

  prisma.$use(async (params, next) => {
    const context = recorder.currentContext();
    if (!context || !allowedOperations.has(params.action)) {
      return await next(params);
    }

    const before = options.captureBefore === false ? undefined : await inferBeforeState(prisma, params);
    const result = await next(params);

    recorder.recordMutation({
      model: params.model ?? "unknown",
      operation: params.action,
      where: cloneJson(params.args?.where),
      args: options.captureArgs === false ? undefined : cloneJson(params.args),
      before,
      after: cloneJson(result),
    });

    recorder.recordTimeline("db.mutation", `${params.model ?? "unknown"}.${params.action}`);
    return result;
  });
}
