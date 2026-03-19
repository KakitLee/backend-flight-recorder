export type JsonPrimitive = string | number | boolean | null;

export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

export interface FlightRecorderActor {
  id?: string | undefined;
  email?: string | undefined;
  role?: string | undefined;
  [key: string]: JsonValue | undefined;
}

export interface CapturedRequest {
  method: string;
  path: string;
  routePath?: string | undefined;
  params?: JsonValue | undefined;
  query?: JsonValue | undefined;
  headers?: Record<string, JsonValue> | undefined;
  body?: JsonValue | undefined;
  ip?: string | undefined;
  userAgent?: string | undefined;
}

export interface CapturedResponse {
  statusCode: number;
  body?: JsonValue | undefined;
  headers?: Record<string, JsonValue> | undefined;
  latencyMs: number;
}

export interface FlightRecorderError {
  name: string;
  message: string;
  stack?: string | undefined;
}

export interface TimelineEntry {
  at: string;
  type: string;
  detail?: string | undefined;
  data?: JsonValue | undefined;
}

export interface DbMutationRecord {
  at: string;
  source: "prisma";
  model: string;
  operation: string;
  where?: JsonValue | undefined;
  args?: JsonValue | undefined;
  before?: JsonValue | undefined;
  after?: JsonValue | undefined;
}

export interface FlightRecord {
  sessionId: string;
  requestId: string;
  startedAt: string;
  endedAt: string;
  environment?: string | undefined;
  appVersion?: string | undefined;
  tags?: string[] | undefined;
  actor?: FlightRecorderActor | undefined;
  request: CapturedRequest;
  response: CapturedResponse;
  errors: FlightRecorderError[];
  timeline: TimelineEntry[];
  dbMutations: DbMutationRecord[];
  llmPrompt?: string | undefined;
  llmContext?: JsonValue | undefined;
}

export interface RedactionOptions {
  headers?: string[] | undefined;
  bodyPaths?: string[] | undefined;
  queryPaths?: string[] | undefined;
  paramsPaths?: string[] | undefined;
  replacement?: string | undefined;
}

export interface RecordFilterContext {
  method: string;
  path: string;
  actor?: FlightRecorderActor | undefined;
  headers?: Record<string, JsonValue> | undefined;
  requestId: string;
}

export type RecordFilter =
  | boolean
  | ((context: RecordFilterContext) => boolean | Promise<boolean>);

export interface FlightRecorderStore {
  initialize?(): Promise<void>;
  saveRecord(record: FlightRecord): Promise<void>;
}

export interface FlightRecorderOptions {
  enabled?: boolean | undefined;
  autoInitialize?: boolean | undefined;
  environment?: string | undefined;
  appVersion?: string | undefined;
  tags?: string[] | undefined;
  includeRequestHeaders?: string[] | undefined;
  includeResponseHeaders?: string[] | undefined;
  recordBody?: boolean | undefined;
  recordResponseBody?: boolean | undefined;
  redact?: RedactionOptions | undefined;
  shouldRecord?: RecordFilter | undefined;
  store?: FlightRecorderStore | undefined;
  onRecordSaved?: ((record: FlightRecord) => void | Promise<void>) | undefined;
}

export interface FlightRecorderRequestContext {
  sessionId: string;
  requestId: string;
  startedAt: number;
  actor?: FlightRecorderActor | undefined;
  method: string;
  path: string;
  headers?: Record<string, JsonValue> | undefined;
  timeline: TimelineEntry[];
  dbMutations: DbMutationRecord[];
  errors: FlightRecorderError[];
  requestBody?: JsonValue | undefined;
  requestParams?: JsonValue | undefined;
  requestQuery?: JsonValue | undefined;
  responseBody?: JsonValue | undefined;
}

export interface LlmPromptBuildInput {
  record: FlightRecord;
}
