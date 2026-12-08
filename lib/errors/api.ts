import { errorPayload, type ErrorCode } from './catalogue';
import { logUnexpectedError } from './diagnostics';

export function unexpectedApiError(scope: string, error: unknown) {
  const referenceId = logUnexpectedError(scope, error);
  return errorPayload('SYS_UNEXPECTED', { referenceId });
}

export function codedApiError(code: ErrorCode, message?: string) {
  return errorPayload(code, { ...(message ? { message } : {}) });
}
