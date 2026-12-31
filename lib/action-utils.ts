import { unstable_rethrow } from 'next/navigation';
import { ZodError } from 'zod';
import { AppError } from './app-error';
import { errorPayload, type ErrorCode, type ErrorSeverity } from './errors/catalogue';
import { logUnexpectedError } from './errors/diagnostics';

export { AppError };

export type ActionState = {
  ok: boolean; error?: string; message?: string; link?: string;
  code?: ErrorCode; errorCode?: ErrorCode; title?: string; nextStep?: string; whereToGo?: string; contact?: string;
  severity?: ErrorSeverity; retryable?: boolean; referenceId?: string;
  operationMayHaveChanged?: boolean;
} | null;

/** Wrap a server action body: returns {ok,error|message|link}, rethrows redirects/notFound. */
export async function run(fn: () => Promise<string | { message: string; link?: string } | void>): Promise<ActionState> {
  try {
    const result = await fn();
    if (typeof result === 'string') return { ok: true, message: result };
    if (result) return { ok: true, message: result.message, link: result.link };
    return { ok: true };
  } catch (e) {
    unstable_rethrow(e);
    if (e instanceof AppError) return {
      ok: false, error: e.message,
      ...(e.code ? { code: e.code, errorCode: e.code } : {}),
      ...(e.title ? { title: e.title } : {}), ...(e.nextStep ? { nextStep: e.nextStep } : {}),
      ...(e.whereToGo ? { whereToGo: e.whereToGo } : {}), ...(e.contact ? { contact: e.contact } : {}),
      ...(e.severity ? { severity: e.severity } : {}), ...(e.retryable !== undefined ? { retryable: e.retryable } : {}),
      ...(e.operationMayHaveChanged ? { operationMayHaveChanged: true } : {}),
    };
    if (e instanceof ZodError) {
      const details = errorPayload('SYS_VALIDATION', { message: e.issues[0]?.message ?? 'Some information is missing or invalid.' });
      return { ...details, errorCode: details.code };
    }
    const referenceId = logUnexpectedError('server_action', e);
    const details = errorPayload('SYS_UNEXPECTED', { referenceId });
    return { ...details, errorCode: details.code };
  }
}

/** Empty strings become undefined so optional zod fields behave. */
export function getStr(fd: FormData, key: string): string | undefined {
  const v = fd.get(key);
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  return t === '' ? undefined : t;
}

export const getBool = (fd: FormData, key: string) => fd.get(key) === 'on' || fd.get(key) === 'true';
