'use client';

import { createContext, useContext, useState, type ReactNode, type ChangeEvent } from 'react';

type State = { preset: string; pinSetup: boolean; location: string; geofence: boolean };
const AccessContext = createContext<State | null>(null);

export function AccessSettingsProvider({ initialPreset, initialPinSetup, initialLocation, initialGeofence, children }: {
  initialPreset: string; initialPinSetup: boolean; initialLocation: string; initialGeofence: boolean; children: ReactNode;
}) {
  const [state, setState] = useState<State>({ preset: initialPreset, pinSetup: initialPinSetup, location: initialLocation, geofence: initialGeofence });
  function update(event: ChangeEvent<HTMLDivElement>) {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    if (target.name === 'preset') setState((current) => ({ ...current, preset: target.value }));
    if (target.name === 'pinSetupBeforeOpen') setState((current) => ({ ...current, pinSetup: target.checked }));
    if (target.name === 'votingLocation') setState((current) => ({ ...current, location: target.value }));
    if (target.name === 'requireGeofence') setState((current) => ({ ...current, geofence: target.checked }));
  }
  return <AccessContext.Provider value={state}><div onChange={update}>{children}</div></AccessContext.Provider>;
}

export function AccessSettingPanel({ when, children }: { when: 'multichannel' | 'pin' | 'venue' | 'geofence'; children: ReactNode }) {
  const state = useContext(AccessContext);
  if (!state) throw new Error('AccessSettingPanel must be inside AccessSettingsProvider');
  const visible = when === 'multichannel' ? state.preset === 'multichannel' : when === 'pin' ? state.pinSetup : when === 'venue' ? state.location === 'venue_only' : state.location === 'venue_only' && state.geofence;
  return <div hidden={!visible}>{children}</div>;
}
