'use client';

import { useState } from 'react';

const COMMON_POSITIONS = [
  'President', 'Vice President', 'Secretary', 'Assistant Secretary', 'Treasurer',
  'Assistant Treasurer', 'Financial Secretary', 'Organising Secretary',
  'Public Relations Officer', 'Social Secretary', 'Welfare Officer', 'Auditor',
  'Provost', 'Women Leader', 'Youth Leader', 'Trustee',
];

export function PositionsPicker({ initialPositions = [], initialSeats = {} }: { initialPositions?: string[]; initialSeats?: Record<string, number> }) {
  const [selected, setSelected] = useState<string[]>(initialPositions);
  const [seats, setSeats] = useState<Record<string, number>>(() => Object.fromEntries(initialPositions.map((p) => [p, initialSeats[p] ?? 1])));
  const [customPositions, setCustomPositions] = useState(() => initialPositions.filter((p) => !COMMON_POSITIONS.includes(p)));
  const [newPosition, setNewPosition] = useState('');
  const [error, setError] = useState<string | null>(null);

  function toggle(position: string) {
    if (selected.includes(position)) {
      setSelected(selected.filter((p) => p !== position));
      setSeats((values) => { const next = { ...values }; delete next[position]; return next; });
      return;
    }
    if (selected.length >= 30) { setError('An election can have up to 30 positions.'); return; }
    setError(null);
    setSeats((values) => ({ ...values, [position]: initialSeats[position] ?? 1 }));
    setSelected([...selected, position]);
  }

  function addPosition() {
    const position = newPosition.trim().replace(/\s+/g, ' ');
    if (!position) return;
    if (position.length > 100) return setError('Position names must be 100 characters or fewer.');
    if ([...COMMON_POSITIONS, ...customPositions].some((p) => p.toLowerCase() === position.toLowerCase())) return setError('That position is already in the list. Select it from the list instead.');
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
    setSeats((current) => { const next = { ...current }; delete next[position]; return next; });
  }

  return <div className="space-y-3">
    <span className="label">Positions and available seats</span>
    <p className="hint">Select the ballot positions and set how many seats are available for each. These settings lock when the election launches.</p>
    <fieldset className="grid gap-2 rounded-lg border border-slate-200 p-3 sm:grid-cols-2">
      <legend className="px-1 text-xs font-semibold text-slate-700">Common association positions</legend>
      {COMMON_POSITIONS.map((position) => <label key={position} className="flex min-h-9 items-center gap-2 text-sm">
        <input type="checkbox" checked={selected.includes(position)} onChange={() => toggle(position)} className="h-4 w-4 accent-indigo-700" />
        {position}
      </label>)}
    </fieldset>
    {customPositions.length > 0 && <fieldset className="grid gap-2 rounded-lg border border-slate-200 p-3 sm:grid-cols-2">
      <legend className="px-1 text-xs font-semibold text-slate-700">Custom positions</legend>
      {customPositions.map((position) => <div key={position} className="flex min-h-9 items-center gap-2 text-sm">
        <label className="flex flex-1 items-center gap-2"><input type="checkbox" checked={selected.includes(position)} onChange={() => toggle(position)} className="h-4 w-4 accent-indigo-700" />{position}</label>
        <button type="button" className="text-xs text-red-700 underline" onClick={() => removeCustom(position)}>Remove</button>
      </div>)}
    </fieldset>}
    {selected.length > 0 && <fieldset className="space-y-2 rounded-lg border border-slate-200 p-3">
      <legend className="px-1 text-xs font-semibold text-slate-700">Seats by position</legend>
      {selected.map((position) => <div key={position} className="grid grid-cols-[1fr_7rem] items-center gap-3">
        <span className="text-sm">{position}</span>
        <input className="input" aria-label={`Available seats for ${position}`} type="number" min={1} max={100} value={seats[position] ?? 1} onChange={(event) => setSeats((current) => ({ ...current, [position]: Math.min(100, Math.max(1, Number(event.target.value) || 1)) }))} />
      </div>)}
    </fieldset>}
    <div className="flex flex-col gap-2 sm:flex-row">
      <input aria-label="New position name" className="input" maxLength={100} placeholder="Add another position" value={newPosition} onChange={(e) => setNewPosition(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addPosition(); } }} />
      <button type="button" className="btn btn-secondary shrink-0" onClick={addPosition}>Add more</button>
    </div>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    <p className="text-xs text-slate-600">{selected.length} position(s) selected. Leave all unchecked if this election has no separate offices.</p>
    <input type="hidden" name="nominationPositions" value={selected.join('\n')} />
    <input type="hidden" name="positionSeats" value={JSON.stringify(Object.fromEntries(selected.map((p) => [p, seats[p] ?? 1])))} />
  </div>;
}
