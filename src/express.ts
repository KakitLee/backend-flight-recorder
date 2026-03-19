import type { FlightRecorderActor, FlightRecorderRequestContext, JsonValue } from "./core/types.js";
import type { FlightRecorder } from "./core/recorder.js";

export interface ExpressLikeRequest {
  method: string;
  path?: string;
  originalUrl?: string;
  params?: unknown;
  query?: unknown;
  body?: unknown;
  headers: Record<string, unknown>;
  route?: {
    path?: string;
  };
  ip?: string;
  user?: unknown;
  get?(name: string): string | undefined;
}

export interface ExpressLikeResponse {
  statusCode: number;
  getHeaders(): Record<string, unknown>;
  on(event: "finish" | "close", listener: () => void): this;
  send?(body: unknown): unknown;
  json?(body: unknown): unknown;
}

export type ExpressNextFunction = (error?: unknown) => void;

export interface ExpressFlightRecorderOptions {
  requestIdHeader?: string;
  actorExtractor?: (req: ExpressLikeRequest) => FlightRecorderActor | undefined;
}

function toJsonValue(value: unknown): JsonValue | undefined {
  if (value === undefined) {
    return undefined;
  }
  return JSON.parse(JSON.stringify(value)) as JsonValue;
}

function patchResponseBody(
  response: ExpressLikeResponse,
  capture: (body: JsonValue | undefined) => void,
): void {
  const originalSend = response.send?.bind(response);
  if (originalSend) {
    response.send = (body: unknown) => {
      capture(toJsonValue(body));
      return originalSend(body);
    };
  }

  const originalJson = response.json?.bind(response);
  if (originalJson) {
    response.json = (body: unknown) => {
      capture(toJsonValue(body));
      return originalJson(body);
    };
  }
}

export function createExpressMiddleware(
  recorder: FlightRecorder,
  options: ExpressFlightRecorderOptions = {},
) {
  const requestIdHeader = (options.requestIdHeader ?? "x-request-id").toLowerCase();

  return function backendFlightRecorderMiddleware(
    req: ExpressLikeRequest,
    res: ExpressLikeResponse,
    next: ExpressNextFunction,
  ): void {
    let responseBody: JsonValue | undefined;
    const actor = options.actorExtractor?.(req) ?? (req.user as FlightRecorderActor | undefined);

    patchResponseBody(res, (body) => {
      responseBody = body;
    });

    void recorder
      .runWithRequest(
        {
          requestId:
            typeof req.headers[requestIdHeader] === "string"
              ? (req.headers[requestIdHeader] as string)
              : undefined,
          actor,
          method: req.method,
          path: req.originalUrl ?? req.path ?? "/",
          headers: req.headers,
          body: toJsonValue(req.body),
          query: toJsonValue(req.query),
          params: toJsonValue(req.params),
        },
        async () => {
          res.on("finish", () => {
            void recorder.finalizeRequest({
              routePath: req.route?.path,
              statusCode: res.statusCode,
              responseBody,
              responseHeaders: res.getHeaders(),
            });
          });
          next();
        },
      )
      .catch((error) => {
        next(error);
      });
  };
}
