import { NextResponse } from 'next/server';
import { errorPayload } from './errors/catalogue';

export const NO_STORE = { 'Cache-Control': 'no-store' } as const;

/** Origin check for every state-changing POST (missing Origin is refused). */
export function originOk(request: Request): boolean {
  const origin = request.headers.get('origin');
  return !!origin && origin === new URL(request.url).origin;
}

export function cookieFrom(request: Request, name: string): string | undefined {
  const raw = request.headers.get('cookie');
  if (!raw) return undefined;
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}

export const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  NextResponse.json(body, { status, headers: { ...NO_STORE, ...extra } });

export const tooMany = () => json(errorPayload('SYS_RATE_LIMITED'), 429);
export const forbidden = () => json({ error: 'Forbidden' }, 403);
