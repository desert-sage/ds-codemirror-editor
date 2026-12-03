// SPDX-FileCopyrightText: 2026 Dan Finster and the Desert Sage Contributors
// SPDX-License-Identifier: BSD-4-Clause OR AGPL-3.0-or-later
// The editor with the host's `ds lsp` (serve.mjs POST /lsp), in Chromium:
// completion after a binding's `.` offers its schema's slots, hovering a
// schema name shows the server's text, the outline lists the document's
// symbols, a schema's references and its rename reach each of its sites while
// a reserved word's rename is refused, the server's semantic tokens mark the
// text, and F12 on a binding goes to where the rule binds it. ds lsp answers
// these for names the document declares, not an imported library's, so the
// schema is declared in the ruleset here.
import { test, expect } from '@playwright/test';

const LOCAL =
    'use default\n\nschema Temp scope logical:\n    "A room\'s temperature."\n    room: String key "the room"\n' +
    '    c: Float mutable "degrees Celsius"\n\nrule warm:\n    Temp t where t.c > 20.0\n->\n    log info "{t.room} is warm"\n';

async function open(page) {
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(`/test/browser/index.html?doc=${encodeURIComponent(LOCAL)}`);
    await page.waitForFunction(() => window.dsKit);
    await page.evaluate(() => window.dsKit.compiler.ready);
    return errors;
}

test("completion after a binding's `.` offers its schema's slots", async ({ page }) => {
    const errors = await open(page);
    let completions = 0;
    page.on('request', r => {
        if (r.url().endsWith('/lsp') && (r.postData() || '').includes('textDocument/completion')) {
            completions++;
        }
    });
    // Right after `t.` in `t.c`, in text that compiles (the server answers
    // from the last text that parsed), asked with Ctrl-Space.
    await page.evaluate(pos => {
        const { view } = window.dsKit;
        view.focus();
        view.dispatch({ selection: { anchor: pos } });
    }, LOCAL.indexOf('t.c') + 2);
    await page.keyboard.press('Control+Space');
    const list = page.locator('.cm-tooltip-autocomplete');
    await expect(list).toBeVisible({ timeout: 30000 });
    await expect(list).toContainText('room');
    await expect(list).toContainText('c');
    // One Ctrl-Space is one request.
    await page.waitForTimeout(1000);
    expect(completions).toBe(1);
    expect(errors).toEqual([]);
});

test("hovering a schema name shows the server's text", async ({ page }) => {
    await open(page);
    // `Temp` in the rule's pattern, not its declaration.
    const temp = page.locator('.cm-content span', { hasText: /^Temp$/ }).last();
    await temp.hover();
    const tip = page.locator('.cm-ds-hover');
    await expect(tip).toBeVisible({ timeout: 30000 });
    await expect(tip).toContainText('Temp');
});

test("two pages' documents on the one server do not meet", async ({ browser }) => {
    // Every editor of a host shares its server, and each page's document is
    // its own.
    const [p1, p2] = [await browser.newPage(), await browser.newPage()];
    await open(p1);
    await open(p2);
    // The second page's document becomes another ruleset; the first page's
    // completion still answers from its own text.
    // Text that parses (the server answers from the last text that parsed),
    // declaring no Temp and no rule: had the pages shared a document, the
    // first page's completion would answer from this.
    const other = 'use default\n\nschema Other scope logical:\n    "Another."\n    k: String key "a key"\n';
    await p2.evaluate(t => {
        const { view } = window.dsKit;
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: t } });
    }, other);
    await p2.waitForTimeout(1500);
    await p1.evaluate(pos => {
        const { view } = window.dsKit;
        view.focus();
        view.dispatch({ selection: { anchor: pos } });
    }, LOCAL.indexOf('t.c') + 2);
    await p1.keyboard.press('Control+Space');
    await expect(p1.locator('.cm-tooltip-autocomplete')).toContainText('room', { timeout: 30000 });
    await p1.close();
    await p2.close();
});

/** Puts the cursor at an offset of the text, and the focus in the editor. */
const caret = (page, offset) =>
    page.evaluate(pos => {
        const { view } = window.dsKit;
        view.focus();
        view.dispatch({ selection: { anchor: pos } });
    }, offset);

test('Ctrl-Shift-O lists the outline, and picking a symbol goes to it', async ({ page }) => {
    const errors = await open(page);
    await caret(page, 0);
    await page.keyboard.press('Control+Shift+O');
    const panel = page.locator('.cm-ds-outline');
    await expect(panel).toBeVisible({ timeout: 30000 });
    await expect(panel.locator('li')).toHaveText([/^Temp/, /^room/, /^c\b/, /^warm/]);
    await page.keyboard.type('warm');
    await expect(panel.locator('li')).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect(panel).toBeHidden();
    const at = await page.evaluate(() => window.dsKit.view.state.selection.main);
    expect([at.from, at.to]).toEqual([LOCAL.indexOf('warm:'), LOCAL.indexOf('warm:') + 4]);
    expect(errors).toEqual([]);
});

test('Shift-F12 on a schema name marks and lists its references in the document', async ({ page }) => {
    await open(page);
    await caret(page, LOCAL.lastIndexOf('Temp t') + 1);
    await page.keyboard.press('Shift+F12');
    const panel = page.locator('.cm-ds-references');
    await expect(panel).toBeVisible({ timeout: 30000 });
    await expect(panel.locator('.cm-ds-panel-note')).toContainText('2 reference(s)');
    await expect(panel.locator('li')).toHaveText(['3: schema Temp scope logical:', '9: Temp t where t.c > 20.0']);
    await expect(page.locator('.cm-ds-reference')).toHaveCount(2);
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(page.locator('.cm-ds-reference')).toHaveCount(0);
});

test('F2 renames a schema at each of its sites, and a reserved word is refused', async ({ page }) => {
    const errors = await open(page);
    await caret(page, LOCAL.lastIndexOf('Temp t') + 1);
    await page.keyboard.press('F2');
    const input = page.locator('.cm-ds-rename input');
    await expect(input).toBeVisible({ timeout: 30000 });
    await expect(input).toHaveValue('Temp');
    await input.fill('Heat');
    await page.keyboard.press('Enter');
    await expect
        .poll(() => page.evaluate(() => window.dsKit.view.state.doc.toString()), { timeout: 30000 })
        .toBe(LOCAL.replace(/Temp/g, 'Heat'));
    await expect(page.locator('.cm-ds-rename')).toBeHidden();

    // On `rule`: the server refuses it at F2, the panel says why with no box,
    // and the text stays.
    const before = await page.evaluate(() => window.dsKit.view.state.doc.toString());
    await caret(page, before.indexOf('rule warm') + 1);
    await page.keyboard.press('F2');
    await expect(page.locator('.cm-ds-rename .cm-ds-panel-note.bad')).toContainText('rule is not renamed', { timeout: 30000 });
    await expect(page.locator('.cm-ds-rename input')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.locator('.cm-ds-rename')).toBeHidden();
    expect(await page.evaluate(() => window.dsKit.view.state.doc.toString())).toBe(before);
    expect(errors).toEqual([]);
});

test("the server's semantic tokens mark the text", async ({ page }) => {
    await open(page);
    // Temp, a struct to ds lsp, at its declaration and in the pattern.
    await expect(page.locator('.cm-ds-sem-struct')).toHaveText(['Temp', 'Temp'], { timeout: 30000 });
    await expect(page.locator('.cm-ds-sem-struct.cm-ds-sem-declaration')).toHaveText(['Temp']);
    await expect(page.locator('.cm-ds-sem-keyword', { hasText: /^rule$/ })).toHaveCount(1);
});

test('F12 on a binding goes to where the rule binds it', async ({ page }) => {
    await open(page);
    const use = LOCAL.indexOf('t.c');
    const binding = LOCAL.indexOf('Temp t') + 'Temp '.length;
    await page.evaluate(pos => {
        const { view } = window.dsKit;
        view.focus();
        view.dispatch({ selection: { anchor: pos } });
    }, use);
    await page.keyboard.press('F12');
    await expect
        .poll(() => page.evaluate(() => window.dsKit.view.state.selection.main.from), { timeout: 30000 })
        .toBe(binding);
});
