import type { FlightRecord, FlightRecorderStore, JsonValue } from "./core/types.js";

export interface SqlExecutor {
  query(sql: string, params?: unknown[]): Promise<unknown>;
}

export interface PostgresStoreOptions {
  executor: SqlExecutor;
  schemaName?: string;
  autoCreateTables?: boolean;
}

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`;
}

function qualify(schemaName: string, tableName: string): string {
  return `${quoteIdentifier(schemaName)}.${quoteIdentifier(tableName)}`;
}

function jsonParam(value: JsonValue | undefined): string | null {
  return value === undefined ? null : JSON.stringify(value);
}

export function getPostgresSchemaSql(schemaName = "public"): string[] {
  const sessions = qualify(schemaName, "flight_recorder_sessions");
  const mutations = qualify(schemaName, "flight_recorder_db_mutations");
  const errors = qualify(schemaName, "flight_recorder_errors");

  return [
    `CREATE TABLE IF NOT EXISTS ${sessions} (
      session_id TEXT PRIMARY KEY,
      request_id TEXT NOT NULL,
      started_at TIMESTAMPTZ NOT NULL,
      ended_at TIMESTAMPTZ NOT NULL,
      environment TEXT,
      app_version TEXT,
      tags JSONB,
      actor JSONB,
      request JSONB NOT NULL,
      response JSONB NOT NULL,
      timeline JSONB NOT NULL,
      llm_prompt TEXT,
      llm_context JSONB
    );`,
    `CREATE INDEX IF NOT EXISTS flight_recorder_sessions_request_id_idx
      ON ${sessions} (request_id);`,
    `CREATE TABLE IF NOT EXISTS ${mutations} (
      id BIGSERIAL PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES ${sessions}(session_id) ON DELETE CASCADE,
      recorded_at TIMESTAMPTZ NOT NULL,
      source TEXT NOT NULL,
      model TEXT NOT NULL,
      operation TEXT NOT NULL,
      where_json JSONB,
      args_json JSONB,
      before_json JSONB,
      after_json JSONB
    );`,
    `CREATE TABLE IF NOT EXISTS ${errors} (
      id BIGSERIAL PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES ${sessions}(session_id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      message TEXT NOT NULL,
      stack TEXT
    );`,
  ];
}

export class PostgresFlightRecorderStore implements FlightRecorderStore {
  private readonly executor: SqlExecutor;
  private readonly schemaName: string;
  private readonly autoCreateTables: boolean;
  private initialized = false;

  constructor(options: PostgresStoreOptions) {
    this.executor = options.executor;
    this.schemaName = options.schemaName ?? "public";
    this.autoCreateTables = options.autoCreateTables ?? true;
  }

  async initialize(): Promise<void> {
    if (this.initialized || !this.autoCreateTables) {
      this.initialized = true;
      return;
    }

    const statements = getPostgresSchemaSql(this.schemaName);
    for (const sql of statements) {
      await this.executor.query(sql);
    }
    this.initialized = true;
  }

  async saveRecord(record: FlightRecord): Promise<void> {
    if (!this.initialized) {
      await this.initialize();
    }

    const sessions = qualify(this.schemaName, "flight_recorder_sessions");
    const mutations = qualify(this.schemaName, "flight_recorder_db_mutations");
    const errors = qualify(this.schemaName, "flight_recorder_errors");

    await this.executor.query(
      `INSERT INTO ${sessions} (
        session_id, request_id, started_at, ended_at, environment, app_version,
        tags, actor, request, response, timeline, llm_prompt, llm_context
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        $7::jsonb, $8::jsonb, $9::jsonb, $10::jsonb, $11::jsonb, $12, $13::jsonb
      )
      ON CONFLICT (session_id) DO UPDATE SET
        ended_at = EXCLUDED.ended_at,
        environment = EXCLUDED.environment,
        app_version = EXCLUDED.app_version,
        tags = EXCLUDED.tags,
        actor = EXCLUDED.actor,
        request = EXCLUDED.request,
        response = EXCLUDED.response,
        timeline = EXCLUDED.timeline,
        llm_prompt = EXCLUDED.llm_prompt,
        llm_context = EXCLUDED.llm_context;`,
      [
        record.sessionId,
        record.requestId,
        record.startedAt,
        record.endedAt,
        record.environment ?? null,
        record.appVersion ?? null,
        jsonParam(record.tags as JsonValue | undefined),
        jsonParam(record.actor as JsonValue | undefined),
        JSON.stringify(record.request),
        JSON.stringify(record.response),
        JSON.stringify(record.timeline),
        record.llmPrompt ?? null,
        jsonParam(record.llmContext),
      ],
    );

    await this.executor.query(`DELETE FROM ${mutations} WHERE session_id = $1;`, [record.sessionId]);
    for (const mutation of record.dbMutations) {
      await this.executor.query(
        `INSERT INTO ${mutations} (
          session_id, recorded_at, source, model, operation, where_json, args_json, before_json, after_json
        ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8::jsonb, $9::jsonb);`,
        [
          record.sessionId,
          mutation.at,
          mutation.source,
          mutation.model,
          mutation.operation,
          jsonParam(mutation.where),
          jsonParam(mutation.args),
          jsonParam(mutation.before),
          jsonParam(mutation.after),
        ],
      );
    }

    await this.executor.query(`DELETE FROM ${errors} WHERE session_id = $1;`, [record.sessionId]);
    for (const error of record.errors) {
      await this.executor.query(
        `INSERT INTO ${errors} (session_id, name, message, stack) VALUES ($1, $2, $3, $4);`,
        [record.sessionId, error.name, error.message, error.stack ?? null],
      );
    }
  }
}

export function createPostgresFlightRecorderStore(
  options: PostgresStoreOptions,
): PostgresFlightRecorderStore {
  return new PostgresFlightRecorderStore(options);
}
