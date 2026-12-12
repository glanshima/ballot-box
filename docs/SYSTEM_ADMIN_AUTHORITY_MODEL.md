# System Admin Authority Model

**Repository:** `glanshima/ballot-box`  
**Branch:** `development`  
**Status:** Approved product decision

## Purpose

A System Admin is the operational administrator of the organisation or organisations explicitly assigned to that account. The role has broad organisation-level authority, but it is not a second platform Super Admin role.

The application must enforce this through role-based permissions and server-side organisation scope checks. Hiding a menu item is not an authorization control.

## Authority boundaries

| Capability | Super Admin | System Admin | Election Manager | Assistant Election Manager |
|---|---|---|---|---|
| Create and manage organisations | Yes | No | No | No |
| Assign/revoke System Admin organisation access | Yes | No | No | No |
| Manage assigned organisation details and branding | Yes | Yes | No | No |
| Create/manage EM and AEM accounts within an assigned organisation | Yes | Yes | No | No |
| Grant/revoke EM/AEM organisation access | Yes | Yes, within own organisation | No | No |
| Create and administer elections in an assigned organisation | Yes | Yes | Within assigned election, subject to permissions | Within assigned election, subject to permissions |
| Assign EM/AEM to individual elections | Yes | Yes, within own organisation | No | No |
| View organisation-scoped operational reports | Yes | Yes | Election scope only | Election scope only |
| Set platform-wide prices, commercial rules and payment settings | Yes | No | No | No |
| Verify payments or grant commercial entitlements | Only if separately authorised by platform finance policy | No | No | No |
| Change global security or platform policies | Yes | No | No | No |
| Access another organisation without assignment | Yes | No | No | No |
| Override ballot secrecy, audit records or protected publication controls | No | No | No | No |

## System Admin permissions

System Admins may perform normal operational administration within each active organisation assignment:

- View and update organisation identity and branding, including department branding.
- Create and manage Election Manager and Assistant Election Manager accounts.
- Grant, revoke and restore organisation access for EM/AEM accounts.
- Create and administer elections belonging to the assigned organisation.
- Manage election setup, positions, candidates, nominations, voter registers, eligibility, notifications, access-code distribution, election personnel, suggestions and attachments.
- Monitor elections and view election results.
- View organisation-level operational reports and activity where the corresponding feature exists.

System Admins must not be able to:

- Create organisations or change an organisation's tenant identity.
- Create, promote, deactivate, or reassign other System Admins.
- Assign themselves or others to an organisation they do not control.
- Access unassigned or other organisations' records.
- Change platform-wide settings, security policies, pricing, payment methods or commercial entitlements.
- Verify payments or grant/refund entitlements.
- Publish results where publication is protected by platform-level controls.
- Modify ballots, compromise ballot secrecy, or bypass audit logging.

## Election Manager and Assistant Election Manager

The organisation's System Admin may provision EM/AEM accounts and grant organisation access. This does not automatically grant access to every election.

- An Election Manager must also have an active assignment to the specific election.
- An Assistant Election Manager must also have an active assignment to the specific election and receives only default or explicitly delegated election permissions.
- Election-scoped permissions are checked on the server for pages and actions.
- Organisation access is necessary but not sufficient for EM/AEM election access.

## Enforcement requirements

1. Every organisation-level action must call the server-side organisation authorization guard with the relevant organisation ID and permission.
2. Every election-level action must validate the election's organisation and the caller's active assignment.
3. Organisation assignments must be active, effective, unexpired, and attached to an active organisation.
4. Revoking organisation access must immediately prevent further organisation and election access through the existing server-side checks.
5. A System Admin must never be able to manage a System Admin account or change its own organisation assignment.
6. EM/AEM organisation access controls must not create or remove their individual election assignments. Those remain separate records and checks.
7. Protected operations such as result publication, payment verification, refunds, platform configuration, and Super Admin account management remain outside System Admin authority.
8. Every assignment, revocation, restoration, and sensitive organisation change must be audit logged with actor and target context.

## Implementation notes

The existing `admin_organisation_assignments` table remains the source of organisation scope. The existing `election_admins` table remains the source of EM/AEM election assignment. The existing `hasOrganisationPermission`, `hasElectionPermission`, `requireOrganisationAction`, and `requireElectionAction` authorization functions remain authoritative.

Do not replace the existing role model or introduce a tenant-wide bypass. Expand the organisation-scoped controls only where needed, while retaining Super Admin-only platform controls.
