// SPDX-FileCopyrightText: 2026 Dan Finster and the Desert Sage Contributors
// SPDX-License-Identifier: BSD-4-Clause OR AGPL-3.0-or-later
// The compiler's diagnostics as CodeMirror's: positions by code point, clamped,
// a library's diagnostic at the top with its file, and a failure said aloud.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Text } from '@codemirror/state';
import { offsetOf, toCodeMirror } from '../src/diagnostics.mjs';

// Line 2 starts at offset 12. 🌡 is one code point and two UTF-16 units.
const doc = Text.of(['use default', 'x > 85_°F 🌡 y', 'end']);

test('offsetOf counts columns by code point and clamps', () => {
    assert.equal(offsetOf(doc, { line: 2, column: 1 }), 12);
    // Column 13 is `y`: twelve code points before it, thirteen UTF-16 units.
    assert.equal(offsetOf(doc, { line: 2, column: 13 }), 25);
    assert.equal(offsetOf(doc, { line: 99, column: 1 }), doc.line(3).from);
    assert.equal(offsetOf(doc, { line: 1, column: 999 }), doc.line(1).to);
    assert.equal(offsetOf(doc, null), 0);
});

test('a diagnostic here, one in a library, and a failure', () => {
    const found = toCodeMirror(
        doc,
        {
            diagnostics: [
                {
                    code: 'DS_X',
                    severity: 'error',
                    message: 'bad',
                    hint: 'fix it',
                    span: { file: 'rules.ds', start: { line: 2, column: 1 }, end: { line: 2, column: 2 } },
                },
                { code: 'DS_Y', severity: 'warning', message: 'meh', span: { file: '/lib/house.ds', start: { line: 3, column: 1 } } },
                { code: 'DS_Z', severity: 'error', message: 'empty', span: { start: { line: 3, column: 1 }, end: { line: 3, column: 1 } } },
            ],
            failure: 'boom',
        },
        'rules.ds',
    );
    assert.deepEqual(found, [
        { from: 12, to: 13, severity: 'error', message: 'bad\n\nhint: fix it', source: 'DS_X' },
        { from: 0, to: 1, severity: 'warning', message: 'meh (in /lib/house.ds)', source: 'DS_Y' },
        { from: doc.line(3).from, to: doc.line(3).from + 1, severity: 'error', message: 'empty', source: 'DS_Z' },
        { from: 0, to: 1, severity: 'error', message: 'the compiler failed to analyse this file: boom' },
    ]);
});
