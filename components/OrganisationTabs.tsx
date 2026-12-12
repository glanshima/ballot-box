'use client';

import { useId, useState, type ReactNode } from 'react';

type Props = {
  identity: ReactNode;
  departments: ReactNode;
  access: ReactNode;
  lifecycle: ReactNode;
};

const tabs = [
  { id: 'identity', label: 'Identity & Branding' },
  { id: 'departments', label: 'Departments' },
  { id: 'access', label: 'Access & Accounts' },
  { id: 'lifecycle', label: 'Lifecycle & Status' },
] as const;

export function OrganisationTabs({ identity, departments, access, lifecycle }: Props) {
  const [active, setActive] = useState<(typeof tabs)[number]['id']>('identity');
  const instanceId = useId();
  const panels = { identity, departments, access, lifecycle };

  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="Organisation settings" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`${instanceId}-tab-${tab.id}`}
            aria-selected={active === tab.id}
            aria-controls={`${instanceId}-panel-${tab.id}`}
            onClick={() => setActive(tab.id)}
            className={`min-h-10 rounded-lg border px-3 py-2 text-left text-xs font-semibold transition sm:text-sm ${active === tab.id ? 'border-indigo-300 bg-indigo-50 text-indigo-800' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {tabs.map((tab) => (
        <section
          key={tab.id}
          role="tabpanel"
          id={`${instanceId}-panel-${tab.id}`}
          aria-labelledby={`${instanceId}-tab-${tab.id}`}
          hidden={active !== tab.id}
          className="min-w-0 space-y-4"
        >
          {panels[tab.id]}
        </section>
      ))}
    </div>
  );
}
