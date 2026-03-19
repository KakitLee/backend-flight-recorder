import type { FlightRecord, LlmPromptBuildInput } from "../core/types.js";

function summariseMutation(record: FlightRecord): string[] {
  if (record.dbMutations.length === 0) {
    return ["No database mutations were captured for this request."];
  }

  return record.dbMutations.map((mutation, index) => {
    const lines = [
      `${index + 1}. ${mutation.operation.toUpperCase()} ${mutation.model}`,
    ];
    if (mutation.where) {
      lines.push(`   where: ${JSON.stringify(mutation.where)}`);
    }
    if (mutation.before !== undefined) {
      lines.push(`   before: ${JSON.stringify(mutation.before)}`);
    }
    if (mutation.after !== undefined) {
      lines.push(`   after: ${JSON.stringify(mutation.after)}`);
    }
    return lines.join("\n");
  });
}

function inferInvestigationHints(record: FlightRecord): string[] {
  const hints = new Set<string>();
  hints.add(`Trace the handler for ${record.request.method} ${record.request.routePath ?? record.request.path}.`);

  for (const mutation of record.dbMutations) {
    hints.add(`Inspect ${mutation.model}.${mutation.operation} call sites and validation guards.`);
  }

  if (record.errors.length > 0) {
    hints.add("Check the thrown error path and its surrounding transaction boundaries.");
  }

  if (record.response.statusCode >= 500) {
    hints.add("Focus on invariant checks, error handling, and rollback behavior.");
  }

  return [...hints];
}

export function buildLlmDebugPrompt({ record }: LlmPromptBuildInput): string {
  const errorSummary =
    record.errors.length > 0
      ? record.errors
          .map((error) => `${error.name}: ${error.message}${error.stack ? `\n${error.stack}` : ""}`)
          .join("\n\n")
      : "No uncaught error was captured.";

  const timelineSummary =
    record.timeline.length > 0
      ? record.timeline
          .map((entry, index) => `${index + 1}. ${entry.type}${entry.detail ? ` - ${entry.detail}` : ""}`)
          .join("\n")
      : "No timeline entries were captured.";

  const hints = inferInvestigationHints(record);

  return [
    "You are debugging a backend issue in a Node.js service. You already have full read access to the repository.",
    "",
    "Goal:",
    "Determine the most likely root cause of this request, identify the relevant code path, and propose the smallest safe fix.",
    "",
    "Captured request summary:",
    `- Method: ${record.request.method}`,
    `- Path: ${record.request.path}`,
    `- Route: ${record.request.routePath ?? "unknown"}`,
    `- Actor: ${record.actor?.id ?? "unknown"}${record.actor?.role ? ` (role: ${record.actor.role})` : ""}`,
    `- Response status: ${record.response.statusCode}`,
    `- Latency: ${record.response.latencyMs}ms`,
    `- Environment: ${record.environment ?? "unknown"}`,
    `- App version: ${record.appVersion ?? "unknown"}`,
    "",
    "Relevant request payload:",
    JSON.stringify(record.request.body ?? {}, null, 2),
    "",
    "Observed error:",
    errorSummary,
    "",
    "Timeline:",
    timelineSummary,
    "",
    "Database mutations attributed to this request:",
    ...summariseMutation(record),
    "",
    "What to investigate in code:",
    ...hints.map((hint) => `- ${hint}`),
    "",
    "Debugging tasks:",
    "1. Trace the code path from the route handler into the failing service and data layer.",
    "2. Identify the exact statement, branch, or missing guard that caused the incorrect state.",
    "3. State whether the bug is caused by validation gaps, transaction misuse, race conditions, or stale assumptions.",
    "4. Propose a minimal code fix with the expected behavior change.",
    "5. List the tests that should be added or updated.",
    "",
    "Constraints:",
    "- Prefer concrete code-level evidence over guesses.",
    "- If evidence is incomplete, say exactly what is missing.",
    "- Assume secrets have already been redacted.",
  ].join("\n");
}
