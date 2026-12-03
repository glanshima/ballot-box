import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Scan again', robots: { index: false, follow: false } };

export default function Expired() {
  return (
    <main className="mx-auto max-w-md px-4 py-16">
      <div className="card text-center" role="alert">
        <h1 className="text-xl font-bold">Scan the code currently on the screen</h1>
        <p className="mt-2 text-slate-700">This code has expired or is not valid. The code at the venue changes every few seconds, so scan it again.</p>
      </div>
    </main>
  );
}
