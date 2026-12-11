# Phase 4 — Cross-Module Integration v133

Baseline: main `91985509e04afb6325fe64bfb85dc40a7a49bbe2`, merged PR #65.
Reference: published v133 `workbookProjectIds`, `portfolioProjects`, `syncDraftMeetingProjects`, native project creation, and the agreed Phase 4 module list. The subsequent [Phase 5 acceptance](PHASE5-PARITY-ACCEPTANCE-V133.md) records the original Sites/self-hosted comparison with matching synthetic business data and effective permissions, including explicit production differences.

## One operational scope

An explicitly integrated Master Project publication now establishes the ordered active UUID list used across operational modules. The scope is independent of dashboard search, chart filters, the selected historical report, and access to financial values. Every response intersects membership with the existing project ACL and excludes archived projects. A constrained scope containing zero accessible UUIDs stays empty.

The operation continues to be opt-in through **Integrasikan proyek operasional dan daftar aktif seluruh modul**. A snapshot-only or JSON historical upload does not replace the operational list or synchronize drafts. Its financial report can therefore have a newer revision than the last integrated operational publication. The import dialog explains this distinction and the effect on draft meeting queues before confirmation.

Before the first integration, existing all-authorized-project behavior remains. Native creation and nonreplacement operational imports append new UUIDs to the integrated scope. Membership is stored separately; original workbook rows and files never receive synthetic records. The management view retains access to all authorized operational projects.

| Module | Active scope behavior | Existing records |
| --- | --- | --- |
| Rapat Korporat | New meeting request must match the complete current authorized UUID set; draft queues synchronize transactionally. | Final meetings and memos remain fixed. Removed draft reviews are retained and restored by UUID. |
| Penunjukan PM | New project choices and first saved project binding use the common scope. | Saved letters, revisions and original project identity retain existing authorization. |
| WBS / Operasional | New project choices and first plan initialization use the common scope. | An explicit **Buka rencana tersimpan** control opens authorized plans outside the current list; an open or dirty plan is not silently switched. |
| BAST | New project choices and first save use active scope. | Existing drafts/revisions retain their saved project and content. |
| MOM | New project choices and first binding use active scope. | Saved content and revision history stay available under the original ACL. |
| Risk | New project choices and first save use active scope. | Existing registers and revisions retain their identity and access. |
| Lesson Learned | The server supplies an active project catalog and validates first save. | Saved records and revisions remain independent of current membership. |
| Asisten | Client search/report/export and server default context use active UUIDs. Explicit requests first check ACL, then active membership. | No additional external provider request or consent change is introduced. |

Global project search uses the same active list. Dashboard table sorting and filters remain local to their report; they do not redefine another module's work queue. Switching accounts clears cached project/scope selections and prior drawers before loading the next session.

## Draft meeting reconciliation

The publication transaction commits project links, source records, operational scope, draft queue changes and audit records together. Removed draft entries are marked inactive; their review, action identifiers, previous notes and previous health remain stored. Returning UUIDs reactivate the prior entry. New entries use the existing previous-final carry-forward rules, including the central action tracker's done/cancelled states.

Admin-created drafts follow the complete active list. Other drafts intersect that list with the creator's existing project permissions. Authorization still checks every retained meeting UUID, including inactive entries, so removing a project cannot expose confidential meeting history to a previously unauthorized reader. Public queue counts, review writes, finalization and memo generation use only active entries. Synchronization never writes to the action tracker and never alters final meetings.

Changed drafts increment their version once; stale writes reject with 409. Establishing the first ordered constrained queue also advances its version. A repeated unchanged publication does not change the meeting version. Empty drafts remain visible to authorized readers but cannot finalize. Meeting creation supports up to 5,000 distinct UUIDs without the former 100-project truncation boundary.

## Persistence and concurrency

Additive migration **018-project-workflow-scope.sql** creates explicit publication membership and reversible draft queue state. It recognizes the latest previously recorded `portfolio.projects.reconciled` publication, even when a newer snapshot-only financial upload exists. The migration transaction initializes those draft queues once and then clears its pending marker. A missing historical uploader uses a system audit actor rather than inventing a user identity. Re-running migrations is idempotent; initialization failure rolls back the migration and draft changes together.

Scope changes use the existing publication lock before project/document/meeting locks. Integrated preview tokens include the workflow version, so manual additions and relevant project changes invalidate an older replacement preview. New record creation revalidates membership inside its write transaction. Existing project edit, membership, archive/restore, native import and SIMPRO paths keep draft queues synchronized while retaining their existing authorization checks.

This does not replace `projectAccess` or the broad historical authorization predicate. Existing operational metadata, ACL ownership, payments, explicit weekly-note overrides and original files remain unchanged by workbook scope replacement. Automatic reimport overwriting of existing metadata remains a documented difference from the Sites preview behavior, to be evaluated explicitly during Phase 5 acceptance.

## Regression evidence

The PostgreSQL suite exercises actual screened workbook publication, scope replacement, snapshot-only/JSON independence, nonfinance and empty ACL scopes, new-save rejection, existing document access, manual append, immutable source bytes, reversible draft reviews, final/memo hashes, stale requests, forced transaction rollback and concurrent publication/create/finalization. A separate populated-schema upgrade regression checks backfill, null uploader handling and idempotence.

The real browser scenario visits all requested selectors, creates a meeting with the current UUID list, reopens saved documents/WBS outside that list, downloads the Assistant's scoped Excel, and checks restricted-user empty results and dashboard/history independence. Existing unit, build, PostgreSQL, browser, CodeQL, capacity and security gates remain required. Production rollout and business-data acceptance are separate from these synthetic tests.
