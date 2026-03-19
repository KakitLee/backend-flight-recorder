import type { FlightRecorderActor, RecordFilter, RecordFilterContext } from "./types.js";

export interface RouteFilterOptions {
  methods?: string[] | undefined;
}

type RouteMatcher = string | RegExp;

function normalizeMethod(method: string): string {
  return method.trim().toUpperCase();
}

function matchesRoute(path: string, matcher: RouteMatcher): boolean {
  if (typeof matcher === "string") {
    return path === matcher;
  }
  return matcher.test(path);
}

function hasActorId(actor: FlightRecorderActor | undefined, actorIds: Set<string>): boolean {
  return typeof actor?.id === "string" && actorIds.has(actor.id);
}

export function matchRoutes(
  routes: RouteMatcher[],
  options: RouteFilterOptions = {},
): RecordFilter {
  const allowedMethods = options.methods ? new Set(options.methods.map(normalizeMethod)) : undefined;

  return (context: RecordFilterContext) => {
    if (allowedMethods && !allowedMethods.has(normalizeMethod(context.method))) {
      return false;
    }

    return routes.some((route) => matchesRoute(context.path, route));
  };
}

export function matchActorIds(actorIds: string[]): RecordFilter {
  const allowedActorIds = new Set(actorIds);
  return (context: RecordFilterContext) => hasActorId(context.actor, allowedActorIds);
}

export function matchHeader(
  headerName: string,
  expectedValues?: string[] | undefined,
): RecordFilter {
  const normalizedHeaderName = headerName.toLowerCase();
  const allowedValues = expectedValues ? new Set(expectedValues) : undefined;

  return (context: RecordFilterContext) => {
    const value = context.headers?.[normalizedHeaderName];
    if (typeof value !== "string") {
      return false;
    }
    if (!allowedValues) {
      return true;
    }
    return allowedValues.has(value);
  };
}

export function allRecordFilters(...filters: RecordFilter[]): RecordFilter {
  return async (context: RecordFilterContext) => {
    for (const filter of filters) {
      const result = typeof filter === "boolean" ? filter : await filter(context);
      if (!result) {
        return false;
      }
    }
    return true;
  };
}

export function anyRecordFilter(...filters: RecordFilter[]): RecordFilter {
  return async (context: RecordFilterContext) => {
    for (const filter of filters) {
      const result = typeof filter === "boolean" ? filter : await filter(context);
      if (result) {
        return true;
      }
    }
    return false;
  };
}

export function notRecordFilter(filter: RecordFilter): RecordFilter {
  return async (context: RecordFilterContext) => {
    const result = typeof filter === "boolean" ? filter : await filter(context);
    return !result;
  };
}
