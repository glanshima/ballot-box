'use server';

import { AuthError } from 'next-auth';
import { signIn, signOut } from '@/auth';
import type { ActionState } from '@/lib/action-utils';
import { errorPayload } from '@/lib/errors/catalogue';
import { logUnexpectedError } from '@/lib/errors/diagnostics';
import { unstable_rethrow } from 'next/navigation';

export async function login(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await signIn('credentials', {
      email: String(fd.get('email') ?? ''),
      password: String(fd.get('password') ?? ''),
      redirectTo: '/admin',
    });
    return null;
  } catch (e) {
    unstable_rethrow(e); // keep successful redirects intact
    if (e instanceof AuthError) return { ...errorPayload('AUTH_INVALID_CREDENTIALS') };
    const referenceId = logUnexpectedError('admin.login', e);
    return { ...errorPayload('SYS_UNEXPECTED', { referenceId }) };
  }
}

export async function logout() {
  await signOut({ redirectTo: '/' });
}
