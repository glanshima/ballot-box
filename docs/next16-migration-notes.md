# Next.js 16 migration notes

## Temporary ESLint exception

Next.js 16 upgrades `eslint-plugin-react-hooks` to v7. The new
`react-hooks/set-state-in-effect` rule reports 16 existing state
updates inside effects across these components:

- `app/(public)/vote/[token]/BallotForm.tsx`
- `components/ActionForm.tsx`
- `components/DateTimeField.tsx`
- `components/DraftStepShell.tsx`
- `components/ElectionWorkspaceNav.tsx`
- `components/HelpTip.tsx`
- `components/LiveResultsRefresh.tsx`
- `components/LocalTime.tsx`
- `components/LocalTimeWindow.tsx`
- `components/ManualBillingForm.tsx`
- `components/MonitoringDashboard.tsx`
- `components/PinCodeInput.tsx`
- `components/TabNav.tsx`
- `components/landing/LoginCard.tsx` (three sites)

The rule is temporarily set to `warn`, not disabled. Review each
location and refactor state synchronization where appropriate.
Remove the override only after all reported sites are resolved.
Do not suppress the rule at file or project level without review.
