# Visual system

The workspace uses fluid data layouts and a focused settings column. Form controls share 40 px heights, 7 px radius, 12 px horizontal padding, and adjacent required markers. Picker and action overlays use the same viewport-aware floating surface. The calendar presents Indonesian dates and stores ISO dates. Standard selects retain native keyboard behavior with a shared visual treatment.

Project views use separate status and pillar groups, categorical pillar colors, tabular monetary figures, and distinct widths for reading and editing. Meeting review preserves existing states and separates the queue, review actions, and previous information. The assistant is a resizable companion panel on desktop and an overlay on smaller viewports. Document printing retains the original types and data. The paginated preview calls the same A4 PDF generator as download.

Navigation uses Solar Linear icons by [480 Design](https://github.com/480-Design/Solar-Icon-Set), distributed through [Iconify Solar](https://icon-sets.iconify.design/solar/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Local SVGs are displayed as color masks.

## Shared controls

`design.css` holds the typography, spacing, surface and status tokens, including placeholder, focus, motion, and download-format colors. The React controls in `form-controls.tsx` and the separate Operasional editor consume the same tokens. A placeholder is an empty-state presentation. Where an empty selection is a valid action, the dropdown exposes a separate clear action or an explicit empty value.

Page and panel actions use the shared 40 px button and 14 px label. Use the filled brand treatment for the main action in its scope and an outlined button for supporting actions. Use the 32 px compact variant for table and list actions. Destructive confirmation keeps the red treatment. Compact actions and filter chips grow to 44 px on coarse pointers.

Primary tabs use a 40 px track, 14 px labels, and an accent underline for the selected tab. Keyboard focus has its own visible outline. Use the compact secondary tab treatment within a tab panel, as in Master. Filter chips use a 32 px track and 13 px labels for clickable choices. Badges are read-only, use a 24 px minimum height, and reserve semantic colors for statuses. Use the neutral treatment for metadata such as workspace roles.

Use `SearchableSelect` for options from an existing catalog and `UserSelect` for account IDs from the workspace directory. The latter displays the account's group and searches the name, group, and email. Existing text-only roles in documents remain text, and project contact references remain in the project catalog.

Center the selected label, placeholder, and chevron vertically within the dropdown trigger. Native single selects inherit this alignment from `design.css` when the browser supports `base-select`. Searchable dropdown triggers center their contents with flex alignment. Keep block padding symmetric in compact and standard variants. When changing dropdown styles, verify the closed control with both a selected value and a placeholder.

`ConfirmDialog` captures the object and consequence for protected actions. Ordinary edits and autosave use status feedback. `ActionMenu` and `DownloadMenu` take explicit item definitions, including the icon and action. Pass only formats the current view can export.
