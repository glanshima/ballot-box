/** Logs a traceable, sanitized diagnostic without an exception message or request data. */
export function logUnexpectedError(scope: string, error: unknown): string {
  const referenceId = globalThis.crypto.randomUUID();
  const errorName = error instanceof Error ? error.name : 'UnknownError';
  const stackFrames = safeStackFrames(error);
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
 * Keep only ordinary runtime stack-frame lines. Some database drivers put the
 * SQL statement and bound parameters in Error.stack, so logging the raw stack
 * would disclose payment and other user data.
 */
function safeStackFrames(error: unknown): string | undefined {
  if (!(error instanceof Error) || typeof error.stack !== 'string') return undefined;
  const frames = error.stack.split('\n').slice(1)
    .filter((line) => /^\s+at\s+[A-Za-z0-9_$.[\]<>:/\\ -]+(?:\s+\([^\r\n]*\))?$/.test(line));
  return frames.length ? frames.slice(0, 12).join('\n') : undefined;
}

/**
 * Neon/Postgres errors expose useful structured fields, sometimes through a
 * wrapped cause. Walk a short cause chain and log only this strict allowlist;
 * never log raw messages, SQL, parameters, or arbitrary fields.
 */
function safeDatabaseErrorMetadata(error: unknown): Record<string, string> | undefined {
  let current: unknown = error;
  const result: Record<string, string> = {};

  for (let depth = 0; depth < 4 && current && typeof current === 'object'; depth += 1) {
    const source = current as Record<string, unknown>;
    const code = source.code;
    if (!result.code && typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code)) {
      result.code = code;
    }

    for (const key of ['severity', 'schema', 'table', 'column', 'constraint'] as const) {
      if (result[key]) continue;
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

    current = source.cause;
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
  const stackFrames = safeStackFrames(error);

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
