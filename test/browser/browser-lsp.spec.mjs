// SPDX-FileCopyrightText: 2026 Dan Finster and the Desert Sage Contributors
// SPDX-License-Identifier: BSD-4-Clause OR AGPL-3.0-or-later
// The editor with ds lsp in a worker in the page (index.html?lsp=browser:
// startBrowserLsp, dist/lsp-worker.js), as a host that runs no ds lsp gives
// it, in Chromium: completion after a binding's `.` and a hover, on a schema
// imported from house.ds, the library the page gives; and nothing goes to the
// host's POST /lsp.
import { test, expect } from '@playwright/test';

const IMPORTED =
    'use default\n\nfrom house import Temp\n\nrule warm:\n    Temp t where t.c > 20.0\n->\n    log info "{t.room} is warm"\n';

async function open(page) {
    const errors = [];
    const posted = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('request', r => {
        if (r.url().endsWith('/lsp')) {
            posted.push(r.url());
        }
    });
    await page.goto(`/test/browser/index.html?lsp=browser&doc=${encodeURIComponent(IMPORTED)}`);
    await page.waitForFunction(() => window.dsKit);
    await page.evaluate(() => window.dsKit.compiler.ready);
    return { errors, posted };
}

test("ds lsp in the page: completion after a binding's `.` offers its imported schema's slots", async ({ page }) => {
    const { errors, posted } = await open(page);
    // ds lsp answers from the last text that compiled: give the worker its first compile.
    await page.waitForTimeout(3000);
    await page.evaluate(pos => {
        const { view } = window.dsKit;
        view.focus();
        view.dispatch({ selection: { anchor: pos } });
    }, IMPORTED.indexOf('t.c') + 2);
    await page.keyboard.press('Control+Space');
    const list = page.locator('.cm-tooltip-autocomplete');
    await expect(list).toBeVisible({ timeout: 60000 });
    await expect(list).toContainText('room');
    await expect(list).toContainText('c');
    expect(posted).toEqual([]);
    expect(errors).toEqual([]);
});

test("ds lsp in the page: hovering an imported schema's name shows its text", async ({ page }) => {
    const { posted } = await open(page);
    await page.waitForTimeout(3000);
    const temp = page.locator('.cm-content span', { hasText: /^Temp$/ }).last();
    await temp.hover();
    const tip = page.locator('.cm-ds-hover');
    await expect(tip).toBeVisible({ timeout: 60000 });
    await expect(tip).toContainText('Temp');
    expect(posted).toEqual([]);
});
