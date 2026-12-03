// SPDX-FileCopyrightText: 2026 Dan Finster and the Desert Sage Contributors
// SPDX-License-Identifier: BSD-4-Clause OR AGPL-3.0-or-later
// The DS token colours and the editor's face. Each colour is a --ds-code-*
// CSS variable with a default, which a host page may set.
import { HighlightStyle } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';

const role = (name, fallback) => `var(--ds-code-${name}, ${fallback})`;

export const dsHighlight = HighlightStyle.define([
    { tag: t.comment, color: role('comment', '#6a737d'), fontStyle: 'italic' },
    { tag: t.definitionKeyword, color: role('keyword', '#8250df'), fontWeight: '600' },
    { tag: t.keyword, color: role('keyword', '#8250df') },
    { tag: t.operatorKeyword, color: role('keyword', '#8250df') },
    { tag: t.macroName, color: role('function', '#0550ae'), fontWeight: '600' },
    { tag: t.typeName, color: role('type', '#953800') },
    { tag: t.bool, color: role('number', '#0a7f6f') },
    { tag: t.number, color: role('number', '#0a7f6f') },
    { tag: t.unit, color: role('unit', '#bc4c00'), fontWeight: '700' },
    { tag: t.string, color: role('string', '#0a3069') },
    { tag: t.docString, color: role('comment', '#6a737d') },
    { tag: t.variableName, color: role('text', 'inherit') },
    { tag: t.operator, color: role('text', 'inherit') },
]);

export const dsTheme = EditorView.theme({
    '&': { fontSize: 'var(--ds-code-size, 0.9rem)' },
    '.cm-scroller': { fontFamily: 'var(--ds-code-font, monospace)', fontVariantLigatures: 'none' },
});
