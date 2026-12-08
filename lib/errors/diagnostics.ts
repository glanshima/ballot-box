/** Logs a traceable, sanitized diagnostic without an exception message or request data. */
export function logUnexpectedError(scope: string, error: unknown): string {
  const referenceId = globalThis.crypto.randomUUID();
  const errorName = error instanceof Error ? error.name : 'UnknownError';
  // The first stack line repeats the exception message, which may contain user data.
  const stackFrames = error instanceof Error ? error.stack?.split('\n').slice(1).join('\n') : undefined;
  console.error(JSON.stringify({ event: 'app.unexpected_error', referenceId, scope, errorName, ...(stackFrames ? { stackFrames } : {}) }));
  return referenceId;
}
