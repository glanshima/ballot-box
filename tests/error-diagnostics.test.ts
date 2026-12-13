import { afterEach, describe, expect, it, vi } from 'vitest';
import { logRequestError } from '@/lib/errors/diagnostics';

describe('request error diagnostics', () => {
  afterEach(() => vi.restoreAllMocks());

  it('logs the page digest and safe route context without request secrets or exception text', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = Object.assign(new Error('private voter token abc123'), { digest: '3955165064' });

    const referenceId = logRequestError(error, { method: 'GET' }, {
      routerKind: 'App Router',
      routePath: '/vote/[token]',
      routeType: 'render',
      renderSource: 'server-rendering',
    });

    expect(referenceId).toBe('3955165064');
    const diagnostic = JSON.parse(String(log.mock.calls[0]?.[0])) as Record<string, unknown>;
    expect(diagnostic).toMatchObject({
      event: 'app.request_error',
      referenceId: '3955165064',
      routerKind: 'App Router',
      routePath: '/vote/[token]',
      routeType: 'render',
      method: 'GET',
      errorName: 'Error',
    });
    expect(JSON.stringify(diagnostic)).not.toContain('abc123');
    expect(JSON.stringify(diagnostic)).not.toContain('private voter token');
  });

  it('creates a reference when Next.js does not provide a digest', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const referenceId = logRequestError(new TypeError('failure'), { method: 'POST' }, {
      routerKind: 'App Router',
      routePath: '/api/vote',
      routeType: 'route',
    });
    expect(referenceId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(JSON.parse(String(log.mock.calls[0]?.[0])).referenceId).toBe(referenceId);
  });
});
