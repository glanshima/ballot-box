'use client';

import { useState } from 'react';

const COMMON_POSITIONS = [
  'President',
  'Vice President',
  'General Secretary',
  'Assistant Secretary',
  'Treasurer',
  'Financial Secretary',
  'Auditor',
  'Public Relations Officer',
  'Welfare Officer',
  'Organising Secretary',
  'Provost',
  'Chaplain',
  'Social Secretary',
  'Sports Secretary',
  'Assistant Treasurer',
  'Assistant Public Relations Officer',
];

export function PositionsPicker({
  initialPositions = [],
  initialSeats = {},
}: {
  initialPositions?: string[];
  initialSeats?: Record<string, number>;
}) {
  const [selected, setSelected] = useState<string[]>(initialPositions);
  const [seats, setSeats] = useState<Record<string, number>>(() =>
    Object.fromEntries(initialPositions.map((p) => [p, initialSeats[p] ?? 1])),
  );
  const [customPositions, setCustomPositions] = useState(() =>
    initialPositions.filter((p) => !COMMON_POSITIONS.includes(p)),
  );
  const [newPosition, setNewPosition] = useState('');
  const [error, setError] = useState<string | null>(null);

  function toggle(position: string) {
    if (selected.includes(position)) {
      setSelected((current) => current.filter((p) => p !== position));
      setSeats((values) => {
        const next = { ...values };
        delete next[position];
        return next;
      });
      setError(null);
      return;
    }
    if (selected.length >= 30) {
      setError('An election can have up to 30 positions.');
      return;
    }
    setError(null);
    setSeats((values) => ({ ...values, [position]: initialSeats[position] ?? 1 }));
    setSelected((current) => [...current, position]);
  }

  function stepSeats(position: string, delta: number) {
    setSeats((current) => {
      const currentValue = current[position] ?? 1;
      const next = Math.min(100, Math.max(1, currentValue + delta));
      return { ...current, [position]: next };
    });
  }

  function setExactSeats(position: string, raw: string) {
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return;
    setSeats((current) => ({ ...current, [position]: Math.min(100, Math.max(1, parsed)) }));
  }

  function addPosition() {
    const position = newPosition.trim().replace(/\s+/g, ' ');
    if (!position) return;
    if (position.length > 100) return setError('Position names must be 100 characters or fewer.');
    if ([...COMMON_POSITIONS, ...customPositions].some((p) => p.toLowerCase() === position.toLowerCase())) {
      return setError('That position is already in the list. Select it from the list instead.');
    }
    if (selected.length >= 30) return setError('An election can have up to 30 positions.');
    setCustomPositions((current) => [...current, position]);
    setSelected((current) => [...current, position]);
    setSeats((current) => ({ ...current, [position]: 1 }));
    setNewPosition('');
    setError(null);
  }

  function removeCustom(position: string) {
    setCustomPositions((current) => current.filter((p) => p !== position));
    setSelected((current) => current.filter((p) => p !== position));
    setSeats((current) => {
      const next = { ...current };
      delete next[position];
      return next;
    });
  }

  return (
    <div id="positions" className="space-y-4">
      <div>
        <span className="label">Positions and seats</span>
        <p className="hint mt-0">
          Select the offices for this election and adjust available seats for each. Positions lock once the election launches.
        </p>
      </div>

      <fieldset className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5">
        <legend className="px-1.5 text-xs font-semibold uppercase tracking-wider text-slate-600">
          Common positions
        </legend>
        <div className="mt-1 flex flex-wrap gap-2">
          {COMMON_POSITIONS.map((position) => {
            const active = selected.includes(position);
            return (
              <button
                key={position}
                type="button"
                aria-pressed={active}
                onClick={() => toggle(position)}
                className={`inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm font-medium transition ${
                  active
                    ? 'border-indigo-700 bg-indigo-700 text-white shadow-sm'
                    : 'border-slate-300 bg-white text-slate-700 hover:border-indigo-400 hover:bg-indigo-50/60'
                }`}
              >
                <span aria-hidden="true" className="text-xs font-bold">
                  {active ? '✓' : '+'}
                </span>
                <span>{position}</span>
              </button>
            );
          })}
        </div>
      </fieldset>

      {customPositions.length > 0 && (
        <fieldset className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5">
          <legend className="px-1.5 text-xs font-semibold uppercase tracking-wider text-slate-600">
            Custom positions
          </legend>
          <div className="mt-1 flex flex-wrap gap-2">
            {customPositions.map((position) => {
              const active = selected.includes(position);
              return (
                <div
                  key={position}
                  className={`inline-flex min-h-10 items-center overflow-hidden rounded-full border ${
                    active ? 'border-indigo-700 bg-indigo-50' : 'border-slate-300 bg-white'
                  }`}
                >
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggle(position)}
                    className={`inline-flex min-h-10 items-center gap-1.5 px-3 py-1.5 text-sm font-medium ${
                      active ? 'text-indigo-950' : 'text-slate-700'
                    }`}
                  >
                    <span aria-hidden="true" className="text-xs font-bold">
                      {active ? '✓' : '+'}
                    </span>
                    <span>{position}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove custom position ${position}`}
                    onClick={() => removeCustom(position)}
                    className="mr-1 inline-flex h-8 w-8 items-center justify-center rounded-full text-xs font-semibold text-slate-500 hover:bg-red-50 hover:text-red-700"
                  >
                    ×
                  </button>
                </div>
              );
            })}
          </div>
        </fieldset>
      )}

      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          aria-label="New custom position name"
          className="input"
          maxLength={100}
          placeholder="Add a custom position (e.g. Chief Whip)"
          value={newPosition}
          onChange={(e) => setNewPosition(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addPosition();
            }
          }}
        />
        <button type="button" className="btn btn-secondary shrink-0" onClick={addPosition}>
          + Add custom
        </button>
      </div>

      {selected.length > 0 && (
        <fieldset className="rounded-xl border border-slate-200 bg-white p-3.5">
          <legend className="px-1.5 text-xs font-semibold uppercase tracking-wider text-slate-600">
            Selected positions &amp; seats ({selected.length})
          </legend>
          <div className="mt-1 grid gap-2 sm:grid-cols-2">
            {selected.map((position) => {
              const count = seats[position] ?? 1;
              return (
                <div
                  key={position}
                  className="flex items-center justify-between gap-2 rounded-control border border-slate-200 bg-slate-50/70 px-3 py-2"
                >
                  <span className="min-w-0 truncate text-sm font-semibold text-slate-800">{position}</span>
                  <div className="flex shrink-0 items-center gap-1" role="group" aria-label={`Seats for ${position}`}>
                    <button
                      type="button"
                      onClick={() => stepSeats(position, -1)}
                      disabled={count <= 1}
                      aria-label={`Decrease seats for ${position}`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-control border border-slate-300 bg-white text-sm font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                    >
                      −
                    </button>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={count}
                      aria-label={`Available seats for ${position}`}
                      onChange={(e) => setExactSeats(position, e.target.value)}
                      className="h-8 w-12 rounded-control border border-slate-300 bg-white text-center text-sm font-semibold tabular-nums text-slate-900 focus:border-indigo-700 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => stepSeats(position, 1)}
                      disabled={count >= 100}
                      aria-label={`Increase seats for ${position}`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-control border border-slate-300 bg-white text-sm font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                    >
                      +
                    </button>
                    <button
                      type="button"
                      onClick={() => toggle(position)}
                      aria-label={`Deselect ${position}`}
                      className="ml-1 inline-flex h-8 w-8 items-center justify-center rounded-control text-xs text-slate-500 hover:bg-red-50 hover:text-red-700"
                    >
                      ×
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </fieldset>
      )}

      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <p className="text-xs text-slate-600">
        {selected.length} position(s) selected. Candidate elections require at least one position and candidate before launch.
      </p>
      <input type="hidden" name="nominationPositions" value={selected.join('\n')} />
      <input
        type="hidden"
        name="positionSeats"
        value={JSON.stringify(Object.fromEntries(selected.map((p) => [p, seats[p] ?? 1])))}
      />
    </div>
  );
}
