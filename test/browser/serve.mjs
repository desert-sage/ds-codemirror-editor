// SPDX-FileCopyrightText: 2026 Dan Finster and the Desert Sage Contributors
// SPDX-License-Identifier: BSD-4-Clause OR AGPL-3.0-or-later
// The browser test's server: the repository's files, as a host serves the
// kit's dist/ and its @ds-lang/ds from node_modules. WebAssembly goes out as
// application/wasm, which WebAssembly.compileStreaming requires. POST /lsp is
// a host's language-server endpoint (ds-editor-core's lsp-server), with the
// test library on the search path. POST /dap/launch is a host's debugger
// (ds-editor-core's dap-server) launched on a recording of
// test/fixtures/debug.ds, made here and kept as a host keeps its files;
// POST /dap carries a page's request to it.
//
//   node test/browser/serve.mjs [PORT]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import * as ds from '@ds-lang/ds';
import { allowed, createLsp } from '@ds-lang/editor-core/lsp-server';
import { allowedDap, createDap } from '@ds-lang/editor-core/dap-server';

const ROOT = process.cwd();
const lsp = createLsp({ searchPath: [path.join(ROOT, 'test', 'fixtures')], log: t => console.log(`ds lsp: ${t}`) });

// A run of debug.ds: Temp in the kitchen at 25 at 1 s, in the hall at 30 at
// 2 s (warm fires for each), and the kitchen's retracted at 3 s.
const S = 1_000_000_000n;
async function recordDebug() {
    const source = fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'debug.ds'), 'utf8');
    const api = await ds.open({ target: 'wasm' });
    const dsc = await api.compile(source, { file: 'debug.ds' });
    const e = new api.Engine();
    const chunks = [];
    try {
        e.clock.mode = 'mock';
        e.loadDsc(dsc);
        e.recordTo(c => chunks.push(Uint8Array.from(c)));
        e.clock.set(S);
        const kitchen = e.assert('Temp', { room: 'kitchen', c: 25.0 });
        e.pump();
        e.clock.set(2n * S);
        e.assert('Temp', { room: 'hall', c: 30.0 });
        e.pump();
        e.clock.set(3n * S);
        e.retract(kitchen);
        e.pump();
        e.stopRecording();
    } finally {
        e.close();
    }
    const dir = path.join(ROOT, '.tmp', 'browser-dap');
    fs.mkdirSync(dir, { recursive: true });
    const files = { trace: path.join(dir, 'debug.trace'), program: path.join(dir, 'debug.dsc'), source: path.join(dir, 'debug.ds') };
    fs.writeFileSync(files.trace, Buffer.concat(chunks));
    fs.writeFileSync(files.program, dsc);
    fs.writeFileSync(files.source, source);
    return files;
}
const dapFiles = recordDebug();
dapFiles.catch(err => console.log(`the debug recording failed: ${err.message}`));
let dap = null;

function dapEndpoint(req, res, launch) {
    let body = '';
    req.on('data', d => (body += d));
    req.on('end', async () => {
        const reply = (code, value) => res.writeHead(code, { 'Content-Type': 'application/json' }).end(JSON.stringify(value));
        try {
            if (launch) {
                if (dap) {
                    await dap.stop();
                }
                dap = createDap({ log: t => console.log(`ds dap: ${t}`) });
                reply(200, await dap.launch(await dapFiles));
                return;
            }
            let request;
            try {
                request = JSON.parse(body);
            } catch {
                request = null;
            }
            if (!allowedDap(request)) {
                reply(400, { error: 'not a request the editor sends' });
            } else if (!dap) {
                reply(409, { error: 'no debugging session' });
            } else {
                reply(200, await dap.exchange(request.command, request.arguments));
            }
        } catch (err) {
            reply(503, { error: String(err.message) });
        }
    });
}

function lspEndpoint(req, res) {
    let body = '';
    req.on('data', d => (body += d));
    req.on('end', async () => {
        let messages;
        try {
            messages = JSON.parse(body).messages;
        } catch {
            messages = null;
        }
        if (!allowed(messages)) {
            res.writeHead(400, { 'Content-Type': 'application/json' }).end('{"error":"not an editor message"}');
            return;
        }
        try {
            const r = await lsp.exchange(messages);
            res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(r));
        } catch (err) {
            res.writeHead(503, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: String(err.message) }));
        }
    });
}
const PORT = Number(process.argv[2] || 4178);
const TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.wasm': 'application/wasm',
    '.json': 'application/json',
    '.map': 'application/json',
    '.ds': 'text/plain; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
};

http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    if (req.method === 'POST' && url.pathname === '/lsp') {
        lspEndpoint(req, res);
        return;
    }
    if (req.method === 'POST' && (url.pathname === '/dap' || url.pathname === '/dap/launch')) {
        dapEndpoint(req, res, url.pathname === '/dap/launch');
        return;
    }
    const file = path.join(ROOT, decodeURIComponent(url.pathname));
    if (!file.startsWith(ROOT + path.sep)) {
        res.writeHead(403).end();
        return;
    }
    fs.readFile(file, (err, data) => {
        if (err) {
            res.writeHead(404).end();
            return;
        }
        res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
        res.end(data);
    });
}).listen(PORT, '127.0.0.1', () => console.log(`serving ${ROOT} on http://127.0.0.1:${PORT}/`));
