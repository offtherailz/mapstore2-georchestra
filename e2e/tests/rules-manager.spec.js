import { test, expect, describeIfFeature, fromScenario } from './fixtures.js';
import { login } from './helpers/auth.js';
import { listRules, createRule, deleteTestRules, invalidateCache, createUser, deleteUser, wmsLayerNames, anonymousGetMapType } from './api/geofence.js';

/** Opens the Rules Manager from the account menu. */
async function openRulesManager(page) {
    await page.locator('button.dropdown-toggle.btn-success').click();
    await page.getByRole('menuitem', { name: /Manage Access Rules/ }).click();
    await expect(page).toHaveURL(/#\/rules-manager/);
    await expect(page.locator('.react-grid-Row').first()).toBeVisible({ timeout: 20000 });
}

/** Accepts the reset of the details of a rule, asked when its grant, workspace or layer change. */
async function acceptReset(page) {
    const reset = page.getByRole('dialog').filter({ hasText: 'Resets Constraints' });
    if (await reset.isVisible().catch(() => false)) {
        await reset.getByRole('button', { name: 'Yes' }).click();
        await expect(reset).toHaveCount(0);
    }
}

/**
 * Picks an option of a combo of the rules grid or editor. The combos load their options
 * when opened from their button, not when their input is focused, and filter them by the
 * value they hold, so a value is reset first with the clear button of the field.
 *
 * @param {string|import('@playwright/test').Locator} target accessible name of the combo
 * input, e.g. 'Type to search Layers', or the input itself
 */
async function pick(page, target, option) {
    const combo = typeof target === 'string' ? page.getByRole('combobox', { name: target }) : target;
    const clear = combo.locator('xpath=ancestor::*[contains(@class,"autocompleteField")][1]').locator('.rw-combo-clear:not(.hidden)');
    if (await clear.count()) {
        await clear.click();
        await acceptReset(page);
    }
    await combo.locator('xpath=..').getByRole('button', { name: 'Open combobox' }).click();
    const choice = page.locator('[role="option"]').filter({ visible: true }).filter({ hasText: new RegExp(`^${option}$`) }).first();
    // After a reset the list can still hold the options of the previous value: typing
    // searches them again.
    if (!await choice.waitFor({ state: 'visible', timeout: 3000 }).then(() => true, () => false)) {
        await combo.pressSequentially(option);
    }
    await choice.click();
    await acceptReset(page);
    await expect(combo).toHaveValue(option);
}

/**
 * Picks the layer of the rule being edited. The editor then reads the layer description
 * and styles from GeoServer, and a save sent before that ends is dropped: the pick waits
 * for the capabilities of the layer, the last of those requests.
 */
async function pickLayer(page, layer) {
    const described = page.waitForResponse((r) => r.url().includes(`/${layer}/wms`) && /request=GetCapabilities/i.test(r.url()));
    await pick(page, 'Type to search Layers', layer);
    await described;
}

/** Saves the rule of the editor, accepting the reset of its details when asked. */
async function saveRule(page) {
    await acceptReset(page);
    const saved = page.waitForResponse((r) => /geofence\/rules(\/id\/\d+)?$/.test(r.url()) && ['POST', 'PUT'].includes(r.request().method()));
    await page.locator('button:has(.glyphicon-floppy-disk)').first().click();
    const response = await saved;
    expect(response.ok(), `${response.request().method()} ${response.url()}: ${response.status()} ${await response.text()}`).toBe(true);
    await expect(page.getByRole('button', { name: 'General Rule' })).toHaveCount(0, { timeout: 15000 });
}

function ruleRow(page, text) {
    return page.locator('.react-grid-Row').filter({ hasText: text });
}

describeIfFeature('geofence', 'Rules Manager', () => {
    test.beforeEach(async({ page }) => {
        await deleteTestRules();
        await login(page);
    });

    test.afterEach(async() => {
        await deleteTestRules();
    });

    test('A rule is added from the grid, edited and listed', fromScenario('Rules_Manager — Rules Manager page'), async({ page }) => {
        await openRulesManager(page);
        for (const column of ['Role', 'User', 'IP', 'Service', 'Request', 'Workspace', 'Layer', 'Date', 'Access']) {
            await expect(page.locator('.react-grid-HeaderCell').filter({ hasText: new RegExp(`^${column}`) }).first()).toBeVisible();
        }
        await expect(page.locator('a[href="#/"]').first()).toBeVisible();

        await page.locator('button:has(.glyphicon-plus)').first().click();
        await pick(page, 'Type to search Roles', 'ADMIN');
        await pick(page, 'Type to search Users', 'admin');
        await pick(page, 'Type to search Workspaces', 'e2e');
        await pickLayer(page, 'e2e_points');
        await saveRule(page);
        await expect(ruleRow(page, 'e2e_points')).toBeVisible();
        const [rule] = (await listRules()).filter(({ layer }) => layer === 'e2e_points');
        expect(rule).toMatchObject({ roleName: 'ADMIN', userName: 'admin', workspace: 'e2e', layer: 'e2e_points', access: 'ALLOW' });

        // Selecting a row offers the tools for the selected rules.
        await ruleRow(page, 'e2e_points').locator('.react-grid-Cell').first().click();
        await page.locator('button:has(.glyphicon-pencil)').first().click();
        await pickLayer(page, 'e2e_edit');
        await saveRule(page);
        await expect(ruleRow(page, 'e2e_edit')).toBeVisible();
        await expect(ruleRow(page, 'e2e_points')).toHaveCount(0);
        const [edited] = await listRules().then((rules) => rules.filter(({ id }) => id === rule.id));
        expect(edited).toMatchObject({ workspace: 'e2e', layer: 'e2e_edit', userName: 'admin' });
    });

    test('The grid lists only the rules matching its filters', fromScenario('Rules_Manager — Rules filtering capabilities'), async({ page }) => {
        await createRule({ priority: 0, workspace: 'e2e', layer: 'e2e_points', access: 'ALLOW' });
        await createRule({ priority: 1, roleName: 'ADMIN', workspace: 'e2e', layer: 'e2e_edit', access: 'DENY' });

        await openRulesManager(page);
        await expect(ruleRow(page, 'e2e_points')).toBeVisible();
        await expect(ruleRow(page, 'e2e_edit')).toBeVisible();

        // The filters of the grid are all named ANY: the first one is the role. The rules for
        // any role match it too, until the checkbox of the filter leaves them out.
        const role = page.getByRole('combobox', { name: 'ANY' }).first();
        // In the header of the grid the pointer events of the options are taken by the grid:
        // the option gets the click event directly.
        await role.locator('xpath=..').getByRole('button', { name: 'Open combobox' }).click();
        await page.locator('[role="option"]').filter({ visible: true }).filter({ hasText: /^ADMIN$/ }).dispatchEvent('click');
        await expect(role).toHaveValue('ADMIN');
        await role.locator('xpath=ancestor::*[contains(@class,"autocompleteField")][1]').locator('.checkbox-any-field input')
            .evaluate((input) => input.click());
        await expect(ruleRow(page, 'e2e_points')).toHaveCount(0, { timeout: 15000 });
        await expect(ruleRow(page, 'e2e_edit')).toBeVisible();
    });

    test('A deny rule hides a layer from anonymous users until it allows it', fromScenario('Rules_Manager — Allow/Deny rule'), async({ page }) => {
        await openRulesManager(page);
        await page.locator('button:has(.glyphicon-plus)').first().click();
        await pick(page, 'Type to search Workspaces', 'e2e');
        await pickLayer(page, 'e2e_points');
        await pick(page, 'Type to search Access', 'DENY');
        await saveRule(page);
        await expect(ruleRow(page, 'DENY')).toBeVisible();

        expect(await wmsLayerNames()).not.toContain('e2e:e2e_points');
        expect(await anonymousGetMapType()).not.toMatch(/image\/png/);

        await ruleRow(page, 'DENY').locator('.react-grid-Cell').first().click();
        await page.locator('button:has(.glyphicon-pencil)').first().click();
        await pick(page, 'Type to search Access', 'ALLOW');
        await saveRule(page);
        // The cache of the GeoFence decisions is cleared from the grid toolbar.
        await page.locator('button:has(.glyphicon-clear-brush)').first().click();
        await page.getByRole('dialog').filter({ hasText: 'Are you sure to clear the rules cache?' }).getByRole('button', { name: 'Yes' }).click();
        await expect.poll(() => wmsLayerNames(), { timeout: 15000 }).toContain('e2e:e2e_points');
        expect(await anonymousGetMapType()).toMatch(/image\/png/);
    });

    test('A deny rule out of its validity period does not apply', fromScenario('Rules_Manager — Add validity period in a Rule'), async({ page }) => {
        const user = { user: 'e2e_rules_user', password: 'E2ePassword1' };
        await deleteUser(user.user);
        await createUser(user.user, user.password);
        try {
            // Control: the same rule without a period hides the layer from the user.
            await createRule({ priority: 0, userName: user.user, workspace: 'e2e', layer: 'e2e_points', access: 'DENY' });
            await invalidateCache();
            expect(await wmsLayerNames(user)).not.toContain('e2e:e2e_points');
            await deleteTestRules();
            await invalidateCache();

            await openRulesManager(page);
            await page.locator('button:has(.glyphicon-plus)').first().click();
            await pick(page, 'Type to search Users', user.user);
            await pick(page, 'Type to search Workspaces', 'e2e');
            await pickLayer(page, 'e2e_points');
            const [from, to] = await page.getByRole('combobox', { name: 'Select validity period' }).all();
            // The period takes dates in the DD/MM/YYYY format.
            await from.fill('01/01/2020');
            await from.press('Tab');
            await to.fill('02/01/2020');
            await to.press('Tab');
            await pick(page, 'Type to search Access', 'DENY');
            await saveRule(page);

            const [rule] = await listRules().then((rules) => rules.filter(({ userName }) => userName === user.user));
            expect(rule.validAfter).toMatch(/^2020-01-01/);
            expect(rule.validBefore).toMatch(/^2020-01-02/);
            await invalidateCache();
            expect(await wmsLayerNames(user)).toContain('e2e:e2e_points');
        } finally {
            await deleteUser(user.user);
        }
    });
});
