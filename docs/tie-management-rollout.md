# Tie management rollout and rollback

The tie-management schema is additive. Apply the generated migrations before deploying code that reads the new tables:

```powershell
npm run db:migrate
npm run typecheck
npm run lint
npm run test:unit
```

Do not deploy the runoff voting route before the migrations have completed. Do not migrate Production until the Production `DATABASE_URL` has been verified and the deployment is approved.

## Rollback

Before any runoff ballot has been cast, deploy the prior application version and leave the additive schema in place. Do not drop the new columns or tables as part of a routine code rollback.

After runoff ballots have been cast, the prior application version would count runoff ballot rows in the original election because it does not filter on `runoff_round_id`. Prefer a forward fix. If rollback is necessary, preserve a database backup and explicitly remove only runoff ballots and their resolution/participation records before deploying the old code; this discards runoff outcomes but does not alter original-election ballots. Do not run destructive rollback SQL without a separately approved recovery plan.
