# Phase 2 — dashboard parity v133

Baseline main 512aceabc838b9391c2e2c6b745e1479c1ccc590 (PR #63). Reference retained Sites v133 projects.tsx and project-portfolio.tsx, including quick status/pillar chips, live project search and multi-selection, shared filtering, summary composition and corporate target semantics.

## Changes
- One finance dashboard/target summary when a report exists; retain explicit empty fallback and normal operational summary only if there is no report.
- Search name, workbook code, accessible UUID, customer, PM, pillar and subpillar. Multiple picked workbook codes override free text as in Sites. ID selector and advanced filters share the same state, rather than creating a second query. OR inside a category, AND across categories, chart selection is one additional drill. Table and Excel use exactly the result rows.
- Quick status/pillar chips; normalize Open/Close/Closed, billing, document and pillar aliases for filters, chart and table only; retain raw workbook values. Unknown and missing values remain distinguishable.
- Center the summary when non-pillar filters are selected; only show selected/present pillar composition for pillar filters/drills. Corporate target attainment and gap use the complete admin report even when the project filters are active (Sites behavior). Never extrapolate ACL-limited or incomplete data; no new corporate aggregates are sent to restricted clients.
- When the selected active report is completely linked to authorized operational UUIDs, the operational management table follows the exact filtered/drilled UUIDs. A separate explicit all-projects toggle preserves access to projects outside the workbook. Historic, incomplete and inaccessible reports cannot constrain operational management. Existing project ordering, edit, archive, weekly rollover, finance source reconciliation and permission checks remain intact. No automatic archive, update or access grant.

## Acceptance evidence
Shared regression exercises alias normalization and search. Existing browser fixture uses Open/Close and tests the live search, selection, quick chips, summary/target semantics, ACL-limited target and integrated operational scope. Historical missing-data tests remain unchanged. Existing dashboard chart and responsive regressions retained. GitHub CI required; no production data/UAT or server deployment performed.

## Remaining work
This is the dashboard interaction layer and safe scope bridge, not a database-wide active-project replacement. The management table still exists for edit/archive/weekly actions and explicit all-project access. Project table sorting, combined drawer, weekly note overlay/export, existing-project data synchronization and cross-module active scope are remaining phases. No migrations, SSO/RBAC, security gate or deploy changes. Pixel-perfect comparison with the actual Sites publish and real workbook still require UAT.
