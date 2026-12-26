/** Logs a traceable, sanitized diagnostic without an exception message or request data. */
export function logUnexpectedError(scope: string, error: unknown): string {
  const referenceId = globalThis.crypto.randomUUID();
  const errorName = error instanceof Error ? error.name : 'UnknownError';
  // The first stack line repeats the exception message, which may contain user data.
  const stackFrames = error instanceof Error ? error.stack?.split('\\n').slice(1).join('\\n') : undefined;
  const databaseError = safeDatabaseErrorMetadata(error);
  console.error(JSON.stringify({
    event: 'app.unexpected_error',
    referenceId,
    scope,
    errorName,
    ...(databaseError ? { databaseError } : {}),
    ...(stackFrames ? { stackFrames } : {}),
  }));
  return referenceId;
}

/**
 * Neon/Postgres errors expose useful structured fields. Log only a strict
 * allowlist; never log the raw message, query, parameters, or arbitrary fields.
 */
function safeDatabaseErrorMetadata(error: unknown): Record<string, string> | undefined {
  if (!error || typeof error !== 'object') return undefined;

  const source = error as Record<string, unknown>;
  const result: Record<string, string> = {};

  const code = source.code;
  if (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code)) {
    result.code = code;
  }

  for (const key of ['severity', 'schema', 'table', 'column', 'constraint'] as const) {
    const value = source[key];
    if (
      typeof value === 'string' &&
      value.length > 0 &&
      value.length <= 128 &&
      /^[A-Za-z0-9_$.-]+$/.test(value)
    ) {
      result[key] = value;
    }
  }

  return Object.keys(result).length ? result : undefined;
}

type RequestErrorContext = {
  routerKind: 'Pages Router' | 'App Router';
  routePath: string;
  routeType: 'render' | 'route' | 'action' | 'middleware';
  renderSource?: 'react-server-components' | 'react-server-components-payload' | 'server-rendering';
};

/** Logs a render/request failure with its Next.js digest, without request URLs, headers, or exception text. */
export function logRequestError(
  error: unknown,
  request: { method: string },
  context: RequestErrorContext,
): string {
  const value = error instanceof Error ? error : null;
  const digest = error && typeof error === 'object' && 'digest' in error
    ? (error as { digest?: unknown }).digest
    : undefined;
  const referenceId = typeof digest === 'string' && digest.length <= 128
    ? digest
    : globalThis.crypto.randomUUID();
  const stackFrames = value?.stack?.split('\\n').slice(1).join('\\n');

  console.error(JSON.stringify({
    event: 'app.request_error',
    referenceId,
    routerKind: context.routerKind,
    routePath: context.routePath,
    routeType: context.routeType,
    ...(context.renderSource ? { renderSource: context.renderSource } : {}),
    method: request.method,
    errorName: value?.name ?? 'UnknownError',
    ...(stackFrames ? { stackFrames } : {}),
  }));
  return referenceId;
}
