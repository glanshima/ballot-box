/** Logs a traceable, sanitized diagnostic without an exception message or request data. */
export function logUnexpectedError(scope: string, error: unknown): string {
  const referenceId = globalThis.crypto.randomUUID();
  const errorName = error instanceof Error ? error.name : 'UnknownError';
  // The first stack line repeats the exception message, which may contain user data.
  const stackFrames = error instanceof Error ? error.stack?.split('\n').slice(1).join('\n') : undefined;
  console.error(JSON.stringify({ event: 'app.unexpected_error', referenceId, scope, errorName, ...(stackFrames ? { stackFrames } : {}) }));
  return referenceId;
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
  const stackFrames = value?.stack?.split('\n').slice(1).join('\n');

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
