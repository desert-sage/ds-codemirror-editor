// SPDX-FileCopyrightText: 2026 Dan Finster and the Desert Sage Contributors
// SPDX-License-Identifier: BSD-4-Clause OR AGPL-3.0-or-later
// The compiler's diagnostics as CodeMirror's: ds-editor-core's dsDiagnostics
// (dsc's 1-based lines and columns) placed at document offsets.
import { dsDiagnostics } from '@ds-lang/editor-core';

/**
 * A 1-based line and column, as dsc gives them, as a document offset. The
 * column counts characters, so a line holding `°F` is walked by code point,
 * not by UTF-16 unit. Out-of-range positions are clamped, as CodeMirror throws
 * on one.
 *
 * @param {import('@codemirror/state').Text} doc the document
 * @param {{line?: number, column?: number} | null | undefined} pos the position
 * @returns {number} the offset
 */
export function offsetOf(doc, pos) {
    if (!pos) {
        return 0;
    }
    const lineNo = Math.max(1, Math.min(pos.line | 0, doc.lines));
    const line = doc.line(lineNo);
    const chars = Array.from(line.text).slice(0, Math.max(0, (pos.column | 0) - 1));
    return line.from + chars.join('').length;
}

/**
 * The compiler's answer as CodeMirror diagnostics. A diagnostic in a library
 * the program imports has no place in this document: it is shown at the top,
 * naming its file. A compiler that failed to analyse the file says so there
 * too.
 *
 * @param {import('@codemirror/state').Text} doc the document
 * @param {{diagnostics?: any[], failure?: string}} result the compiler's answer
 * @param {string} file the document's file name, as the compiler names it
 * @returns {import('@codemirror/lint').Diagnostic[]} the diagnostics
 */
export function toCodeMirror(doc, result, file) {
    const len = doc.length;
    return dsDiagnostics(result, file).map(d => {
        const from = d.start ? offsetOf(doc, d.start) : 0;
        const to = d.start ? Math.max(from, offsetOf(doc, d.end)) : 0;
        const out = {
            from,
            // A zero-width range renders as nothing at all.
            to: to > from ? to : Math.min(from + 1, len),
            severity: d.severity,
            message: d.message,
        };
        if (d.code) {
            out.source = d.code;
        }
        return out;
    });
}
