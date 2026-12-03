// SPDX-FileCopyrightText: 2026 Dan Finster and the Desert Sage Contributors
// SPDX-License-Identifier: BSD-4-Clause OR AGPL-3.0-or-later
// The debugger in CodeMirror, in Chromium, on the real ds dap the test server
// launches on a recording of test/fixtures/debug.ds (page.mjs ?debug=1): a
// click in the gutter sets a breakpoint ds dap verifies, and one on a line no
// rule starts is marked unverified with ds dap's message; F5 runs to it, its
// line marked; F10 and Shift-F10 step both ways; a logpoint set by Alt-click
// writes its line to the output; a fact breakpoint stops on Warm's assert;
// Go to lists the rule's recorded firings and moves to one; the debug hover
// shows a binding with its parts and a slot's value; and the call stack,
// Variables, Watch and console the page puts beside the editor follow the
// stops; Into… lists the firings warm's emit caused (fan and note) and steps
// in to note; and Ctrl-Shift-F5 restarts at entry with the breakpoint kept.
import fs from 'node:fs';
import { test, expect } from '@playwright/test';

const SOURCE = fs.readFileSync(new URL('../fixtures/debug.ds', import.meta.url), 'utf8');
const RULE = SOURCE.split('\n').indexOf('rule warm:') + 1;

const open = async page => {
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto('/test/browser/index.html?debug=1');
    await page.waitForFunction(() => window.dsKit && window.dsKit.debug, null, { timeout: 60000 });
    return errors;
};

/** The gutter's cell for a line, 1-based. */
const gutterAt = (page, line) => page.locator('.cm-ds-breakpoints .cm-gutterElement').nth(line);
const stopLine = page => page.locator('.cm-ds-stopline');
const configure = page => page.evaluate(() => window.dsKit.debug.session.request('configurationDone'));
const focus = page => page.evaluate(() => window.dsKit.view.focus());

test('a breakpoint from the gutter, verified, and one ds dap does not take, with its message', async ({ page }) => {
    const errors = await open(page);
    await gutterAt(page, RULE).click();
    await expect(page.locator('.cm-ds-bp:not(.unverified)')).toHaveCount(1, { timeout: 30000 });
    await gutterAt(page, 1).click();
    const unverified = page.locator('.cm-ds-bp.unverified');
    await expect(unverified).toHaveCount(1, { timeout: 30000 });
    await expect(unverified).toHaveAttribute('title', /rule, after or on response lines/);
    // A second click clears it.
    await gutterAt(page, 1).click();
    await expect(page.locator('.cm-ds-bp')).toHaveCount(1, { timeout: 30000 });
    expect(errors).toEqual([]);
});

test('F5 runs to the breakpoint and marks its line; F10 and Shift-F10 step both ways', async ({ page }) => {
    const errors = await open(page);
    await gutterAt(page, RULE).click();
    await expect(page.locator('.cm-ds-bp:not(.unverified)')).toHaveCount(1, { timeout: 30000 });
    await configure(page);
    await focus(page);
    await page.keyboard.press('F5');
    await expect(stopLine(page)).toHaveText(`Stopped: breakpoint at line ${RULE} (emit Warm).`, { timeout: 30000 });
    await expect(page.locator('.cm-ds-stop')).toHaveCount(1);
    await expect(page.locator('.cm-ds-stop')).toContainText('rule warm:');
    await page.keyboard.press('F10');
    await expect(stopLine(page)).toHaveText(/^Stopped: step/, { timeout: 30000 });
    await page.keyboard.press('Shift+F10');
    await expect(stopLine(page)).toHaveText(/^Stopped: step/, { timeout: 30000 });
    // The panel's buttons do the same.
    await page.locator('.cm-ds-controls button[data-command="continue"]').click();
    await expect(stopLine(page)).toHaveText(/^Stopped: (breakpoint|step|entry)/, { timeout: 30000 });
    expect(errors).toEqual([]);
});

test('a logpoint set by Alt-click writes its line to the output', async ({ page }) => {
    const errors = await open(page);
    await gutterAt(page, RULE).click({ modifiers: ['Alt'] });
    const edit = page.locator('.cm-ds-bpedit');
    await expect(edit).toBeVisible();
    await edit.locator('input[name="logMessage"]').fill('warm in {t.room}');
    await edit.locator('button').click();
    await expect(page.locator('.cm-ds-bp.conditional')).toHaveCount(1, { timeout: 30000 });
    await configure(page);
    await focus(page);
    await page.keyboard.press('F5');
    await expect(page.locator('.cm-ds-output li', { hasText: 'warm in kitchen' })).toHaveCount(1, { timeout: 30000 });
    expect(errors).toEqual([]);
});

test("a fact breakpoint stops on Warm's assert", async ({ page }) => {
    const errors = await open(page);
    const form = page.locator('.cm-ds-facts');
    await form.locator('input[name="schema"]').fill('Warm');
    await form.locator('button').click();
    await expect(page.locator('.cm-ds-debugnote')).toHaveText('Breaking on Warm assert.', { timeout: 30000 });
    await configure(page);
    await page.locator('.cm-ds-controls button[data-command="continue"]').click();
    await expect(stopLine(page)).toHaveText(/^Stopped: data breakpoint, Warm #\d+ asserted/, { timeout: 30000 });
    expect(errors).toEqual([]);
});

test("Go to lists the rule's recorded firings, and moves to one", async ({ page }) => {
    const errors = await open(page);
    await configure(page);
    await page.evaluate(line => {
        const { view } = window.dsKit;
        view.dispatch({ selection: { anchor: view.state.doc.line(line).from } });
    }, RULE);
    await page.locator('.cm-ds-goto').click();
    const targets = page.locator('.cm-ds-targets li');
    await expect(targets).toHaveCount(2, { timeout: 30000 });
    await expect(targets.first()).toHaveText(/^!\d+ at T=1\.000s/);
    await targets.last().click();
    await expect(stopLine(page)).toHaveText(/^Stopped: goto/, { timeout: 30000 });
    expect(errors).toEqual([]);
});

/** Stopped at the rule's first firing (the kitchen at 25). */
const toFirstFiring = async page => {
    await gutterAt(page, RULE).click();
    await expect(page.locator('.cm-ds-bp:not(.unverified)')).toHaveCount(1, { timeout: 30000 });
    await configure(page);
    await focus(page);
    await page.keyboard.press('F5');
    await expect(stopLine(page)).toHaveText(`Stopped: breakpoint at line ${RULE} (emit Warm).`, { timeout: 30000 });
};

/** The pointer on the `nth` (0-based) occurrence of `text` on a line, `into` characters in. */
const pointAt = async (page, line, text, nth = 0, into = 0) => {
    const box = await page.evaluate(
        ([ln, t, n, k]) => {
            const { view } = window.dsKit;
            const l = view.state.doc.line(ln);
            let at = -1;
            for (let i = 0; i <= n; i++) {
                at = l.text.indexOf(t, at + 1);
            }
            const c = view.coordsAtPos(l.from + at + k);
            return { x: c.left + 2, y: (c.top + c.bottom) / 2 };
        },
        [line, text, nth, into],
    );
    await page.mouse.move(box.x, box.y);
};

test("the debug hover: a binding's value with its parts, and a slot's", async ({ page }) => {
    const errors = await open(page);
    // Not stopped: no hover from the debugger.
    expect(await page.evaluate(line => window.dsKit.debug.dbg.hoverAt(window.dsKit.view, window.dsKit.view.state.doc.line(line).from + 9), RULE + 1)).toBe(null);
    await toFirstFiring(page);
    const tip = page.locator('.cm-ds-debughover');
    // `t` in `Temp t where t.c > 20.0`: the binding, from Bindings.
    await pointAt(page, RULE + 1, 't');
    await expect(tip).toBeVisible({ timeout: 30000 });
    await expect(tip).toHaveText(/^t = Temp #1\n {2}room: "kitchen"\n {2}c: 25/);
    await page.mouse.move(0, 0);
    await expect(tip).toHaveCount(0);
    // `c` in `t.c`: the slot, from evaluate.
    await pointAt(page, RULE + 1, 't.c', 0, 2);
    await expect(tip).toBeVisible({ timeout: 30000 });
    await expect(tip).toHaveText(/^t\.c = 25(\.0)?$/);
    expect(errors).toEqual([]);
});

test('the call stack, Variables, Watch and the console beside the editor', async ({ page }) => {
    const errors = await open(page);
    await toFirstFiring(page);
    await expect(page.locator('.ds-stack-part .ds-thread-name').first()).toHaveText('warm(t=kitchen)', { timeout: 30000 });
    const bindings = page.locator('.ds-variables-part li.ds-scope[data-name="Bindings"] > ul.ds-vars');
    await expect(bindings.locator(':scope > li > .ds-var-row')).toHaveText([/t\s*:\s*Temp #1/]);
    const watch = page.locator('.ds-watch-part');
    await watch.locator('input[name="expression"]').fill('t.room');
    await watch.locator('button[type="submit"]').click();
    await expect(watch.locator('li.ds-watch .ds-var-row')).toHaveText(/t\.room\s*:\s*"kitchen"/);
    const input = page.locator('.ds-console-part input[name="expression"]');
    await input.fill('t.c > 20.0');
    await input.press('Enter');
    await expect(page.locator('.ds-console > li.ds-out .ds-var-value')).toHaveText(['true']);
    // On to the hall's firing, from the editor: each again.
    await focus(page);
    await page.keyboard.press('F5');
    await expect(page.locator('.ds-stack-part .ds-thread-name').first()).toHaveText('warm(t=hall)', { timeout: 30000 });
    await expect(watch.locator('li.ds-watch .ds-var-row')).toHaveText(/t\.room\s*:\s*"hall"/);
    expect(errors).toEqual([]);
});

const NOTE = SOURCE.split('\n').indexOf('rule note:') + 1;

test('Into… lists the firings the action caused, and steps in to the one picked', async ({ page }) => {
    const errors = await open(page);
    await toFirstFiring(page);
    await page.locator('.cm-ds-into').click();
    const targets = page.locator('.cm-ds-targets li[data-step-target]');
    await expect(targets).toHaveText(['!2 fan(w=kitchen)', '!3 note(w=kitchen)'], { timeout: 30000 });
    await targets.last().click();
    await expect(stopLine(page)).toHaveText(new RegExp(`^Stopped: step at line ${NOTE} \\(`), { timeout: 30000 });
    await expect(targets).toHaveCount(0);
    // note's action caused no firing.
    await page.locator('.cm-ds-into').click();
    await expect(page.locator('.cm-ds-debugnote')).toHaveText('The action here caused no firing.');
    expect(errors).toEqual([]);
});

test('Ctrl-Shift-F5 restarts at entry with the breakpoint kept, and F5 runs to it again', async ({ page }) => {
    const errors = await open(page);
    await toFirstFiring(page);
    await focus(page);
    await page.keyboard.press('Control+Shift+F5');
    await expect(stopLine(page)).toHaveText('Stopped: entry.', { timeout: 30000 });
    await expect(page.locator('.cm-ds-bp:not(.unverified)')).toHaveCount(1);
    await page.keyboard.press('F5');
    await expect(stopLine(page)).toHaveText(`Stopped: breakpoint at line ${RULE} (emit Warm).`, { timeout: 30000 });
    // The panel's button does the same.
    await page.locator('.cm-ds-controls button[data-command="restart"]').click();
    await expect(stopLine(page)).toHaveText('Stopped: entry.', { timeout: 30000 });
    expect(errors).toEqual([]);
});
