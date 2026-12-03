// SPDX-FileCopyrightText: 2026 Dan Finster and the Desert Sage Contributors
// SPDX-License-Identifier: BSD-4-Clause OR AGPL-3.0-or-later
// The test page, as a host embeds the kit: the built dist/ files, the host's
// @ds-lang/ds served from node_modules, and a host library for `import house`.
// It leaves the editor and the compiler on window.dsKit for the tests. With
// ?debug=1 the editor shows test/fixtures/debug.ds with the debugger, on a
// session the host's ds dap opened on its recording (serve.mjs POST
// /dap/launch), left on window.dsKit.debug, and the debug inspector under it,
// with its call stack, Variables, Watch and console, as a host puts it.
import { createDebugInspector, createEditor, dapSession, dsDebugger, startBrowserLsp, startCompiler } from '/dist/ds-codemirror-editor.js';

const DS = '/node_modules/@ds-lang/ds';
const house = await (await fetch('/test/fixtures/house.ds')).text();

const compiler = startCompiler({
    worker: '/dist/compiler-worker.js',
    runner: `${DS}/lib/dsc-wasm.js`,
    dsc: `${DS}/build/ds_dsc/ds_dsc.mjs`,
    wasm: `${DS}/build/ds_dsc/dsc_cli.wasm`,
    file: 'kitchen.ds',
    libraries: { 'house.ds': house },
});

// The host's language-server endpoint (serve.mjs POST /lsp), as a host's
// transport hands it to the editor; ?lsp=0 leaves it out.
const params = new URLSearchParams(location.search);
// ?lsp=browser: ds lsp in a worker in the page (dist/lsp-worker.js), on the
// wasm dsc and house.ds, as a host that runs no ds lsp gives it.
const browserLsp =
    params.get('lsp') === 'browser'
        ? startBrowserLsp({
              worker: '/dist/lsp-worker.js',
              dsc: `${DS}/build/ds_dsc/ds_dsc.mjs`,
              wasm: `${DS}/build/ds_dsc/dsc_cli.wasm`,
              libraries: { 'house.ds': house },
          })
        : null;
const lsp = browserLsp
    ? browserLsp.lsp
    : params.get('lsp') === '0'
      ? undefined
      : async messages => {
              const r = await fetch('/lsp', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ messages }),
              });
              return r.ok ? r.json() : null;
          };

let debug = null;
if (params.get('debug') === '1') {
    const post = async (url, body) => {
        const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        return r.ok ? r.json() : null;
    };
    const launched = await post('/dap/launch', {});
    const session = dapSession(request => post('/dap', request), { generation: launched.generation });
    debug = { launched, session, dbg: dsDebugger(session), source: await (await fetch('/test/fixtures/debug.ds')).text() };
}

const changes = [];
const view = createEditor({
    parent: document.getElementById('editor'),
    doc: debug ? debug.source : params.get('doc') || '',
    compiler,
    lsp,
    file: 'kitchen.ds',
    onChange: text => changes.push(text),
    extensions: debug ? debug.dbg.extensions : [],
});
if (debug) {
    debug.inspector = createDebugInspector({ parent: document.getElementById('inspector'), session: debug.session });
}

window.dsKit = { view, compiler, changes, debug };
