// SPDX-FileCopyrightText: 2026 Dan Finster and the Desert Sage Contributors
// SPDX-License-Identifier: BSD-4-Clause OR AGPL-3.0-or-later
// The kit on ds-editor-core: its page entry gives everything the core gives,
// and the same things, but for lspDocument, whose documents carry this kit's
// name; the Node server and the compiler worker are the core's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as core from '@ds-lang/editor-core';
import * as coreServer from '@ds-lang/editor-core/lsp-server';
import * as kit from '../src/index.mjs';
import * as server from '../src/node/ds-lsp.mjs';

test('the page entry gives everything ds-editor-core gives', () => {
    for (const [name, value] of Object.entries(core)) {
        if (name !== 'lspDocument') {
            assert.equal(kit[name], value, name);
        }
    }
    for (const name of ['createEditor', 'toCodeMirror', 'dsLsp', 'createInspector', 'startCompiler']) {
        assert.equal(typeof kit[name], 'function', name);
    }
    assert.ok(kit.dsLanguage && kit.dsHighlight && kit.dsTheme);
});

test("the kit's lsp documents carry its name", () => {
    const send = async () => null;
    assert.match(kit.lspDocument(send).uri, /^untitled:ds-codemirror-editor\/[0-9a-f]{16}\/\d+\.ds$/);
    assert.equal(kit.lspDocument(send, { uri: 'file:///x.ds' }).uri, 'file:///x.ds');
});

test("./lsp-server is the core's", () => {
    for (const [name, value] of Object.entries(coreServer)) {
        assert.equal(server[name], value, name);
    }
    assert.equal(typeof server.createLsp, 'function');
});
