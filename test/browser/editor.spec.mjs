// SPDX-FileCopyrightText: 2026 Dan Finster and the Desert Sage Contributors
// SPDX-License-Identifier: BSD-4-Clause OR AGPL-3.0-or-later
// The kit in a real browser, as a host page embeds it: the compiler worker
// loads the host's dsc, the editor marks a refusal where the compiler puts it,
// the mark goes when the text is fixed, a ruleset importing the host library
// is clean, and the DS mode colours the text.
import { test, expect } from '@playwright/test';

const BROKEN = 'use default\n\nrule r:\n    Nothing n\n->\n    log info "x"\n';
const GOOD = 'use default\n\nimport house\n\nrule warm:\n    house.Temp t where t.c > 20.0\n->\n    log info "{t.room} is warm"\n';

const open = async (page, doc) => {
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(`/test/browser/index.html?doc=${encodeURIComponent(doc)}`);
    await page.waitForFunction(() => window.dsKit);
    const version = await page.evaluate(() => window.dsKit.compiler.ready);
    expect(version).toMatch(/\d+\.\d+\.\d+/);
    return errors;
};

const setDoc = (page, text) =>
    page.evaluate(t => {
        const { view } = window.dsKit;
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: t } });
    }, text);

test('a refusal is marked where the compiler puts it, and goes when fixed', async ({ page }) => {
    const errors = await open(page, BROKEN);
    const mark = page.locator('.cm-lintRange-error');
    await expect(mark).toHaveCount(1, { timeout: 60000 });
    // The span dsc reports, cut from the text (ASCII here, so columns are
    // characters): the mark covers exactly that, or its first character where
    // the span has no width. It starts at `Nothing`, line 4 column 5.
    const span = await page.evaluate(async src => {
        const { diagnostics } = await window.dsKit.compiler.diagnose(src);
        return diagnostics[0].span;
    }, BROKEN);
    expect(span.start).toMatchObject({ line: 4, column: 5 });
    const lines = BROKEN.split('\n');
    const end = span.end && span.end.line === 4 ? span.end.column : span.start.column;
    const expected = lines[3].slice(span.start.column - 1, Math.max(end - 1, span.start.column));
    expect(expected.startsWith('N')).toBe(true);
    await expect(mark).toHaveText(expected);
    await expect(page.locator('.cm-lint-marker-error')).toHaveCount(1);

    await setDoc(page, GOOD);
    await expect(page.locator('.cm-lintRange-error')).toHaveCount(0, { timeout: 60000 });
    await expect(page.locator('.cm-lint-marker-error')).toHaveCount(0);
    expect(await page.evaluate(() => window.dsKit.changes.at(-1))).toBe(GOOD);
    expect(errors).toEqual([]);
});

test("the host's library is on the search path", async ({ page }) => {
    await open(page, GOOD);
    const result = await page.evaluate(src => window.dsKit.compiler.diagnose(src), GOOD);
    expect(result).toEqual({ diagnostics: [] });
    const compiled = await page.evaluate(async src => {
        const r = await window.dsKit.compiler.compile(src);
        return { ok: r.ok, length: r.bytes ? r.bytes.byteLength : 0 };
    }, GOOD);
    expect(compiled.ok).toBe(true);
    expect(compiled.length).toBeGreaterThan(0);
});

test('the DS mode colours keywords, types and unit literals', async ({ page }) => {
    await open(page, 'rule r:\n    house.Temp t where t.c > 85_°F\n');
    const styleOf = text =>
        page.evaluate(
            t => [...document.querySelectorAll('.cm-content span')].find(s => s.textContent === t)?.className || null,
            text,
        );
    const rule = await styleOf('rule');
    const unit = await styleOf('85_°F');
    const temp = await styleOf('Temp');
    expect(rule).toBeTruthy();
    expect(unit).toBeTruthy();
    expect(temp).toBeTruthy();
    expect(new Set([rule, unit, temp]).size).toBe(3);
});
