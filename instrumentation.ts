import { logRequestError } from './lib/errors/diagnostics';

type RequestErrorContext = {
  routerKind: 'Pages Router' | 'App Router';
  routePath: string;
  routeType: 'render' | 'route' | 'action' | 'middleware';
  renderSource?: 'react-server-components' | 'react-server-components-payload' | 'server-rendering';
  revalidateReason: 'on-demand' | 'stale' | undefined;
};

/** Next.js server hook: make page and request failures searchable in hosting logs by digest. */
export function onRequestError(
  error: unknown,
  request: Readonly<{ path: string; method: string; headers: NodeJS.Dict<string | string[]> }>,
  context: Readonly<RequestErrorContext>,
) {
  // The raw request path may contain voter tokens or other private identifiers; use Next's route template.
  return logRequestError(error, request, context);
}
