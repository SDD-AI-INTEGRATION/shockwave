# Visual system

The workspace uses fluid data layouts and a focused settings column. Form controls share 36 px heights, 6 px radius, 12 px horizontal padding, and adjacent required markers. Picker and action overlays use the same viewport-aware floating surface. The calendar presents Indonesian dates and stores ISO dates. Standard selects retain native keyboard behavior with a shared visual treatment.

Project views use separate status and pillar groups, categorical pillar colors, tabular monetary figures, and distinct widths for reading and editing. Meeting review preserves existing states and separates the queue, review actions, and previous information. The assistant is a resizable companion panel on desktop and an overlay on smaller viewports. Document printing retains the original types and data. The paginated preview calls the same A4 PDF generator as download.

Legacy Solar assets remain in the repository. Shared navigation now uses Lucide. Solar Linear icons by [480 Design](https://github.com/480-Design/Solar-Icon-Set), distributed through [Iconify Solar](https://icon-sets.iconify.design/solar/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Legacy local SVGs are displayed as color masks.

## Shared controls

`design.css` holds the typography, spacing, surface and status tokens, including placeholder, focus, motion, and download-format colors. The React controls in `form-controls.tsx` and the separate Operasional editor consume the same tokens. A placeholder is an empty-state presentation. Where an empty selection is a valid action, the dropdown exposes a separate clear action or an explicit empty value.

Page and panel actions use the shared 36 px button and 14 px label. Use the filled brand treatment for the main action in its scope and an outlined button for supporting actions. Use the 32 px compact variant for table and list actions. Destructive confirmation keeps the red treatment. Compact actions and filter chips grow to 44 px on coarse pointers.

Primary tabs use a 36 px track, 14 px labels, and an accent underline for the selected tab. Keyboard focus has its own visible outline. Use the compact secondary tab treatment within a tab panel, as in Master. Filter chips use a 32 px track and 13 px labels for clickable choices. Badges are read-only, use a 24 px minimum height, and reserve semantic colors for statuses. Use the neutral treatment for metadata such as workspace roles.

Use `SearchableSelect` for options from an existing catalog and `UserSelect` for account IDs from the workspace directory. The latter displays the account's group and searches the name, group, and email. Existing text-only roles in documents remain text, and project contact references remain in the project catalog.

Center the selected label, placeholder, and chevron vertically within the dropdown trigger. Native single selects inherit this alignment from `design.css` when the browser supports `base-select`. Searchable dropdown triggers center their contents with flex alignment. Keep block padding symmetric in compact and standard variants. When changing dropdown styles, verify the closed control with both a selected value and a placeholder.

`ConfirmDialog` captures the object and consequence for protected actions. Ordinary edits and autosave use status feedback. `ActionMenu` and `DownloadMenu` take explicit item definitions, including the icon and action. Pass only formats the current view can export.

## Restyle foundation (Phase 1)

Use `design.css` as the source of truth for application styling. Geist Variable is the interface font and Geist Mono Variable is for code/keyboard hints; numeric views also use tabular numerals. Formal documents and print previews retain their existing font families and approved formatting. Tailwind utilities are scoped with the `sw:` prefix and do not include Preflight.

- Spacing: 4, 8, 12, 16, 24 px. Use 4 for tight inline details, 8 for controls, 12 for compact layouts, 16 for card/panel groups, 24 for page gutters. Responsive gutters may use 12 px.
- Surfaces: light canvas #fafafa, card #ffffff, muted #f4f4f5, border #e4e4e7. Dark canvas #09090b, card #111113, muted #18181b, border #27272a. Maintain contrast; use semantic colours for project/risk/financial indicators, not decorative backgrounds.
- Shell: 224 px expanded navigation, 64 px collapsed navigation, 56 px topbar. Preserve mobile navigation, menu permissions and keyboard focus.
- Typography: 24 px page title, 18 px section title, 14 px UI controls, 12 px metadata. Avoid redundant copy and decorative hero blocks.
- Standard card structure: meaningful header, body, optional footer. Do not introduce empty footers. Phase 2 will consolidate shared controls.
- Phase 3: validate full TanStack Table migration and Recharts integration; all original data, filters, exporting, permissions and drill-down semantics remain intact.

### Inventory and migration order

| Surface | Phase |
| --- | --- |
| Shell, sidebar/topbar, responsive layout, global CSS, theme and typography | 1 |
| Shared cards, controls, dialogs, popovers, menus, alerts and loading states | 2 |
| Dashboard and complex tables, chart renderers, drilldowns, filtered exports | 3 |
| Dashboard; Rapat Korporat; Operasional (Detail, WBS, Linimasa, Laporan Mingguan, invoice/arsip); Penunjukan PM; Risiko; MOM; BAST; Lesson Learned; Pengaturan (Personal, Master, Target, project, department/group/user/access); Tanya AI; Recycle Bin; Audit; Login | 4 |
| Desktop/mobile light/dark visual review, role regression, document typography, import/export, Docker build | 5 |

Use the common tokens before introducing page-specific styles. No changes to API, database, business rules, access rights, or issued document records are required for restyling.

### Shared component contract (Phase 2)

- Use `Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardContent`, and `CardFooter` from `restyle-components.tsx`. Only show the footer for a meaningful action, status, or explanation. The first adoption covers Dashboard summary and chart frames, plus Personal settings. Other screens are migrated in Phase 4.
- `Button`, `Pill`, `TextInput`, `Textarea`, `Select`, `Checkbox`, `Switch`, and `TabWorkspace` share the design tokens. Preserve native FormData, pending guards, keyboard access, disabled and read-only behavior. Never replace confirmation-protected activation/deactivation with an immediate switch.
- `DialogHeader`, `DialogContent`, and `DialogFooter` keep compact padding and footer actions aligned. Confirmation and existing focus restoration stay under native dialog behavior. Floating popovers and action menus retain their current viewport-aware placement and keyboard controls; table actions retain their accessible labels and tooltips.
- Shared alert, empty, loading and toast presentation uses semantic status colors. Do not introduce decorative copy or unnecessary wrappers.
- Browser regression: `scripts/test-restyle-components-browser.mjs`, alongside existing Dashboard, role/sidebar, Master, Operasional and document typography browser tests. This phase does not replace chart rendering or migrate every page-specific container.

### Data and chart contract (Phase 3)

- Shared `DataTable` uses TanStack Table for the visible row and cell models, column order/sizing, pagination, and generic numeric/locale sorting. Portfolio-specific filtering/sorting remains in the domain layer because it must preserve exact financial/date semantics and the complete export cohort. Do not export only the current page. Preserve column visibility, drag/reorder, resize reset, keyboard controls and permission guards.
- Recharts renders Dashboard pie/donut, monthly value bars, period bars, pillar/subpillar proportions, operational composition and quarterly target stacks. The renderer is lazy-loaded in its own chunk. Chart geometry may use Number; displayed Rupiah, signs, totals, tooltip and exports must come from the exact existing domain calculations. Negative categories retain signed legend values and drilldowns; proportional donut stays neutral when no valid composition exists. For keyboard access, retain legend controls and Risk sector keyboard overlays.
- Confirm every clickable chart uses the same cohort as its displayed metric. In particular, project count includes authorized native projects, contract totals only report rows with contract values, positive-potential counts only contract greater than actual, and signed potential amounts include all eligible report rows (including negative balances).
- QA: `scripts/test-restyle-charts-browser.mjs` for tooltip, click, positive/negative and empty plot, stack geometry, sort/page/search; `scripts/test-restyle-pillar-drill-browser.mjs` for differing cohorts, signed net and keyboard deselection; `scripts/test-dashboard-age-browser.mjs` for role boundaries, filters, resize, exports and mobile layout. Keep document diagrams, Gantt and approved print layouts untouched.

### Per-menu adoption (Phase 4)

All main React screens now use the shared primitives where applicable. Existing native tags (section, article, div, fieldset, form, dialog, input/select/button) and existing layout classes are preserved. `layout="existing"` is an explicit incremental bridge: the card header/body/footer slots standardize appearance without requiring an unsafe rewrite of page-specific grids, preview renderers, or confirmation flows. `card-flow-content` preserves existing layout geometry. Do not add a footer when the card has no meaningful closing content or actions.

- Dashboard and Operational dashboard: data cards, filters, tables and composition cards.
- Rapat Korporat: timeline, queue, review panel, dialog.
- Operasional: project identity, risks, logbook, archive/dialog; native WBS, Linimasa, and weekly report retain workflow and document-specific chart/table layouts.
- Penunjukan PM, Risiko, Notulen, BAST, Lesson Learned: editor cards, field groups, dialog, archive, and native form controls. BAST and editor grids become one column at phone widths. Approved document paper templates, layout, typography, signing, PDF and Word exports remain separate.
- Pengaturan: Personal, Master, projects/imports, Target Korporat, document identity, users/groups, Recycle Bin; audit and auth forms use common controls.
- Login: neutral brand surface and compact form shell; no change to authentication. Tanya AI: consistent header/body/composer with existing state, local/service mode and resize intact.

Smoke browser routes: `scripts/test-restyle-menus-browser.mjs` uses GET-only synthetic data to verify all 10 main routes and Master, users, Recycle Bin, assistant, login at desktop and mobile widths in light/dark. Combine with module-specific signature/edit/archive/print tests; no real workspace writes.
