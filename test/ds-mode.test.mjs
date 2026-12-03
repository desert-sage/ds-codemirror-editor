// SPDX-FileCopyrightText: 2026 Dan Finster and the Desert Sage Contributors
// SPDX-License-Identifier: BSD-4-Clause OR AGPL-3.0-or-later
// The DS mode's tokens, line by line, through CodeMirror's own StringStream.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { StringStream } from '@codemirror/language';
import { dsLanguage } from '../src/ds-mode.mjs';

/** Each token of a line, as [text, style], the spaces left out. */
function tokens(line) {
    const parser = dsLanguage.streamParser;
    const state = parser.startState(2);
    const stream = new StringStream(line, 4, 2);
    const out = [];
    while (!stream.eol()) {
        const style = parser.token(stream, state);
        const text = stream.current();
        if (text.trim()) {
            out.push([text, style]);
        }
        stream.start = stream.pos;
    }
    return out;
}

test('declarations, types and the unit literal', () => {
    assert.deepEqual(tokens('rule too_hot:'), [
        ['rule', 'definitionKeyword'],
        ['too_hot', 'variableName'],
        [':', 'operator'],
    ]);
    assert.deepEqual(tokens('    c: Float mutable'), [
        ['c', 'variableName'],
        [':', 'operator'],
        ['Float', 'typeName'],
        ['mutable', 'variableName'],
    ]);
    assert.deepEqual(tokens('t.c > 85_°F'), [
        ['t', 'variableName'],
        ['.', 'operator'],
        ['c', 'variableName'],
        ['>', 'operator'],
        ['85_°F', 'unit'],
    ]);
});

test('a DS name as LNAM.2 has it: XID, not ASCII alone', () => {
    assert.deepEqual(tokens('    Messwert größe where größe.wärme > 20.0'), [
        ['Messwert', 'typeName'],
        ['größe', 'variableName'],
        ['where', 'keyword'],
        ['größe', 'variableName'],
        ['.', 'operator'],
        ['wärme', 'variableName'],
        ['>', 'operator'],
        ['20.0', 'number'],
    ]);
    // A capital in another script is a schema's; a script without case is not.
    assert.deepEqual(tokens('Ärger Δt 温度 _intern'), [
        ['Ärger', 'typeName'],
        ['Δt', 'typeName'],
        ['温度', 'variableName'],
        ['_intern', 'variableName'],
    ]);
});

test('actions, strings and comments', () => {
    assert.deepEqual(tokens('    call iob.set id: "x" # set it'), [
        ['call', 'macroName'],
        ['iob', 'variableName'],
        ['.', 'operator'],
        ['set', 'variableName'],
        ['id', 'variableName'],
        [':', 'operator'],
        ['"x"', 'string'],
        ['# set it', 'comment'],
    ]);
    assert.deepEqual(tokens('->'), [['->', 'keyword']]);
});
