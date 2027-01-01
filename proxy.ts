import { NextResponse } from 'next/server';
import NextAuth from 'next-auth';
import { authConfig } from './auth.config';

const { auth } = NextAuth(authConfig);

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const SUPER_ONLY = ['/admin/admins', '/admin/platform-settings'];
const PUBLIC_AUTH_PAGES = new Set(['/admin/login', '/admin/forgot', '/admin/reset']);

function isSameOrigin(req: Parameters<Parameters<typeof auth>[0]>[0]) {
  // Fetch Metadata is browser-generated and avoids false rejections when a
  // reverse proxy rewrites the request URL seen by Next middleware.
  if (req.headers.get('sec-fetch-site') === 'same-origin') return true;

  // Browsers normally send Origin on form POSTs. Some proxy/browser combinations
  // omit it and send Referer instead, so derive the origin from Referer in that case.
  const headerOrigin = req.headers.get('origin');
  const rawOrigin = headerOrigin && headerOrigin !== 'null' ? headerOrigin : req.headers.get('referer');
  if (!rawOrigin) return false;
  let origin: string;
  try { origin = new URL(rawOrigin).origin; } catch { return false; }

  const allowed = new Set([req.nextUrl.origin]);
  // Behind a reverse proxy, nextUrl may contain the internal origin while
  // browsers send the public origin. Accept the proxy-provided public origin
  // only when both forwarded host and protocol are present.
  const forwardedHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const forwardedProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  const protocol = forwardedProto && /^[a-z][a-z0-9+.-]*$/i.test(forwardedProto)
    ? forwardedProto.toLowerCase()
    : req.nextUrl.protocol.replace(/:$/, '').toLowerCase();
  // Match the externally visible host Vercel (or another reverse proxy) uses,
  // even if it supplies only one of the forwarded headers.
  for (const host of [forwardedHost, req.headers.get('host')]) {
    if (!host) continue;
    try { allowed.add(new URL(`${protocol}://${host.toLowerCase()}`).origin); } catch { /* ignore malformed proxy header */ }
  }
  return allowed.has(origin);
}

/**
 * First line of defence for /admin and /api/admin. Every server action and
 * route handler ALSO re-checks the session and the caller's rights (lib/authz.ts).
 */
export const proxy = auth((req) => {
  const { pathname } = req.nextUrl;
  const isApi = pathname.startsWith('/api/');

  // Temporary safe diagnostics for the password-link first-navigation issue.
  // Never log the token, full URL, or any query parameter values.
  if (pathname === '/admin/reset') {
    const rawReferer = req.headers.get('referer');
    let refererOrigin: string | null = null;
    if (rawReferer) {
      try { refererOrigin = new URL(rawReferer).origin; } catch { /* ignore malformed referer */ }
    }
    console.info('[password-token] proxy navigation', {
      requestId: req.headers.get('x-vercel-id') ?? 'unavailable',
      method: req.method,
      tokenPresent: req.nextUrl.searchParams.has('token'),
      queryKeys: [...new Set(req.nextUrl.searchParams.keys())].sort(),
      userAgent: req.headers.get('user-agent')?.slice(0, 180) ?? null,
      secFetchDest: req.headers.get('sec-fetch-dest'),
      secFetchMode: req.headers.get('sec-fetch-mode'),
      secFetchSite: req.headers.get('sec-fetch-site'),
      secFetchUser: req.headers.get('sec-fetch-user'),
      purpose: req.headers.get('purpose'),
      secPurpose: req.headers.get('sec-purpose'),
      refererPresent: Boolean(rawReferer),
      refererOrigin,
    });
  }

  // CSRF: state-changing requests must be same-origin (cookies are also SameSite=Lax).
  if (UNSAFE.has(req.method)) {
    if (!isSameOrigin(req)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
  }

  const user = req.auth?.user;

  if (PUBLIC_AUTH_PAGES.has(pathname)) {
    // `expired` means the cookie survived but the database rejected it (password
    // or role change, deactivation). Without this exemption the login -> dashboard
    // and dashboard -> login redirects would loop.
    if (user && pathname === '/admin/login' && !req.nextUrl.searchParams.has('expired')) {
      return NextResponse.redirect(new URL('/admin', req.nextUrl));
    }
    return NextResponse.next();
  }

  if (!user) {
    if (isApi) return NextResponse.json({ error: 'Unauthorised' }, { status: 401 });
    return NextResponse.redirect(new URL('/', req.nextUrl));
  }

  if (SUPER_ONLY.some((p) => pathname === p || pathname.startsWith(`${p}/`)) && user.role !== 'super_admin') {
    return NextResponse.redirect(new URL('/admin', req.nextUrl));
  }

  return NextResponse.next();
});

export const config = { matcher: ['/admin/:path*', '/api/admin/:path*'] };
