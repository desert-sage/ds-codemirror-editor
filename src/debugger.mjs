// SPDX-FileCopyrightText: 2026 Dan Finster and the Desert Sage Contributors
// SPDX-License-Identifier: BSD-4-Clause OR AGPL-3.0-or-later
// The debugger in CodeMirror, on a debugging session (ds-editor-core's
// dapSession) on the host's `ds dap`. ds-monaco-editor gives the same, on the
// same keys:
//
//   the gutter    a click on a line sets or clears its breakpoint; an Alt- or
//                 Shift-click opens it to edit, with its condition, hit count
//                 and log message. ds dap says whether each is verified; an
//                 unverified one is marked so, with ds dap's message as its title
//   the stop      the line ds dap stopped at, marked and kept in view
//   F5            continue           Shift-F5    reverse continue
//   F10           next               Shift-F10   step back
//   F11           step in            Shift-F11   step out
//   F6            pause              Ctrl-Shift-F5  restart, the breakpoints kept
//   the panel     the same controls as buttons, the stop, the step
//                 granularity, go to a target from the cursor's line, step
//                 in to one of the firings the action caused (Into…), the
//                 function, fact, cache and exception breakpoints, and ds dap's
//                 output
//   the hover     while stopped, the value of the name under the pointer at
//                 the top frame, with its parts (ds-editor-core's hoverText)
//
// The call stack, Variables, Watch, the console and the event log are
// ds-editor-core's (createDebugInspector), which a host puts beside the
// editor.
//
// Breakpoints are kept by position, following the text as it changes, and
// sent to ds dap as lines.
import { RangeSet, StateEffect, StateField } from '@codemirror/state';
import { Decoration, EditorView, GutterMarker, gutter, hoverTooltip, keymap, showPanel } from '@codemirror/view';
import { expressionAt, hoverText } from '@ds-lang/editor-core';

const role = (name, fallback) => `var(--ds-code-${name}, ${fallback})`;

/** The breakpoints' and stop's colours, and the panel's face. */
export const dsDebugTheme = EditorView.theme({
    '.cm-ds-breakpoints': { width: '1.1em', cursor: 'pointer' },
    '.cm-ds-bp': { color: role('bad', '#cf222e'), textAlign: 'center' },
    '.cm-ds-bp.unverified': { color: role('soft', '#8c959f') },
    '.cm-ds-bp.conditional': { fontWeight: '700' },
    '.cm-ds-stop': { backgroundColor: role('stop', 'rgba(255, 213, 0, 0.35)') },
    '.cm-ds-debug': { padding: '4px 8px', fontFamily: 'var(--ds-code-font, monospace)', maxHeight: '16em', overflow: 'auto' },
    '.cm-ds-debug button': { font: 'inherit', marginRight: '4px' },
    '.cm-ds-debug input, .cm-ds-debug select': { font: 'inherit' },
    '.cm-ds-debug .cm-ds-row': { margin: '2px 0' },
    '.cm-ds-debug .cm-ds-stopline': { fontWeight: '600' },
    '.cm-ds-debug .bad': { color: role('bad', '#cf222e') },
    '.cm-ds-debug ul, .cm-ds-debug ol': { margin: '2px 0', paddingLeft: '1.5em' },
    '.cm-ds-debughover': { margin: 0, padding: '2px 6px', maxWidth: '40em', maxHeight: '20em', overflow: 'auto', fontFamily: 'var(--ds-code-font, monospace)', whiteSpace: 'pre' },
});

// ---- breakpoints in the gutter ----

/**
 * @typedef {{pos: number, id?: number, condition?: string, hitCondition?: string, logMessage?: string, verified?: boolean, message?: string}} Breakpoint
 */

const setBreakpoints = StateEffect.define();
const breakpointsField = StateField.define({
    create: () => /** @type {Breakpoint[]} */ ([]),
    update(list, tr) {
        for (const e of tr.effects) {
            if (e.is(setBreakpoints)) {
                return e.value;
            }
        }
        if (!tr.docChanged) {
            return list;
        }
        // Each keeps its line's start as the text changes; two on one line become one.
        const seen = new Set();
        const out = [];
        for (const b of list) {
            const pos = tr.state.doc.lineAt(tr.changes.mapPos(b.pos)).from;
            if (!seen.has(pos)) {
                seen.add(pos);
                out.push({ ...b, pos });
            }
        }
        return out;
    },
});

class BreakpointMarker extends GutterMarker {
    constructor(b) {
        super();
        this.b = b;
    }
    eq(other) {
        return other.b === this.b;
    }
    toDOM() {
        const span = document.createElement('span');
        const b = this.b;
        span.className = `cm-ds-bp${b.verified === false ? ' unverified' : ''}${b.condition || b.hitCondition || b.logMessage ? ' conditional' : ''}`;
        span.textContent = b.logMessage ? '◆' : '●';
        span.title = b.verified === false ? b.message || 'not verified' : [b.condition && `when ${b.condition}`, b.hitCondition && `hit ${b.hitCondition}`, b.logMessage && `log ${b.logMessage}`].filter(Boolean).join('; ') || 'breakpoint';
        return span;
    }
}

/** The gutter's width, with no breakpoint's class: the spacer is drawn, hidden. */
class SpacerMarker extends GutterMarker {
    toDOM() {
        const span = document.createElement('span');
        span.textContent = '●';
        return span;
    }
}

const markersOf = state =>
    RangeSet.of(
        state.field(breakpointsField).map(b => new BreakpointMarker(b).range(b.pos)),
        true,
    );

// ---- the stop ----

const setStop = StateEffect.define();
const stopField = StateField.define({
    create: () => Decoration.none,
    update(deco, tr) {
        for (const e of tr.effects) {
            if (e.is(setStop)) {
                if (e.value === null || e.value > tr.state.doc.lines) {
                    return Decoration.none;
                }
                const line = tr.state.doc.line(e.value);
                return Decoration.set([Decoration.line({ class: 'cm-ds-stop' }).range(line.from)]);
            }
        }
        return tr.docChanged ? deco.map(tr.changes) : deco;
    },
    provide: f => EditorView.decorations.from(f),
});

// ---- the debugger ----

const STEP_KEYS = [
    ['F5', 'continue', 'Continue'],
    ['Shift-F5', 'reverseContinue', 'Reverse'],
    ['F10', 'next', 'Step'],
    ['Shift-F10', 'stepBack', 'Back'],
    ['F11', 'stepIn', 'In'],
    ['Shift-F11', 'stepOut', 'Out'],
    ['F6', 'pause', 'Pause'],
    ['Ctrl-Shift-F5', 'restart', 'Restart'],
];

const FILTERS = [
    ['unanswered_call', 'Unanswered call'],
    ['fault', 'Fault'],
    ['engine_error', 'Engine error'],
];

/**
 * The debugger on a session, for an editor showing the session's source.
 *
 * @param {ReturnType<typeof import('@ds-lang/editor-core').dapSession>} session the session, which the host has launched
 * @returns {{extensions: import('@codemirror/state').Extension[], toggle: (view: EditorView, line: number, options?: object) => Promise<void>, sync: (view: EditorView) => Promise<any[]>, step: (command: string) => Promise<any>, refresh: (view: EditorView) => Promise<void>, hoverAt: (view: EditorView, pos: number) => Promise<{from: number, to: number, text: string} | null>}} the extensions, and what the tests and a host's own controls use
 */
export function dsDebugger(session) {
    /** @type {EditorView | null} */
    let editor = null;
    let panelDom = null;

    /** Sends the line breakpoints, and keeps ds dap's answer to each. */
    async function sync(view) {
        const list = view.state.field(breakpointsField);
        const lines = list.map(b => ({
            line: view.state.doc.lineAt(b.pos).number,
            ...(b.condition ? { condition: b.condition } : {}),
            ...(b.hitCondition ? { hitCondition: b.hitCondition } : {}),
            ...(b.logMessage ? { logMessage: b.logMessage } : {}),
        }));
        const answered = await session.setLineBreakpoints(lines);
        // ds dap answers in the order sent.
        const next = view.state.field(breakpointsField).map((b, i) => {
            const a = answered[i];
            return a ? { ...b, id: a.id, verified: !!a.verified, message: a.message } : b;
        });
        view.dispatch({ effects: setBreakpoints.of(next) });
        return answered;
    }

    /** Sets or clears the breakpoint on a line (1-based), or sets it with these options. */
    async function toggle(view, line, options = null) {
        const pos = view.state.doc.line(line).from;
        const list = view.state.field(breakpointsField);
        const there = list.find(b => b.pos === pos);
        let next;
        if (options) {
            next = [...list.filter(b => b.pos !== pos), { pos, ...options }];
        } else {
            next = there ? list.filter(b => b.pos !== pos) : [...list, { pos }];
        }
        next.sort((a, b) => a.pos - b.pos);
        view.dispatch({ effects: setBreakpoints.of(next) });
        await sync(view);
    }

    const step = command => session.request(command);

    /**
     * What the debug hover shows at a position: the expression there and its
     * value where the session has stopped, or null.
     *
     * @param {EditorView} view
     * @param {number} pos
     * @returns {Promise<{from: number, to: number, text: string} | null>}
     */
    async function hoverAt(view, pos) {
        const st = session.state;
        if (!st.stopped || st.ended) {
            return null;
        }
        const line = view.state.doc.lineAt(pos);
        const at = expressionAt(line.text, pos - line.from);
        if (!at) {
            return null;
        }
        const text = await hoverText(session, at.expression);
        return text === null ? null : { from: line.from + at.from, to: line.from + at.to, text };
    }

    const debugHover = hoverTooltip(async (view, pos) => {
        const v = await hoverAt(view, pos);
        if (!v) {
            return null;
        }
        return {
            pos: v.from,
            end: v.to,
            above: true,
            create: () => {
                const dom = document.createElement('pre');
                dom.className = 'cm-ds-debughover';
                dom.textContent = v.text;
                return { dom };
            },
        };
    });

    /** Marks the stop's line, and brings the panel up to the session. */
    async function refresh(view) {
        const s = session.state.stopped;
        let line = null;
        let where = '';
        if (s && s.threadId !== undefined) {
            const stack = await session.request('stackTrace', { threadId: s.threadId, levels: 1 });
            const frame = stack.success && stack.body.stackFrames.length ? stack.body.stackFrames[0] : null;
            if (frame && frame.line) {
                line = frame.line;
                where = ` at line ${frame.line} (${frame.name})`;
            }
        }
        view.dispatch({ effects: setStop.of(line), ...(line ? { selection: { anchor: view.state.doc.line(Math.min(line, view.state.doc.lines)).from }, scrollIntoView: true } : {}) });
        if (panelDom) {
            const stopLine = panelDom.querySelector('.cm-ds-stopline');
            stopLine.textContent = session.state.ended
                ? session.state.ended
                : s
                  ? `Stopped: ${s.reason}${s.description ? `, ${s.description}` : ''}${where}.`
                  : 'Not stopped yet.';
            const out = panelDom.querySelector('.cm-ds-output');
            out.textContent = '';
            for (const o of session.state.output.slice(-20)) {
                const li = document.createElement('li');
                li.className = o.category;
                li.textContent = o.output.replace(/\n$/, '');
                out.append(li);
            }
        }
    }

    // ---- the panel ----

    const el = (name, attrs = {}, parent = null, text = null) => {
        const e = document.createElement(name);
        for (const [k, v] of Object.entries(attrs)) {
            e.setAttribute(k, String(v));
        }
        if (text !== null) {
            e.textContent = text;
        }
        if (parent) {
            parent.append(e);
        }
        return e;
    };

    function makePanel(view) {
        const dom = el('div', { class: 'cm-ds-debug', 'aria-label': 'debugger' });
        panelDom = dom;
        el('div', { class: 'cm-ds-stopline' }, dom, 'Not stopped yet.');
        const note = el('div', { class: 'cm-ds-debugnote' }, dom);
        const say = (text, bad = false) => {
            note.textContent = text;
            note.className = bad ? 'cm-ds-debugnote bad' : 'cm-ds-debugnote';
        };
        const answered = (r, what) => {
            if (!r.success) {
                say(`${what}: ${r.message || 'refused'}`, true);
            }
            return r;
        };

        const controls = el('div', { class: 'cm-ds-row cm-ds-controls' }, dom);
        for (const [key, command, label] of STEP_KEYS) {
            el('button', { type: 'button', 'data-command': command, title: key }, controls, label).addEventListener('click', async () => {
                answered(await step(command), label);
            });
        }
        const granularity = el('select', { 'aria-label': 'step granularity' }, controls);
        for (const g of ['action', 'rule', 'pump', 'input']) {
            el('option', { value: g }, granularity, g);
        }
        granularity.addEventListener('change', async () => {
            const r = answered(await session.request('ds/stepGranularity', { granularity: granularity.value }), 'Granularity');
            if (r.success && r.body) {
                granularity.value = r.body.granularity;
            }
        });
        const gotoButton = el('button', { type: 'button', class: 'cm-ds-goto' }, controls, 'Go to…');
        const intoButton = el('button', { type: 'button', class: 'cm-ds-into', title: 'step in to a firing the action caused' }, controls, 'Into…');
        const targets = el('ul', { class: 'cm-ds-targets' }, dom);
        intoButton.addEventListener('click', async () => {
            targets.textContent = '';
            const list = await session.stepInTargets();
            if (!list.length) {
                say('The action here caused no firing.');
                return;
            }
            for (const t of list) {
                el('li', { 'data-step-target': t.id }, targets, t.label).addEventListener('click', async () => {
                    targets.textContent = '';
                    answered(await session.stepInto(t.id), 'Into');
                });
            }
        });
        gotoButton.addEventListener('click', async () => {
            targets.textContent = '';
            const line = view.state.doc.lineAt(view.state.selection.main.head).number;
            const r = answered(await session.request('gotoTargets', { source: { path: 'rules.ds' }, line }), 'Go to');
            if (!r.success) {
                return;
            }
            if (!r.body.targets.length) {
                say(`No recorded instant of line ${line}.`);
            }
            for (const t of r.body.targets) {
                el('li', { 'data-target': t.id }, targets, t.label).addEventListener('click', async () => {
                    targets.textContent = '';
                    answered(await session.request('goto', { threadId: (session.state.stopped && session.state.stopped.threadId) || 1, targetId: t.id }), 'Go to');
                });
            }
        });

        // Function, fact, cache and exception breakpoints.
        const fn = el('form', { class: 'cm-ds-row cm-ds-functions' }, dom);
        el('span', {}, fn, 'Rules ');
        const fnNames = el('input', { name: 'functions', placeholder: 'rule, rule', size: 24 }, fn);
        el('button', { type: 'submit' }, fn, 'Break on');
        fn.addEventListener('submit', async e => {
            e.preventDefault();
            const names = fnNames.value.split(',').map(s => s.trim()).filter(Boolean);
            const r = answered(await session.request('setFunctionBreakpoints', { breakpoints: names.map(name => ({ name })) }), 'Rule breakpoints');
            if (r.success) {
                const bad = r.body.breakpoints.filter(b => !b.verified);
                say(bad.length ? bad.map(b => b.message).join('; ') : `Breaking on ${names.length} rule(s).`, !!bad.length);
            }
        });

        const fact = el('form', { class: 'cm-ds-row cm-ds-facts' }, dom);
        el('span', {}, fact, 'Facts ');
        const factSchema = el('input', { name: 'schema', placeholder: 'schema', size: 10 }, fact);
        const onAssert = el('input', { type: 'checkbox', name: 'assert', checked: '' }, fact);
        el('span', {}, fact, 'assert ');
        const onRetract = el('input', { type: 'checkbox', name: 'retract' }, fact);
        el('span', {}, fact, 'retract ');
        const factWhere = el('input', { name: 'where', placeholder: 'where (optional)', size: 18 }, fact);
        el('button', { type: 'submit' }, fact, 'Break on');
        fact.addEventListener('submit', async e => {
            e.preventDefault();
            const on = [onAssert.checked && 'assert', onRetract.checked && 'retract'].filter(Boolean);
            const bp = { schema: factSchema.value, on, ...(factWhere.value ? { where: factWhere.value } : {}) };
            const r = answered(await session.request('ds/setFactBreakpoints', { breakpoints: factSchema.value ? [bp] : [] }), 'Fact breakpoint');
            if (r.success) {
                const [b] = r.body.breakpoints;
                say(b ? (b.verified ? `Breaking on ${bp.schema} ${on.join(' and ')}.` : b.message) : 'No fact breakpoint.', !!(b && !b.verified));
            }
        });

        const cache = el('form', { class: 'cm-ds-row cm-ds-cache' }, dom);
        el('span', {}, cache, 'Cache ');
        const cacheKey = el('input', { name: 'key', placeholder: 'key (empty: any)', size: 14 }, cache);
        const cacheOn = {};
        for (const op of ['get', 'set', 'delete']) {
            cacheOn[op] = el('input', { type: 'checkbox', name: op, ...(op === 'get' ? {} : { checked: '' }) }, cache);
            el('span', {}, cache, `${op} `);
        }
        el('button', { type: 'submit' }, cache, 'Break on');
        cache.addEventListener('submit', async e => {
            e.preventDefault();
            const on = Object.keys(cacheOn).filter(op => cacheOn[op].checked);
            const r = answered(await session.request('ds/setCacheBreakpoints', { breakpoints: [{ key: cacheKey.value, on }] }), 'Cache breakpoint');
            if (r.success) {
                const [b] = r.body.breakpoints;
                say(b && !b.verified ? b.message : `Breaking on cache ${on.join(', ')}.`, !!(b && !b.verified));
            }
        });

        const ex = el('div', { class: 'cm-ds-row cm-ds-exceptions' }, dom);
        el('span', {}, ex, 'Stop on ');
        for (const [filter, label] of FILTERS) {
            const box = el('input', { type: 'checkbox', name: filter, ...(filter === 'engine_error' ? { checked: '' } : {}) }, ex);
            el('span', {}, ex, `${label} `);
            box.addEventListener('change', async () => {
                const filters = FILTERS.map(([f]) => f).filter(f => ex.querySelector(`input[name="${f}"]`).checked);
                answered(await session.request('setExceptionBreakpoints', { filters }), 'Exception breakpoints');
            });
        }

        el('ol', { class: 'cm-ds-output', 'aria-label': 'output' }, dom);
        return { dom, top: false };
    }

    // ---- the line breakpoint editor ----

    const setEditing = StateEffect.define();
    const editingField = StateField.define({
        create: () => null,
        update(v, tr) {
            for (const e of tr.effects) {
                if (e.is(setEditing)) {
                    return e.value;
                }
            }
            return v;
        },
        provide: f =>
            showPanel.from(f, line =>
                line === null
                    ? null
                    : view => {
                          const dom = el('form', { class: 'cm-ds-debug cm-ds-bpedit' });
                          const b = view.state.field(breakpointsField).find(x => x.pos === view.state.doc.line(line).from) || {};
                          el('span', {}, dom, `Line ${line}: `);
                          const condition = el('input', { name: 'condition', placeholder: 'when (DS expression)', size: 22 }, dom);
                          const hit = el('input', { name: 'hitCondition', placeholder: 'hit (5, >= 3)', size: 8 }, dom);
                          const log = el('input', { name: 'logMessage', placeholder: 'log message (level={r.level})', size: 22 }, dom);
                          condition.value = b.condition || '';
                          hit.value = b.hitCondition || '';
                          log.value = b.logMessage || '';
                          el('button', { type: 'submit' }, dom, 'Set');
                          const close = () => view.dispatch({ effects: setEditing.of(null) });
                          dom.addEventListener('submit', async e => {
                              e.preventDefault();
                              const options = {
                                  ...(condition.value ? { condition: condition.value } : {}),
                                  ...(hit.value ? { hitCondition: hit.value } : {}),
                                  ...(log.value ? { logMessage: log.value } : {}),
                              };
                              close();
                              await toggle(view, line, options);
                          });
                          dom.addEventListener('keydown', e => {
                              if (e.key === 'Escape') {
                                  e.preventDefault();
                                  close();
                                  view.focus();
                              }
                          });
                          return { dom, top: true, mount: () => condition.focus() };
                      },
            ),
    });

    // Each answer that moved the session marks its stop. A `breakpoint` event
    // (a restart sends one for each) says again whether ds dap verified it.
    let moved = false;
    session.listen((kind, v) => {
        if (kind === 'event' && v.event === 'breakpoint' && editor && v.body && v.body.breakpoint) {
            const bp = v.body.breakpoint;
            const list = editor.state.field(breakpointsField);
            if (list.some(b => b.id === bp.id)) {
                const next = v.body.reason === 'removed' ? list.filter(b => b.id !== bp.id) : list.map(b => (b.id === bp.id ? { ...b, verified: !!bp.verified, message: bp.message } : b));
                editor.dispatch({ effects: setBreakpoints.of(next) });
            }
        }
        if (kind === 'event' && (v.event === 'stopped' || v.event === 'terminated' || v.event === 'output')) {
            moved = true;
        }
        if (kind === 'answer' && moved && editor) {
            moved = false;
            refresh(editor);
        }
    });

    const extensions = [
        dsDebugTheme,
        breakpointsField,
        stopField,
        editingField,
        gutter({
            class: 'cm-ds-breakpoints',
            // A cell on every line, so a line with no breakpoint has one to click.
            renderEmptyElements: true,
            markers: view => markersOf(view.state),
            initialSpacer: () => new SpacerMarker(),
            domEventHandlers: {
                mousedown(view, block, event) {
                    const line = view.state.doc.lineAt(block.from).number;
                    if (event.altKey || event.shiftKey) {
                        view.dispatch({ effects: setEditing.of(line) });
                    } else {
                        toggle(view, line);
                    }
                    return true;
                },
            },
        }),
        showPanel.of(view => {
            editor = view;
            return makePanel(view);
        }),
        debugHover,
        keymap.of(
            STEP_KEYS.map(([key, command]) => ({
                key,
                run: () => {
                    step(command);
                    return true;
                },
            })),
        ),
    ];

    return { extensions, toggle, sync, step, refresh, hoverAt };
}
