// SPDX-FileCopyrightText: 2026 Dan Finster and the Desert Sage Contributors
// SPDX-License-Identifier: BSD-4-Clause OR AGPL-3.0-or-later
// DS's language server, `ds lsp`, in the editor: completion, hover, signature
// help and go to definition, and (lsp-tools.mjs) the outline, semantic
// highlighting, references and rename. The host runs the server
// (node/ds-lsp.mjs, or startBrowserLsp in the page) and hands the editor one
// function that carries messages to it: send(messages) answering
// {generation, results}.
//
// The editor is one document (ds-editor-core's lspDocument). Positions are
// LSP's default UTF-16 code units, as CodeMirror's offsets are.
import { snippet } from '@codemirror/autocomplete';
import { EditorState, StateEffect, StateField } from '@codemirror/state';
import { EditorView, hoverTooltip, keymap, showTooltip, ViewPlugin } from '@codemirror/view';
import { lspDocument as coreDocument } from '@ds-lang/editor-core';
import { lspTools } from './lsp-tools.mjs';

export { LSP_METHODS } from '@ds-lang/editor-core';

/** @typedef {(messages: object[]) => Promise<{generation: number, results: object[]} | null>} LspSend */

/**
 * One editor's document on the server: ds-editor-core's, its untitled: URIs
 * under ds-codemirror-editor's name.
 *
 * @param {LspSend} send carries messages to the host's ds lsp
 * @param {{uri?: string, editor?: string}} [options] as ds-editor-core's lspDocument takes them
 */
export function lspDocument(send, options = {}) {
    return coreDocument(send, { editor: 'ds-codemirror-editor', ...options });
}

/** An offset as an LSP position. */
export function toLsp(state, pos) {
    const line = state.doc.lineAt(pos);
    return { line: line.number - 1, character: pos - line.from };
}

/** An LSP position as an offset, clamped to the document. */
export function fromLsp(state, p) {
    const lineNo = Math.max(1, Math.min((p && p.line) + 1 || 1, state.doc.lines));
    const line = state.doc.line(lineNo);
    return Math.min(line.to, line.from + Math.max(0, (p && p.character) | 0));
}

// LSP's CompletionItemKind numbers, as ds lsp gives them, to CodeMirror's types.
const KINDS = {
    3: 'function',
    5: 'property',
    6: 'variable',
    7: 'class',
    9: 'namespace',
    14: 'keyword',
    21: 'constant',
    22: 'type',
    24: 'keyword',
};

const text = d => (d === undefined || d === null ? undefined : typeof d === 'string' ? d : d.value);

// LSP snippets' bare $1 as CodeMirror's ${1}; ${1:x} is the same in both.
const asSnippet = s => snippet(s.replace(/\$(\d+)/g, '${$1}'));

/**
 * The completion source.
 *
 * @param {ReturnType<typeof lspDocument>} doc the document on the server
 */
export function lspCompletion(doc) {
    return async ctx => {
        const word = ctx.matchBefore(/[A-Za-z_][A-Za-z0-9_]*/);
        const before = ctx.state.sliceDoc(Math.max(0, ctx.pos - 1), ctx.pos);
        if (!ctx.explicit && !word && before !== '.' && before !== ':') {
            return null;
        }
        const r = await doc.ask(ctx.state.doc.toString(), 'textDocument/completion', {
            position: toLsp(ctx.state, ctx.pos),
        });
        const items = (r && (Array.isArray(r) ? r : r.items)) || [];
        if (ctx.aborted || !items.length) {
            return null;
        }
        return {
            from: word ? word.from : ctx.pos,
            validFor: /^[A-Za-z0-9_]*$/,
            options: items.map(it => ({
                label: it.label,
                type: KINDS[it.kind] || 'text',
                detail: it.detail || undefined,
                info: text(it.documentation),
                apply: it.insertTextFormat === 2 && it.insertText ? asSnippet(it.insertText) : it.insertText || undefined,
            })),
        };
    };
}

const tooltipDom = (content, cls) => {
    const dom = document.createElement('div');
    dom.className = cls;
    dom.style.whiteSpace = 'pre-wrap';
    dom.style.padding = '2px 6px';
    dom.style.maxWidth = '40em';
    dom.textContent = content;
    return { dom };
};

/** Hover: the server's text for the word under the pointer. */
export function lspHover(doc) {
    return hoverTooltip(async (view, pos) => {
        const r = await doc.ask(view.state.doc.toString(), 'textDocument/hover', { position: toLsp(view.state, pos) });
        const value = r && r.contents ? (typeof r.contents === 'string' ? r.contents : r.contents.value) : null;
        if (!value) {
            return null;
        }
        const from = r.range ? fromLsp(view.state, r.range.start) : pos;
        const to = r.range ? fromLsp(view.state, r.range.end) : pos;
        return { pos: from, end: to, above: true, create: () => tooltipDom(value, 'cm-ds-hover') };
    });
}

const setSignature = StateEffect.define();
const signatureField = StateField.define({
    create: () => null,
    update(tip, tr) {
        for (const e of tr.effects) {
            if (e.is(setSignature)) {
                return e.value;
            }
        }
        if (tip && tr.selection) {
            const head = tr.state.selection.main.head;
            if (tr.state.doc.lineAt(head).number !== tr.state.doc.lineAt(Math.min(tip.pos, tr.state.doc.length)).number) {
                return null;
            }
        }
        return tip && tr.docChanged ? { ...tip, pos: tr.changes.mapPos(tip.pos) } : tip;
    },
    provide: f => showTooltip.from(f),
});

const signatureLabel = r => {
    const sig = r.signatures[r.activeSignature || 0] || r.signatures[0];
    const doc = text(sig.documentation);
    return doc ? `${sig.label}\n${doc}` : sig.label;
};

/** Signature help: after `(` or `,`, the call's signature; gone after `)` or Escape. */
export function lspSignature(doc) {
    const plugin = ViewPlugin.fromClass(
        class {
            update(u) {
                if (!u.docChanged) {
                    return;
                }
                let typed = '';
                u.transactions.forEach(tr =>
                    tr.changes.iterChanges((_a, _b, _c, _d, ins) => {
                        typed = ins.toString();
                    }),
                );
                const last = typed.slice(-1);
                if (last === ')') {
                    queueMicrotask(() => u.view.dispatch({ effects: setSignature.of(null) }));
                    return;
                }
                if (last !== '(' && last !== ',') {
                    return;
                }
                const view = u.view;
                const pos = view.state.selection.main.head;
                doc.ask(view.state.doc.toString(), 'textDocument/signatureHelp', { position: toLsp(view.state, pos) }).then(
                    r => {
                        const tip =
                            r && r.signatures && r.signatures.length
                                ? { pos, above: true, create: () => tooltipDom(signatureLabel(r), 'cm-ds-signature') }
                                : null;
                        view.dispatch({ effects: setSignature.of(tip) });
                    },
                );
            }
        },
    );
    return [
        signatureField,
        plugin,
        keymap.of([
            {
                key: 'Escape',
                run: view => {
                    if (!view.state.field(signatureField)) {
                        return false;
                    }
                    view.dispatch({ effects: setSignature.of(null) });
                    return true;
                },
            },
        ]),
    ];
}

/**
 * Goes to the definition of the name at a position, within the document.
 *
 * @returns {Promise<boolean>} whether it moved
 */
export async function goToDefinition(view, doc, pos = view.state.selection.main.head) {
    const r = await doc.ask(view.state.doc.toString(), 'textDocument/definition', { position: toLsp(view.state, pos) });
    const found = (Array.isArray(r) ? r : r ? [r] : []).filter(l => l && l.uri === doc.uri && l.range);
    if (!found.length) {
        return false;
    }
    const from = fromLsp(view.state, found[0].range.start);
    const to = fromLsp(view.state, found[0].range.end);
    view.dispatch({ selection: { anchor: from, head: to }, effects: EditorView.scrollIntoView(from), userEvent: 'select' });
    view.focus();
    return true;
}

/** Go to definition on F12, and on Ctrl- or Cmd-click. */
export function lspDefinition(doc) {
    return [
        keymap.of([
            {
                key: 'F12',
                run: view => {
                    goToDefinition(view, doc);
                    return true;
                },
            },
        ]),
        EditorView.domEventHandlers({
            mousedown(e, view) {
                if (!(e.ctrlKey || e.metaKey)) {
                    return false;
                }
                const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
                if (pos === null) {
                    return false;
                }
                goToDefinition(view, doc, pos);
                e.preventDefault();
                return true;
            },
        }),
    ];
}

/**
 * The language server's extensions for an editor, and its document.
 *
 * @param {LspSend} send carries messages to the host's ds lsp
 * @param {{uri?: string}} [options] the document's URI
 */
export function dsLsp(send, options) {
    const doc = lspDocument(send, options);
    // One source for the editor's life: autocompletion tells its sources
    // apart by identity, and a new function per call restarts every query.
    const completion = lspCompletion(doc);
    const extensions = [
        // basicSetup's autocompletion takes its sources from language data.
        EditorState.languageData.of(() => [{ autocomplete: completion }]),
        lspHover(doc),
        lspSignature(doc),
        lspDefinition(doc),
        // The outline, references, rename and semantic highlighting (lsp-tools.mjs).
        lspTools(doc),
        // The document is opened with the editor and closed with it.
        ViewPlugin.fromClass(
            class {
                constructor(view) {
                    doc.sync(view.state.doc.toString());
                }
                destroy() {
                    doc.close();
                }
            },
        ),
    ];
    return { doc, extensions };
}
