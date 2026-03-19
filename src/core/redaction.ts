import type { JsonValue, RedactionOptions } from "./types.js";

const DEFAULT_REPLACEMENT = "[REDACTED]";

function normalizeKey(key: string): string {
  return key.trim().toLowerCase();
}

function redactByPath(
  value: JsonValue | undefined,
  targetPaths: Set<string>,
  replacement: string,
  currentPath = "",
): JsonValue | undefined {
  if (value === undefined || value === null) {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map(
      (item, index) => redactByPath(item, targetPaths, replacement, `${currentPath}[${index}]`) ?? null,
    );
  }

  if (typeof value !== "object") {
    return value;
  }

  const output: Record<string, JsonValue> = {};
  for (const [key, child] of Object.entries(value)) {
    const nextPath = currentPath ? `${currentPath}.${key}` : key;
    if (targetPaths.has(normalizeKey(nextPath)) || targetPaths.has(normalizeKey(key))) {
      output[key] = replacement;
      continue;
    }
    output[key] = redactByPath(child, targetPaths, replacement, nextPath) ?? null;
  }
  return output;
}

export function pickHeaders(
  headers: Record<string, unknown> | undefined,
  includedNames: string[] | undefined,
): Record<string, JsonValue> | undefined {
  if (!headers) {
    return undefined;
  }

  const names = includedNames?.map(normalizeKey);
  const selectedEntries = Object.entries(headers).filter(([headerName]) => {
    if (!names || names.length === 0) {
      return true;
    }
    return names.includes(normalizeKey(headerName));
  });

  if (selectedEntries.length === 0) {
    return undefined;
  }

  const output: Record<string, JsonValue> = {};
  for (const [key, value] of selectedEntries) {
    if (Array.isArray(value)) {
      output[key] = value.filter((item): item is string => typeof item === "string");
    } else if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      output[key] = value;
    }
  }
  return Object.keys(output).length > 0 ? output : undefined;
}

export function applyRedaction(
  value: JsonValue | undefined,
  paths: string[] | undefined,
  replacement = DEFAULT_REPLACEMENT,
): JsonValue | undefined {
  if (!paths || paths.length === 0) {
    return value;
  }
  return redactByPath(value, new Set(paths.map(normalizeKey)), replacement);
}

export function redactHeaders(
  headers: Record<string, JsonValue> | undefined,
  options: RedactionOptions | undefined,
): Record<string, JsonValue> | undefined {
  if (!headers) {
    return undefined;
  }

  const blocked = new Set((options?.headers ?? []).map(normalizeKey));
  const replacement = options?.replacement ?? DEFAULT_REPLACEMENT;
  const output: Record<string, JsonValue> = {};

  for (const [key, value] of Object.entries(headers)) {
    output[key] = blocked.has(normalizeKey(key)) ? replacement : value;
  }

  return output;
}
