// SPDX-FileCopyrightText: 2026 Dan Finster and the Desert Sage Contributors
// SPDX-License-Identifier: BSD-4-Clause OR AGPL-3.0-or-later
// The DS editor kit's page entry: ds-editor-core, which any editor shares,
// and CodeMirror's parts.
export * from '@ds-lang/editor-core';
export { dsLanguage } from './ds-mode.mjs';
export { dsHighlight, dsTheme } from './highlight.mjs';
export { offsetOf, toCodeMirror } from './diagnostics.mjs';
export { createEditor, dsExtensions, dsLinter } from './editor.mjs';
export { dsLsp, goToDefinition, lspDocument } from './lsp.mjs';
export { dsDebugger, dsDebugTheme } from './debugger.mjs';
export { closePanel, dsToolsTheme, lspSemanticTokens, lspTools, showOutline, showReferences, startRename } from './lsp-tools.mjs';
