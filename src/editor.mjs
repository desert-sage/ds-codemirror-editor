// SPDX-FileCopyrightText: 2026 Dan Finster and the Desert Sage Contributors
// SPDX-License-Identifier: BSD-4-Clause OR AGPL-3.0-or-later
// A DS editor: CodeMirror with the DS mode and colours, and the compiler's
// diagnostics as lint marks. The host gives the element, the text and a
// compiler (ds-editor-core's startCompiler); the marks wait until the compiler
// has loaded.
import { basicSetup, EditorView } from 'codemirror';
import { indentWithTab } from '@codemirror/commands';
import { syntaxHighlighting } from '@codemirror/language';
import { linter, lintGutter } from '@codemirror/lint';
import { keymap } from '@codemirror/view';
import { dsLanguage } from './ds-mode.mjs';
import { dsHighlight, dsTheme } from './highlight.mjs';
import { toCodeMirror } from './diagnostics.mjs';
import { dsLsp } from './lsp.mjs';

/**
 * The lint source for a compiler: each pause in typing asks the compiler for
 * the document's diagnostics. A linter that throws is disabled by CodeMirror
 * for the rest of the session, so a failed call reports nothing.
 *
 * @param {{diagnose: (source: string) => Promise<any>}} compiler the compiler
 * @param {string} file the document's name in the compiler's diagnostics
 * @param {(text: string) => void} [onClean] called with text the compiler finds no error in
 */
export function dsLinter(compiler, file, onClean) {
    return async view => {
        const source = view.state.doc.toString();
        let found;
        try {
            found = toCodeMirror(view.state.doc, await compiler.diagnose(source), file);
        } catch {
            return [];
        }
        if (onClean && !found.some(d => d.severity === 'error')) {
            onClean(source);
        }
        return found;
    };
}

/**
 * The extensions of a DS editor, for a host that builds its own EditorView.
 *
 * @param {object} [options] what the editor checks and asks with
 * @param {{diagnose: (source: string) => Promise<any>}} [options.compiler] the compiler; without it, no lint
 * @param {import('./lsp.mjs').LspSend} [options.lsp] carries messages to the host's ds lsp; without it, no completion, hover, signature help, definition, outline, semantic highlighting, references or rename
 * @param {string} [options.file] the document's name in the compiler's diagnostics
 * @param {number} [options.delay] milliseconds of quiet before a check, 500 unless given
 * @returns {import('@codemirror/state').Extension[]} the extensions
 */
export function dsExtensions({ compiler, lsp, file = 'rules.ds', delay = 500 } = {}) {
    const ext = [basicSetup, keymap.of([indentWithTab]), dsLanguage, syntaxHighlighting(dsHighlight), dsTheme];
    const server = lsp ? dsLsp(lsp) : null;
    if (server) {
        ext.push(server.extensions);
    }
    if (compiler) {
        // Completion and hover answer from the last text that compiled: the
        // server is given the text whenever the compiler finds no error in it.
        const onClean = server ? text => server.doc.sync(text) : undefined;
        ext.push(lintGutter(), linter(dsLinter(compiler, file, onClean), { delay }));
    }
    return ext;
}

/**
 * A DS editor in an element.
 *
 * @param {object} options the editor
 * @param {Element} options.parent where it goes
 * @param {string} [options.doc] its text
 * @param {{diagnose: (source: string) => Promise<any>}} [options.compiler] the compiler; without it, no lint
 * @param {import('./lsp.mjs').LspSend} [options.lsp] carries messages to the host's ds lsp
 * @param {string} [options.file] the document's name in the compiler's diagnostics
 * @param {(text: string) => void} [options.onChange] called with the text after each change
 * @param {import('@codemirror/state').Extension[]} [options.extensions] the host's own, after the kit's
 * @returns {EditorView} the editor
 */
export function createEditor({ parent, doc = '', compiler, lsp, file = 'rules.ds', onChange, extensions = [] }) {
    const ext = [...dsExtensions({ compiler, lsp, file }), ...extensions];
    if (onChange) {
        ext.push(
            EditorView.updateListener.of(u => {
                if (u.docChanged) {
                    onChange(u.state.doc.toString());
                }
            }),
        );
    }
    return new EditorView({ doc, extensions: ext, parent });
}
