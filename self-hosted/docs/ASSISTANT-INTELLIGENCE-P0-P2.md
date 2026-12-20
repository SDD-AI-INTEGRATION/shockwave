# Tanya Asisten Intelligence P0-P2 (review candidate)

This branch is a **read-only, opt-in review candidate**, not authorization to deploy. It does not alter production data, create new tables, or change RBAC/migrations.

## P0: trustworthy data and reasoning
- Assistant retrieves health for all authorized workflow project IDs (previously first 80 in `buildContext`), then uses the existing 16-project cap on the *LLM context*. Portfolio totals and PM counts remain deterministic database queries.
- Adaptive reasoning uses low for simple prompts, medium for analytical prompts/attachments, high for explicitly deep root-cause comparisons. This is a routing heuristic, **not** a guarantee that all configured model IDs support every reasoning level; verify against the currently provisioned API model.
- Existing Finance reconciliation, status/aggregate queries, access guards and output filtering remain in place.

## P1: grounding and follow-up
- New `assistant-intelligence.ts` ranks already authorized structured data, issues, risks, actions, reports and verified document names, and supplies section names with candidate citations to the model. This is **lexical, in-memory evidence retrieval**, not pgvector, embeddings, persistence or a complete hybrid RAG deployment.
- The assistant adds candidate evidence references and the frontend shows source excerpts for answer-mentioned project codes; references do **not** independently prove every generated claim.
- Follow-up language such as "kenapa?", "siapa PIC-nya?", and "kendalanya?" can resolve a project code from earlier user turns. Every code is reauthorized against current workflow scope. The in-browser history remains limited to eight turns and is not persisted to the server.
- No embedding of financial verified document fields; only authorized verified document names are indexed.

## P2: proactive radar
- The explicit "Radar proyek" prompt produces deterministic risk signals for the entire accessible project scope, based on late projects, WBS deviation, upcoming deadline, open high risks, overdue action items and stale report updates.
- This is **on-demand**, not a scheduled notification or autonomous project modification. Signals describe indicators, not verified root causes.

## Verification before merge
1. `cd self-hosted/backend && npm test && npm run typecheck`
2. Run existing integration/security tests, `sites-assistant-smoke.mjs`, browser smoke and CodeQL/security scans on the PR.
3. Confirm role-specific results for Viewer, Staff PMO, Manager PMO, Admin and Finance, with data outside authorized workflow scope.
4. Compare active/completed/overdue portfolio count with SQL for a scope >80 and a different scope >16.
5. Ask follow-up to project C001-123456789 and verify inaccessible codes are never returned.
6. Verify source excerpts, model quota failure, streaming replace/partial cases, and model compatibility for low/medium/high reasoning.
7. Run against synthetic documents containing prompt injections, financial values and an unauthorized project code.
8. Validate response latency and token use on large portfolios before production approval.

## Further work before claiming complete P0-P2
- Deployable PostgreSQL FTS + pgvector hybrid retrieval, indexing and ACL-aware refresh/retention.
- Secure, tenant/user-scoped **server-persistent** conversation memory if required by PMO governance.
- Evaluation dataset with >=100 grounded prompts and automated accuracy/latency targets.
- Explicit scheduled radar delivery with per-recipient RBAC, opt-in and reassessment when actioned.

No main merge, production rollout, or environment/secrets changes are requested by this PR.
