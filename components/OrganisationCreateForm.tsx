'use client';

import { useState } from 'react';
import type { ActionState } from '@/lib/action-utils';
import { ActionForm } from '@/components/ActionForm';

export function OrganisationCreateForm({ action }: {
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>;
}) {
  const [name, setName] = useState('');
  const slug = name.normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);

  return (
    <ActionForm action={action} className="flex flex-wrap items-end gap-3" submitLabel="Create organisation" resetOnSuccess>
      <div className="min-w-64 flex-1">
        <label className="label" htmlFor="organisation-name">Name</label>
        <input className="input" id="organisation-name" name="name" required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} />
        <p className="hint mt-1">URL slug preview: <span className="font-medium text-slate-700">{slug || '—'}</span></p>
      </div>
    </ActionForm>
  );
}
