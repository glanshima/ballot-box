'use client';

import { ErrorMessage } from '@/components/ErrorMessage';

export default function AppErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-4 px-4 py-12">
    <ErrorMessage title="We could not load this page" message="An unexpected problem stopped the page from loading. No private election or ballot details are shown here." nextStep="Try loading the page again. If the problem continues, contact the administrator with the reference number." referenceId={error.digest} />
    <button type="button" onClick={reset} className="btn btn-primary self-start">Try again</button>
  </main>;
}
