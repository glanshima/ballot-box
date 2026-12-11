import { eq } from 'drizzle-orm';
import { AccessSettingPanel, AccessSettingsProvider } from '@/components/AccessSettingVisibility';
import { ActionForm } from '@/components/ActionForm';
import { CopyButton } from '@/components/CopyButton';
import { ElectionSharePanel } from '@/components/ElectionSharePanel';
import { HelpTip } from '@/components/HelpTip';
import { ShareLinkButton } from '@/components/ShareLinkButton';
import {
  grantPresenceOverride,
  rotateSharedLink,
  saveChannels,
  saveSharingCategories,
  saveVenue,
  sendAccessCodes,
  setBlindMode,
  setCodeGrant,
  setSharedVoting,
} from '@/lib/actions/sharing';
import { isSuper, type AdminUser } from '@/lib/authz';
import { decrypt } from '@/lib/crypto';
import { getDb } from '@/lib/db/client';
import { admins, electionAdmins, voters, type Election } from '@/lib/db/schema';
import { appUrl } from '@/lib/env';
import { canDistributeCodes } from '@/lib/grants';
import { mailtoHref } from '@/lib/mailto';
import { availableChannels, CHANNEL_LABEL, DEFAULT_MULTICHANNEL_ORDER, planDelivery, presetOf } from '@/lib/messaging/channels';
import type { Channel } from '@/lib/messaging/types';

export async function AccessSection({
  election,
  user,
}: {
  election: Election;
  user: AdminUser;
}) {
  const id = election.id;
  const db = getDb();
  const superUser = isSuper(user);
  const draft = election.status === 'draft';
  const avail = availableChannels();
  const chosen = election.deliveryChannels as Channel[];
  const preset = presetOf(chosen);
  const list = await db
    .select({ email: voters.email, phone: voters.phone, hasCode: voters.accessCodeHash })
    .from(voters)
    .where(eq(voters.electionId, id));
  const plan = planDelivery(list, chosen);
  const withCode = list.filter((v) => v.hasCode).length;
  const canCodes = await canDistributeCodes(user, election);
  const votingCategoryEnabled = election.sharingCategories?.voting === true;
  let sharedUrl: string | null = null;
  let sharedLinkDecryptFailed = false;
  if (votingCategoryEnabled && election.sharedVotingEnabled && election.publicVoteTokenEnc) {
    try {
      sharedUrl = `${appUrl()}/vote/s/${decrypt(election.publicVoteTokenEnc)}`;
    } catch {
      sharedLinkDecryptFailed = true;
    }
  }
  const managers = superUser
    ? await db
        .select({
          id: admins.id,
          name: admins.name,
          email: admins.email,
          grant: electionAdmins.canDistributeAccessCodes,
        })
        .from(electionAdmins)
        .innerJoin(admins, eq(admins.id, electionAdmins.adminId))
        .where(eq(electionAdmins.electionId, id))
    : [];
  const voterList =
    election.votingLocation === 'venue_only'
      ? await db
          .select({ id: voters.id, email: voters.email, phone: voters.phone, name: voters.name })
          .from(voters)
          .where(eq(voters.electionId, id))
      : [];

  return (
    <section id="access" className="space-y-6 scroll-mt-24">
      <section className="card">
        <div className="mb-1 flex items-center gap-2">
          <h2 className="font-bold text-slate-900">Delivery channels &amp; voter PINs</h2>
          <HelpTip label="Delivery and voter PIN settings">
            A voter receives one message using the first configured channel with an address. OTP enables code verification on shared voting links; pre-election PIN setup lets verified voters create a private PIN, which admins cannot view.
          </HelpTip>
        </div>
        <p className="mb-3 text-sm text-slate-700">
          Each voter gets exactly one message, on the first channel (in priority order) they have an address for.{' '}
          {plan.unreachable} voter(s) currently unreachable; worst case {plan.worstCaseMessages} message(s) if every channel fails.
        </p>
        {avail.length === 0 && (
          <p className="mb-3 rounded bg-amber-50 p-3 text-sm text-amber-900">
            No provider is configured. Set the provider environment variables first.
          </p>
        )}
        {draft ? (
          <ActionForm action={saveChannels.bind(null, id)} submitLabel="Save channels" className="space-y-3">
            <AccessSettingsProvider
              initialPreset={preset}
              initialPinSetup={election.pinSetupBeforeOpen}
              initialLocation={election.votingLocation}
              initialGeofence={election.requireGeofence}
            >
              <input type="hidden" name="order" value={DEFAULT_MULTICHANNEL_ORDER.join(',')} />
              {(['email', 'sms', 'whatsapp', 'multichannel'] as const).map((p) => (
                <label key={p} className="flex min-h-11 items-center gap-2 text-sm">
                  <input
                    className="h-5 w-5 accent-indigo-700"
                    type="radio"
                    name="preset"
                    value={p}
                    defaultChecked={preset === p}
                    disabled={p === 'multichannel' ? avail.length < 2 : !avail.includes(p as Channel)}
                  />
                  {p === 'multichannel'
                    ? 'Multichannel (priority: Email, WhatsApp, SMS)'
                    : `${CHANNEL_LABEL[p as Channel]} only`}
                </label>
              ))}
              <AccessSettingPanel when="multichannel">
                <fieldset className="ml-6 flex flex-wrap gap-4 text-sm">
                  {DEFAULT_MULTICHANNEL_ORDER.map((c) => (
                    <label key={c} className="flex min-h-11 items-center gap-2">
                      <input
                        className="h-5 w-5 accent-indigo-700"
                        type="checkbox"
                        name="channels"
                        value={c}
                        defaultChecked={chosen.includes(c)}
                        disabled={!avail.includes(c)}
                      />{' '}
                      {CHANNEL_LABEL[c]}
                    </label>
                  ))}
                </fieldset>
              </AccessSettingPanel>
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input
                  className="h-5 w-5 accent-indigo-700"
                  type="checkbox"
                  name="allowOtp"
                  defaultChecked={election.allowOtp}
                />{' '}
                Allow one-time codes on the shared link (turn off for access-code-only)
              </label>
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input
                  className="h-5 w-5 accent-indigo-700"
                  type="checkbox"
                  name="pinSetupBeforeOpen"
                  defaultChecked={election.pinSetupBeforeOpen}
                  disabled={election.voterVerificationMethod === 'legacy' && !election.allowOtp}
                />{' '}
                Let voters set a private PIN before voting opens
              </label>
              <AccessSettingPanel when="pin">
                <div className="ml-6 grid gap-3 sm:grid-cols-2">
                  <label className="block text-sm">
                    PIN pattern
                    <select name="voterPinPattern" defaultValue={election.voterPinPattern} className="input mt-1">
                      <option value="numeric">Numbers only</option>
                      <option value="alphanumeric">Letters and numbers</option>
                    </select>
                  </label>
                  <label className="block text-sm">
                    PIN length
                    <select name="voterPinLength" defaultValue={String(election.voterPinLength)} className="input mt-1">
                      {[4, 5, 6, 7, 8].map((n) => (
                        <option key={n} value={n}>
                          {n} characters
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </AccessSettingPanel>
            </AccessSettingsProvider>
            <p className="ml-6 text-xs text-slate-600">
              Choose a PIN 4–8 characters long. When enabled, voters verify using this election&apos;s configured voter method, then set their PIN. No ballot or candidate choices are shown until voting opens.
            </p>
            {election.voterVerificationMethod === 'legacy' && !election.allowOtp && (
              <p className="ml-6 text-xs text-amber-800">
                Enable one-time codes above before using PIN setup for email or phone voter verification.
              </p>
            )}
          </ActionForm>
        ) : (
          <div className="space-y-1 text-sm text-slate-700">
            <p>
              Channels: {chosen.map((c) => CHANNEL_LABEL[c]).join(' → ')}. PIN setup before opening:{' '}
              {election.pinSetupBeforeOpen
                ? `on (${election.voterPinPattern}, ${election.voterPinLength} characters)`
                : 'off'}
              .
            </p>
            <p>These settings lock when the election launches.</p>
          </div>
        )}
      </section>

      <section className="card">
        <div className="mb-1 flex items-center gap-2">
          <h2 className="font-bold text-slate-900">Shared voting link</h2>
          <HelpTip label="Shared voting link">
            One link is shared among voters; each voter still verifies with the election’s allowed method. Rotating the link invalidates the old link and all active sessions.
          </HelpTip>
        </div>
        {!superUser ? (
          <p className="text-sm text-slate-700">
            {election.sharedVotingEnabled
              ? 'Shared voting is enabled for this election. The link is managed by a super admin.'
              : 'Shared voting is off.'}
          </p>
        ) : !votingCategoryEnabled ? (
          <p className="rounded-control border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" role="status">
            Public sharing for the general voting link is disabled. Enable “General voting link” in{' '}
            <a className="font-semibold underline underline-offset-2" href="#public-sharing-categories">Public sharing categories</a>{' '}
            before copying or sharing this link.
          </p>
        ) : sharedLinkDecryptFailed ? (
          <div className="space-y-3" role="alert">
            <p className="rounded-control border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
              The saved shared link cannot be decrypted with the current Production <code>APP_ENCRYPTION_KEY</code>. Restore the original key to keep this link. If it is unavailable, rotate the link to create a replacement; this immediately invalidates the old link and active sessions.
            </p>
            <ActionForm
              action={rotateSharedLink.bind(null, id)}
              submitLabel="Rotate and replace shared link"
              submitClass="btn btn-danger"
              confirm="Replace the shared voting link? The old link and every active voter session will stop working immediately."
            />
          </div>
        ) : sharedUrl ? (
          <div className="space-y-3">
            {draft && (
              <p className="rounded-control border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
                This election is still a draft. The ballot stays hidden until you launch it.
              </p>
            )}
            <p className="break-all rounded bg-slate-100 p-2 font-mono text-xs">{sharedUrl}</p>
            <div className="flex flex-wrap gap-2">
              <CopyButton value={sharedUrl} label="Copy link" />
              <ShareLinkButton url={sharedUrl} title={election.title} />
              <a
                className="btn btn-secondary btn-sm"
                href={`https://wa.me/?text=${encodeURIComponent(sharedUrl)}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Share on WhatsApp
              </a>
              <a className="btn btn-secondary btn-sm" href={`sms:?body=${encodeURIComponent(sharedUrl)}`}>
                SMS
              </a>
              <a className="btn btn-secondary btn-sm" href={mailtoHref({ subject: `Voting link: ${election.title}`, message: `Use this link to access voting for ${election.title}:`, link: sharedUrl, organizationName: election.brandingOrgName, organizationEmail: election.brandingOrgEmail })}>
                Email
              </a>
            </div>
            <div className="flex flex-wrap gap-3">
              <ActionForm
                action={rotateSharedLink.bind(null, id)}
                submitLabel="Rotate link"
                submitClass="btn btn-secondary"
                confirm="Rotate the shared link? The old link and every active voter session stop working immediately."
              />
              <ActionForm
                action={setSharedVoting.bind(null, id, false)}
                submitLabel="Disable"
                submitClass="btn btn-danger"
                confirm="Disable shared voting? Active sessions end now."
              />
            </div>
          </div>
        ) : draft ? (
          <ActionForm action={setSharedVoting.bind(null, id, true)} submitLabel="Enable shared voting" />
        ) : (
          <p className="text-sm text-slate-700">Shared voting can only be enabled while the election is a draft.</p>
        )}
      </section>

      <section className="card">
        <div className="mb-1 flex items-center gap-2">
          <h2 className="font-bold text-slate-900">Access codes</h2>
          <HelpTip label="Access codes and blind delivery">
            Codes are stored as hashes and can be shown only when first generated for download. Blind mode sends newly generated codes directly to voters, so admins cannot view or export them.
          </HelpTip>
        </div>
        <p className="mb-3 text-sm text-slate-700">
          {withCode} of {list.length} voter(s) have a code. Codes are hashed; they are shown once and can never be exported again.
        </p>
        {election.blindCodeDelivery ? (
          <p className="mb-3 rounded bg-indigo-50 p-3 text-sm text-indigo-950">
            Blind distribution is on: codes are generated and sent directly to voters. Nobody can see or export them.
          </p>
        ) : null}
        {!canCodes ? (
          <p className="text-sm text-slate-700">
            You do not have permission to distribute access codes for this election.
          </p>
        ) : election.blindCodeDelivery ? (
          <ActionForm
            action={sendAccessCodes.bind(null, id)}
            submitLabel="Send access codes"
            confirm="Generate a fresh code for every voter who has not voted and send it? Earlier codes stop working."
          />
        ) : (
          <div className="space-y-3">
            <form method="post" action={`/api/admin/elections/${id}/access-codes`} className="flex flex-wrap items-end gap-3">
              <input type="hidden" name="mode" value="missing" />
              <button className="btn btn-primary">Generate missing codes &amp; download CSV</button>
            </form>
            <form method="post" action={`/api/admin/elections/${id}/access-codes`} className="flex flex-wrap items-end gap-3">
              <input type="hidden" name="mode" value="all" />
              <div>
                <label className="label" htmlFor="confirm">
                  Type REGENERATE to replace every code
                </label>
                <input id="confirm" name="confirm" className="input" autoComplete="off" />
              </div>
              <button className="btn btn-danger">Regenerate all</button>
            </form>
          </div>
        )}
        {superUser && draft && (
          <div className="mt-4 border-t pt-3">
            <ActionForm
              action={setBlindMode.bind(null, id, !election.blindCodeDelivery)}
              submitLabel={election.blindCodeDelivery ? 'Turn blind mode off' : 'Turn blind mode on'}
              submitClass="btn btn-secondary"
            />
          </div>
        )}
        {superUser && (
          <div className="mt-4 border-t pt-3">
            <div className="mb-2 flex items-center gap-2">
              <h3 className="text-sm font-semibold">Who may distribute codes</h3>
              <HelpTip label="Code distribution permission">
                This permission allows an assigned election manager to distribute access codes for this election. It does not grant access to other elections.
              </HelpTip>
            </div>
            {managers.length === 0 ? (
              <p className="text-sm text-slate-600">Assign managers under Election admins first.</p>
            ) : (
              managers.map((m) => (
                <div key={m.id} className="flex items-center justify-between gap-3 py-1 text-sm">
                  <span>
                    {m.name} <span className="text-slate-600">({m.email})</span>
                  </span>
                  <ActionForm
                    action={setCodeGrant.bind(null, id, m.id, !m.grant)}
                    submitLabel={m.grant ? 'Revoke' : 'Grant'}
                    submitClass="btn btn-secondary btn-sm"
                  />
                </div>
              ))
            )}
          </div>
        )}
      </section>

      <section className="card">
        <div className="mb-1 flex items-center gap-2">
          <h2 className="font-bold text-slate-900">Voting location &amp; venue</h2>
          <HelpTip label="Venue and location checks">
            Venue-only voting requires voters to confirm presence using the rotating QR code shown on the venue screen. The optional geofence checks their current location for this request; the app does not store it.
          </HelpTip>
        </div>
        {draft ? (
          <ActionForm action={saveVenue.bind(null, id)} submitLabel="Save venue settings" className="space-y-3">
            <AccessSettingsProvider
              initialPreset={preset}
              initialPinSetup={election.pinSetupBeforeOpen}
              initialLocation={election.votingLocation}
              initialGeofence={election.requireGeofence}
            >
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input
                  className="h-5 w-5 accent-indigo-700"
                  type="radio"
                  name="votingLocation"
                  value="anywhere"
                  defaultChecked={election.votingLocation === 'anywhere'}
                />{' '}
                Anywhere
              </label>
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input
                  className="h-5 w-5 accent-indigo-700"
                  type="radio"
                  name="votingLocation"
                  value="venue_only"
                  defaultChecked={election.votingLocation === 'venue_only'}
                />{' '}
                At the venue only (rotating QR on a screen)
              </label>
              <AccessSettingPanel when="venue">
                <div className="space-y-3">
                  <div>
                    <label className="label">Venue name</label>
                    <input name="venueName" className="input" defaultValue={election.venueName ?? ''} />
                  </div>
                  <label className="flex min-h-11 items-center gap-2 text-sm">
                    <input
                      className="h-5 w-5 accent-indigo-700"
                      type="checkbox"
                      name="requireGeofence"
                      defaultChecked={election.requireGeofence}
                    />{' '}
                    Also check the voter&apos;s location (never stored)
                  </label>
                  <AccessSettingPanel when="geofence">
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="label">Latitude</label>
                        <input name="venueLat" className="input" defaultValue={election.venueLat ?? ''} inputMode="decimal" />
                      </div>
                      <div>
                        <label className="label">Longitude</label>
                        <input name="venueLng" className="input" defaultValue={election.venueLng ?? ''} inputMode="decimal" />
                      </div>
                      <div>
                        <label className="label">Radius (m)</label>
                        <input
                          name="venueRadiusM"
                          className="input"
                          defaultValue={election.venueRadiusM ?? 150}
                          inputMode="numeric"
                        />
                      </div>
                    </div>
                  </AccessSettingPanel>
                </div>
              </AccessSettingPanel>
            </AccessSettingsProvider>
          </ActionForm>
        ) : (
          <p className="text-sm text-slate-700">
            {election.votingLocation === 'venue_only'
              ? `Venue only${election.venueName ? `: ${election.venueName}` : ''}.`
              : 'Anywhere.'}{' '}
            Locked after launch.
          </p>
        )}
        {election.votingLocation === 'venue_only' && election.status === 'open' && (
          <ActionForm
            action={grantPresenceOverride.bind(null, id)}
            submitLabel="Grant 15-minute override"
            className="mt-4 space-y-3 border-t pt-3"
          >
            <h3 className="text-sm font-semibold">Presence exception for one voter</h3>
            <select name="voterId" className="input" required>
              <option value="">Choose a voter…</option>
              {voterList.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name ?? v.email ?? v.phone}
                </option>
              ))}
            </select>
            <input name="reason" className="input" placeholder="Reason (recorded in the audit log)" required />
          </ActionForm>
        )}
      </section>

      {superUser && (
        <section id="public-sharing-categories" className="card scroll-mt-6 space-y-3">
          <h2 className="font-bold">Public sharing categories</h2>
          <p className="text-sm text-slate-700">
            Choose which public information officers assigned to this election may share. All categories start disabled, including for existing elections. Results remain subject to publication settings.
          </p>
          <ActionForm action={saveSharingCategories.bind(null, id)} submitLabel="Save sharing settings">
            {(
              [
                ['announcement', 'Election announcement'],
                ['voting', 'General voting link'],
                ['nomination', 'Nomination link'],
                ['contestants', 'Contestant information'],
                ['results', 'Published election results'],
                ['outcome', 'Election outcome announcement'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex min-h-11 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name={key}
                  defaultChecked={election.sharingCategories?.[key] === true}
                  className="h-5 w-5 accent-indigo-700"
                />
                {label}
              </label>
            ))}
          </ActionForm>
        </section>
      )}

      <ElectionSharePanel electionId={id} canManageCategories={superUser} />
    </section>
  );
}
