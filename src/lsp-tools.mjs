// SPDX-FileCopyrightText: 2026 Dan Finster and the Desert Sage Contributors
// SPDX-License-Identifier: BSD-4-Clause OR AGPL-3.0-or-later
// ds lsp's outline, semantic tokens, references and rename in CodeMirror, as
// ds-monaco-editor gives them in Monaco's own widgets, on the same keys:
//
//   Mod-Shift-o   the outline: a panel listing the document's symbols,
//                 filtered as typed; Enter or a click goes to one
//   Shift-F12     the references of the name at the cursor: each marked in
//                 the text, and listed in a panel; a click goes to one
//   F2            rename: a panel asking the new name; Enter renames every
//                 site in one change, or says why the server refused; a name
//                 the server does not rename gets the reason, and no box
//   Escape        closes the panel, and clears the references' marks
//
// Semantic tokens mark the text with cm-ds-sem-<type> (and cm-ds-sem-<modifier>)
// classes over the grammar's colours, read again a pause after each change.
// The answers are kept to the document (ds-editor-core's lsp-results).
import { StateEffect, StateField } from '@codemirror/state';
import { Decoration, EditorView, keymap, showPanel, ViewPlugin } from '@codemirror/view';
import { documentSymbols, localRanges, localRename, semanticTokens } from '@ds-lang/editor-core';
import { fromLsp, toLsp } from './lsp.mjs';

const role = (name, fallback) => `var(--ds-code-${name}, ${fallback})`;

/** The colours of the semantic token types the grammar cannot tell, and the panel's face. */
export const dsToolsTheme = EditorView.theme({
    '.cm-ds-sem-struct, .cm-ds-sem-type, .cm-ds-sem-interface': { color: role('type', '#953800') },
    '.cm-ds-sem-function': { color: role('function', '#0550ae') },
    '.cm-ds-sem-property': { color: role('property', '#116329') },
    '.cm-ds-sem-namespace': { color: role('namespace', '#6639ba') },
    '.cm-ds-sem-declaration': { fontWeight: '600' },
    '.cm-ds-reference': { backgroundColor: role('reference', 'rgba(255, 200, 0, 0.35)') },
    '.cm-ds-panel': { padding: '4px 8px', fontFamily: 'var(--ds-code-font, monospace)' },
    '.cm-ds-panel input': { font: 'inherit', width: '20em' },
    '.cm-ds-panel ul': { listStyle: 'none', margin: '4px 0 0', padding: 0, maxHeight: '12em', overflow: 'auto' },
    '.cm-ds-panel li': { cursor: 'pointer', padding: '0 4px' },
    '.cm-ds-panel li.sel': { backgroundColor: role('pick', '#ddf4ff') },
    '.cm-ds-panel .cm-ds-panel-note': { opacity: 0.75 },
    '.cm-ds-panel .cm-ds-panel-note.bad': { color: role('bad', '#cf222e'), opacity: 1 },
});

// ---- semantic tokens ----

const setTokens = StateEffect.define();
const tokensField = StateField.define({
    create: () => Decoration.none,
    update(set, tr) {
        for (const e of tr.effects) {
            if (e.is(setTokens)) {
                return e.value;
            }
        }
        return tr.docChanged ? set.map(tr.changes) : set;
    },
    provide: f => EditorView.decorations.from(f),
});

/** The tokens of `text` as marks, for a document that still holds it. */
function tokenMarks(state, tokens) {
    const marks = [];
    for (const t of tokens) {
        const from = fromLsp(state, { line: t.line, character: t.character });
        const to = Math.min(state.doc.length, from + t.length);
        if (to > from) {
            const cls = [`cm-ds-sem-${t.type}`, ...t.modifiers.map(m => `cm-ds-sem-${m}`)].join(' ');
            marks.push(Decoration.mark({ class: cls }).range(from, to));
        }
    }
    return Decoration.set(marks, true);
}

/**
 * Semantic highlighting: the server's tokens for the text, asked for when the
 * editor opens and a pause after each change.
 *
 * @param {any} doc the document on the server
 * @param {number} [delay] the pause, in milliseconds
 */
export function lspSemanticTokens(doc, delay = 400) {
    const plugin = ViewPlugin.fromClass(
        class {
            constructor(view) {
                this.view = view;
                this.timer = null;
                this.ask();
            }
            update(u) {
                if (u.docChanged) {
                    clearTimeout(this.timer);
                    this.timer = setTimeout(() => this.ask(), delay);
                }
            }
            ask() {
                const view = this.view;
                const text = view.state.doc.toString();
                doc.ask(text, 'textDocument/semanticTokens/full', {}).then(r => {
                    // An answer for text no longer shown is dropped: the next one comes.
                    if (r && view.state.doc.toString() === text) {
                        view.dispatch({ effects: setTokens.of(tokenMarks(view.state, semanticTokens(r))) });
                    }
                });
            }
            destroy() {
                clearTimeout(this.timer);
            }
        },
    );
    return [tokensField, plugin];
}

// ---- the panel: outline, references, rename ----

const setPanel = StateEffect.define();
const setReferences = StateEffect.define();

const referencesField = StateField.define({
    create: () => Decoration.none,
    update(set, tr) {
        for (const e of tr.effects) {
            if (e.is(setReferences)) {
                return e.value;
            }
        }
        return tr.docChanged ? set.map(tr.changes) : set;
    },
    provide: f => EditorView.decorations.from(f),
});

/** The panel shown: null, or a function making it for a view. */
const panelField = StateField.define({
    create: () => null,
    update(p, tr) {
        for (const e of tr.effects) {
            if (e.is(setPanel)) {
                return e.value;
            }
        }
        return p;
    },
    provide: f => showPanel.from(f),
});

const goTo = (view, from, to = from) => {
    view.dispatch({ selection: { anchor: from, head: to }, effects: EditorView.scrollIntoView(from, { y: 'center' }), userEvent: 'select' });
    view.focus();
};

/** Closes the panel and clears the references' marks; false where there was neither. */
export function closePanel(view) {
    const open = view.state.field(panelField, false) || view.state.field(referencesField, false).size;
    if (!open) {
        return false;
    }
    view.dispatch({ effects: [setPanel.of(null), setReferences.of(Decoration.none)] });
    view.focus();
    return true;
}

/** A panel's elements in a view: the box, a note and a list; Escape in it closes it. */
function panelDom(kind, view) {
    const dom = document.createElement('div');
    dom.className = `cm-ds-panel cm-ds-${kind}`;
    const note = document.createElement('div');
    note.className = 'cm-ds-panel-note';
    const list = document.createElement('ul');
    list.setAttribute('role', 'listbox');
    dom.addEventListener('keydown', e => {
        if (e.key === 'Escape') {
            e.preventDefault();
            closePanel(view);
        }
    });
    return { dom, note, list };
}

const say = (note, text, bad = false) => {
    note.textContent = text;
    note.className = bad ? 'cm-ds-panel-note bad' : 'cm-ds-panel-note';
};

/**
 * The outline: the document's symbols in a panel, filtered by what is typed;
 * Enter or a click goes to one.
 *
 * @returns {Promise<boolean>} whether the panel opened
 */
export async function showOutline(view, doc) {
    const r = await doc.ask(view.state.doc.toString(), 'textDocument/documentSymbol', {});
    const flat = [];
    const walk = (s, depth) => {
        flat.push({ ...s, depth });
        s.children.forEach(c => walk(c, depth + 1));
    };
    documentSymbols(r, doc.uri).forEach(s => walk(s, 0));
    view.dispatch({
        effects: setPanel.of(v => {
            const { dom, note, list } = panelDom('outline', v);
            const input = document.createElement('input');
            input.setAttribute('aria-label', 'Go to symbol');
            input.placeholder = 'Go to symbol';
            dom.append(input, note, list);
            let shown = [];
            let sel = 0;
            const render = () => {
                const q = input.value.toLowerCase();
                shown = flat.filter(s => s.name.toLowerCase().includes(q));
                sel = Math.min(sel, Math.max(0, shown.length - 1));
                list.textContent = '';
                shown.forEach((s, i) => {
                    const li = document.createElement('li');
                    li.setAttribute('role', 'option');
                    li.className = i === sel ? 'sel' : '';
                    li.style.paddingLeft = `${4 + s.depth * 12}px`;
                    li.textContent = s.detail ? `${s.name}  ${s.detail}` : s.name;
                    li.addEventListener('mousedown', e => {
                        e.preventDefault();
                        pickSymbol(s);
                    });
                    list.append(li);
                });
                say(note, flat.length ? `${shown.length} of ${flat.length} symbols` : 'no symbols: the server gave none');
            };
            const pickSymbol = s => {
                const from = fromLsp(v.state, s.selectionRange.start);
                const to = fromLsp(v.state, s.selectionRange.end);
                v.dispatch({ effects: setPanel.of(null) });
                goTo(v, from, to);
            };
            input.addEventListener('input', render);
            input.addEventListener('keydown', e => {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                    e.preventDefault();
                    sel = Math.max(0, Math.min(shown.length - 1, sel + (e.key === 'ArrowDown' ? 1 : -1)));
                    render();
                } else if (e.key === 'Enter') {
                    e.preventDefault();
                    if (shown[sel]) {
                        pickSymbol(shown[sel]);
                    }
                }
            });
            render();
            return { top: true, dom, mount: () => input.focus() };
        }),
    });
    return true;
}

/**
 * The references of the name at a position: each marked in the text, and
 * listed in a panel with its line; a click goes to one.
 *
 * @returns {Promise<number>} how many were found
 */
export async function showReferences(view, doc, pos = view.state.selection.main.head) {
    const r = await doc.ask(view.state.doc.toString(), 'textDocument/references', {
        position: toLsp(view.state, pos),
        context: { includeDeclaration: true },
    });
    const sites = localRanges(r, doc.uri).map(range => ({
        from: fromLsp(view.state, range.start),
        to: fromLsp(view.state, range.end),
    }));
    sites.sort((a, b) => a.from - b.from);
    const marks = Decoration.set(
        sites.filter(s => s.to > s.from).map(s => Decoration.mark({ class: 'cm-ds-reference' }).range(s.from, s.to)),
    );
    view.dispatch({
        effects: [
            setReferences.of(marks),
            setPanel.of(v => {
                const { dom, note, list } = panelDom('references', v);
                dom.tabIndex = -1;
                dom.append(note, list);
                say(note, sites.length ? `${sites.length} reference(s) in this document. Escape closes.` : 'no references here');
                for (const s of sites) {
                    const line = v.state.doc.lineAt(s.from);
                    const li = document.createElement('li');
                    li.setAttribute('role', 'option');
                    li.textContent = `${line.number}: ${line.text.trim()}`;
                    li.addEventListener('mousedown', e => {
                        e.preventDefault();
                        goTo(v, s.from, s.to);
                    });
                    list.append(li);
                }
                return { top: false, dom };
            }),
        ],
    });
    return sites.length;
}

/** A rename's edits in this document, or why there are none. */
async function renameAt(doc, text, at, newName) {
    const r = await doc.request(text, 'textDocument/rename', { position: at, newName });
    if (!r || r.error) {
        return { error: r ? r.error : 'the language server did not answer' };
    }
    return localRename(r.result, doc.uri);
}

/**
 * Rename: a panel asking the new name for the name at a position; Enter
 * renames every site in one change, or says why it was refused. ds lsp has no
 * prepareRename, so the name renamed to itself is asked first, as
 * ds-monaco-editor does: a name the server refuses gets the panel saying why,
 * and no box.
 *
 * @returns {Promise<boolean>} whether the box opened
 */
export async function startRename(view, doc, pos = view.state.selection.main.head) {
    const word = view.state.wordAt(pos);
    const old = word ? view.state.sliceDoc(word.from, word.to) : '';
    const at = toLsp(view.state, pos);
    const trial = old ? await renameAt(doc, view.state.doc.toString(), at, old) : { error: 'no name here' };
    if (trial.error) {
        view.dispatch({
            effects: setPanel.of(v => {
                const { dom, note } = panelDom('rename', v);
                dom.tabIndex = -1;
                dom.append(note);
                say(note, `${old ? `${old} is not renamed` : 'Not renamed'}: ${trial.error}. Escape closes.`, true);
                return { top: true, dom };
            }),
        });
        return false;
    }
    view.dispatch({
        effects: setPanel.of(v => {
            const { dom, note } = panelDom('rename', v);
            const input = document.createElement('input');
            input.setAttribute('aria-label', 'New name');
            input.value = old;
            dom.append(input, note);
            say(note, old ? `Rename ${old}: Enter renames, Escape cancels.` : 'Enter renames, Escape cancels.');
            input.addEventListener('keydown', async e => {
                if (e.key !== 'Enter') {
                    return;
                }
                e.preventDefault();
                const text = v.state.doc.toString();
                const local = await renameAt(doc, text, at, input.value);
                if (local.error) {
                    say(note, `Not renamed: ${local.error}`, true);
                    return;
                }
                if (v.state.doc.toString() !== text) {
                    say(note, 'Not renamed: the text changed meanwhile. Enter asks again.', true);
                    return;
                }
                const changes = local.edits.map(ed => ({
                    from: fromLsp(v.state, ed.range.start),
                    to: fromLsp(v.state, ed.range.end),
                    insert: ed.newText,
                }));
                v.dispatch({ changes, effects: setPanel.of(null), userEvent: 'input.rename' });
                v.focus();
            });
            return { top: true, dom, mount: () => input.select() };
        }),
    });
    return true;
}

/**
 * The outline, references and rename on their keys, the panel they share,
 * and semantic highlighting.
 *
 * @param {any} doc the document on the server
 */
export function lspTools(doc) {
    return [
        dsToolsTheme,
        panelField,
        referencesField,
        lspSemanticTokens(doc),
        keymap.of([
            {
                key: 'Mod-Shift-o',
                run: view => {
                    showOutline(view, doc);
                    return true;
                },
            },
            {
                key: 'Shift-F12',
                run: view => {
                    showReferences(view, doc);
                    return true;
                },
            },
            {
                key: 'F2',
                run: view => {
                    startRename(view, doc);
                    return true;
                },
            },
            { key: 'Escape', run: closePanel },
        ]),
    ];
}
