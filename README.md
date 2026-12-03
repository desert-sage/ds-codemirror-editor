<!-- SPDX-FileCopyrightText: 2026 Dan Finster and the Desert Sage Contributors -->
<!-- SPDX-License-Identifier: BSD-4-Clause OR AGPL-3.0-or-later -->

# ds-codemirror-editor

`@ds-lang/codemirror-editor`: the DS editor kit: a [CodeMirror](https://codemirror.net) editor for [Desert Sage (DS)](https://ds-lang.org) rulesets, with the DS compiler running in the browser for live diagnostics, and for hosts that run Node, from DS's language server: completion, hover, signature help, go to definition (F12), the outline (Ctrl-Shift-O), semantic highlighting, references (Shift-F12) and rename (F2) within the document; and, on a debugging session on the host's `ds dap` (`dsDebugger`), breakpoints in the gutter, the stop marked, stepping both ways (F5, Shift-F5, F10, Shift-F10, F11, Shift-F11, F6), and rule, fact, cache and exception breakpoints. For the DS integrations to embed in their own pages.

Everything in it that no editor needs (the compiler worker, the link to DS's language server, recordings with their replay and inspect views) is `@ds-lang/editor-core`'s, which `@ds-lang/monaco-editor` shares; this package is that and CodeMirror's parts.

## License

Copyright (c) 2026 Dan Finster and the Desert Sage Contributors.

Licensed under `BSD-4-Clause OR AGPL-3.0-or-later`, either at the licensee's choice; [LICENSE](LICENSE) holds both texts.
