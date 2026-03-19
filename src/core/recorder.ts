import { randomUUID } from "node:crypto";

import { getFlightRecorderContext, runWithFlightRecorderContext } from "./context.js";
import { applyRedaction, pickHeaders, redactHeaders } from "./redaction.js";
import type {
  CapturedRequest,
  CapturedResponse,
  DbMutationRecord,
  FlightRecord,
  FlightRecorderActor,
  FlightRecorderError,
  FlightRecorderOptions,
  FlightRecorderRequestContext,
  JsonValue,
  TimelineEntry,
} from "./types.js";
import { buildLlmDebugPrompt } from "../exporters/llm.js";

export interface StartRequestInput {
  requestId?: string | undefined;
  actor?: FlightRecorderActor | undefined;
  method: string;
  path: string;
  headers?: Record<string, unknown> | undefined;
  body?: JsonValue | undefined;
  query?: JsonValue | undefined;
  params?: JsonValue | undefined;
}

export interface FinalizeRequestInput {
  routePath?: string | undefined;
  statusCode: number;
  responseBody?: JsonValue | undefined;
  responseHeaders?: Record<string, unknown> | undefined;
}

interface NormalizedFlightRecorderOptions {
  enabled: boolean;
  autoInitialize: boolean;
  environment?: string | undefined;
  appVersion?: string | undefined;
  tags?: string[] | undefined;
  includeRequestHeaders: string[];
  includeResponseHeaders: string[];
  recordBody: boolean;
  recordResponseBody: boolean;
  redact?: FlightRecorderOptions["redact"];
  shouldRecord?: FlightRecorderOptions["shouldRecord"];
  store?: FlightRecorderOptions["store"];
  onRecordSaved?: FlightRecorderOptions["onRecordSaved"];
}

export class FlightRecorder {
  private readonly options: NormalizedFlightRecorderOptions;
  private initialized = false;

  constructor(options: FlightRecorderOptions = {}) {
    this.options = {
      enabled: options.enabled ?? true,
      autoInitialize: options.autoInitialize ?? true,
      environment: options.environment,
      appVersion: options.appVersion,
      tags: options.tags,
      includeRequestHeaders: options.includeRequestHeaders ?? [],
      includeResponseHeaders: options.includeResponseHeaders ?? [],
      recordBody: options.recordBody ?? true,
      recordResponseBody: options.recordResponseBody ?? true,
      redact: options.redact,
      shouldRecord: options.shouldRecord,
      store: options.store,
      onRecordSaved: options.onRecordSaved,
    };
  }

  async initialize(): Promise<void> {
    if (this.initialized) {
      return;
    }

    if (this.options.store?.initialize) {
      await this.options.store.initialize();
    }
    this.initialized = true;
  }

  isEnabled(): boolean {
    return this.options.enabled;
  }

  currentContext(): FlightRecorderRequestContext | undefined {
    return getFlightRecorderContext();
  }

  recordTimeline(type: string, detail?: string, data?: JsonValue): void {
    const context = this.currentContext();
    if (!context) {
      return;
    }

    context.timeline.push({
      at: new Date().toISOString(),
      type,
      detail,
      data,
    });
  }

  recordError(error: unknown): void {
    const context = this.currentContext();
    if (!context) {
      return;
    }

    context.errors.push(this.normalizeError(error));
    this.recordTimeline("error", error instanceof Error ? error.message : "unknown error");
  }

  recordMutation(mutation: Omit<DbMutationRecord, "at" | "source"> & { at?: string; source?: "prisma" }): void {
    const context = this.currentContext();
    if (!context) {
      return;
    }

    context.dbMutations.push({
      at: mutation.at ?? new Date().toISOString(),
      source: mutation.source ?? "prisma",
      model: mutation.model,
      operation: mutation.operation,
      where: mutation.where,
      args: mutation.args,
      before: mutation.before,
      after: mutation.after,
    });
  }

  async runWithRequest<T>(
    input: StartRequestInput,
    callback: () => T | Promise<T>,
  ): Promise<T> {
    if (!this.isEnabled()) {
      return await callback();
    }

    if (!this.initialized && this.options.autoInitialize) {
      await this.initialize();
    }

    const headers = redactHeaders(
      pickHeaders(input.headers, this.options.includeRequestHeaders),
      this.options.redact,
    );

    const requestId = input.requestId ?? randomUUID();
    const context: FlightRecorderRequestContext = {
      sessionId: randomUUID(),
      requestId,
      startedAt: Date.now(),
      actor: input.actor,
      method: input.method,
      path: input.path,
      headers,
      timeline: [
        {
          at: new Date().toISOString(),
          type: "http.request.received",
        },
      ],
      dbMutations: [],
      errors: [],
      requestBody: this.options.recordBody
        ? applyRedaction(input.body, this.options.redact?.bodyPaths, this.options.redact?.replacement)
        : undefined,
      requestParams: applyRedaction(
        input.params,
        this.options.redact?.paramsPaths,
        this.options.redact?.replacement,
      ),
      requestQuery: applyRedaction(
        input.query,
        this.options.redact?.queryPaths,
        this.options.redact?.replacement,
      ),
    };

    const shouldRecord = await this.shouldRecord({
      method: input.method,
      path: input.path,
      actor: input.actor,
      headers,
      requestId,
    });

    if (!shouldRecord) {
      return await callback();
    }

    return await runWithFlightRecorderContext(context, async () => {
      try {
        return await callback();
      } catch (error) {
        this.recordError(error);
        throw error;
      }
    });
  }

  async finalizeRequest(input: FinalizeRequestInput): Promise<FlightRecord | undefined> {
    const context = this.currentContext();
    if (!context || !this.isEnabled()) {
      return undefined;
    }

    if (input.responseBody !== undefined) {
      context.responseBody = this.options.recordResponseBody
        ? applyRedaction(input.responseBody, this.options.redact?.bodyPaths, this.options.redact?.replacement)
        : undefined;
    }

    const record = this.buildRecord(context, input);

    if (this.options.store) {
      await this.options.store.saveRecord(record);
    }

    if (this.options.onRecordSaved) {
      await this.options.onRecordSaved(record);
    }

    return record;
  }

  private buildRecord(context: FlightRecorderRequestContext, input: FinalizeRequestInput): FlightRecord {
    const endedAt = new Date().toISOString();
    const request: CapturedRequest = {
      method: context.method,
      path: context.path,
      routePath: input.routePath,
      params: context.requestParams,
      query: context.requestQuery,
      headers: context.headers,
      body: context.requestBody,
    };
    const response: CapturedResponse = {
      statusCode: input.statusCode,
      body: context.responseBody,
      headers: redactHeaders(
        pickHeaders(input.responseHeaders, this.options.includeResponseHeaders),
        this.options.redact,
      ),
      latencyMs: Date.now() - context.startedAt,
    };

    const timeline: TimelineEntry[] = [
      ...context.timeline,
      {
        at: endedAt,
        type: "http.response.sent",
        detail: `${input.statusCode}`,
      },
    ];

    const errors: FlightRecorderError[] = [...context.errors];

    const record: FlightRecord = {
      sessionId: context.sessionId,
      requestId: context.requestId,
      startedAt: new Date(context.startedAt).toISOString(),
      endedAt,
      environment: this.options.environment,
      appVersion: this.options.appVersion,
      tags: this.options.tags,
      actor: context.actor,
      request,
      response,
      errors,
      timeline,
      dbMutations: [...context.dbMutations],
      llmContext: {
        requestId: context.requestId,
        routePath: input.routePath ?? null,
        actorId: context.actor?.id ?? null,
        statusCode: input.statusCode,
      },
    };

    record.llmPrompt = buildLlmDebugPrompt({ record });
    return record;
  }

  private normalizeError(error: unknown): FlightRecorderError {
    if (error instanceof Error) {
      return {
        name: error.name,
        message: error.message,
        stack: error.stack,
      };
    }

    return {
      name: "UnknownError",
      message: typeof error === "string" ? error : JSON.stringify(error),
    };
  }

  private async shouldRecord(input: {
    method: string;
    path: string;
    actor?: FlightRecorderActor | undefined;
    headers?: Record<string, JsonValue> | undefined;
    requestId: string;
  }): Promise<boolean> {
    if (this.options.shouldRecord === undefined) {
      return true;
    }
    if (typeof this.options.shouldRecord === "boolean") {
      return this.options.shouldRecord;
    }
    return await this.options.shouldRecord(input);
  }
}

export function createFlightRecorder(options: FlightRecorderOptions = {}): FlightRecorder {
  return new FlightRecorder(options);
}
