import { test, expect, describeIfFeature, fromScenario } from './fixtures.js';
import { hasFeature } from './config.js';
import { login, ensureSignedIn } from './helpers/auth.js';
import { openAppTarget } from './helpers/navigation.js';
import { fixtureLayer, mapConfig, FIXTURE_LAYER_TITLE } from './helpers/map.js';
import { contextPayload } from './helpers/content.js';
import { CREATOR, wizardNext, findCard, editContext, saveContext } from './helpers/context.js';


/** Context offering map templates from its menu, with a TOC to see what they load. */
function templatesContext(templateIds) {
    const payload = contextPayload({ plugins: [
        { name: 'BrandNavbar', cfg: { containerPosition: 'header' } },
        { name: 'OmniBar' },
        { name: 'BurgerMenu' },
        { name: 'MapTemplates' },
        { name: 'DrawerMenu' },
        { name: 'TOC' }
    ] });
    payload.templates = templateIds.map((id) => ({ id }));

    return payload;
}

describeIfFeature('geoserverIntegration', 'Context map templates', () => {
    test.beforeEach(async({ page }) => {
        test.skip(!hasFeature('geoserverDb'), 'Requires feature geoserverDb');
        await login(page);
    });

    test('A map template of the context replaces the map', fromScenario('Context/Plugins/Map_Template — Add a Map Template (@GH-11660)'), async({ page, api, data }) => {
        const template = await api.createResource({
            name: data.name('template'),
            description: 'E2E template description',
            category: 'TEMPLATE',
            data: mapConfig([fixtureLayer()])
        });
        data.track({ ...template, category: 'TEMPLATE' });
        await api.setAttribute(template.id, 'format', 'json');
        const context = await data.context({ data: templatesContext([template.id]) });

        await openAppTarget(page, `#/context/${context.name}`);
        await expect(page.locator('.ol-viewport')).toBeVisible({ timeout: 30000 });
        await expect(async() => {
            if (!await page.locator('a').filter({ hasText: 'Map Templates' }).first().isVisible()) {
                await page.locator('#ms-burger-menu-container').click();
            }
            await page.locator('a').filter({ hasText: 'Map Templates' }).first().click({ force: true, timeout: 2000 });
            await expect(page.getByText(template.name).first()).toBeVisible({ timeout: 3000 });
        }).toPass({ timeout: 20000 });

        await test.step('The template shows its description and replaces the map', async() => {
            const entry = page.locator('.mapstore-side-card').filter({ hasText: template.name });
            await expect(entry).toContainText('E2E template description');
            await entry.locator('button').filter({ hasText: /Replace/ }).or(entry.locator('button[title*="Replace"], button:has(.glyphicon-transfer)')).first().click();
            const confirm = page.getByRole('dialog').filter({ hasText: /replace/i }).getByRole('button', { name: /Replace|Confirm|Yes/ });
            if (await confirm.isVisible().catch(() => false)) {
                await confirm.click();
            }
        });

        await test.step('The layer of the template is in the TOC and the templates stay listed', async() => {
            await page.locator('button.ms-drawer-menu-button:has(.glyphicon-1-layer)').click();
            await expect(page.locator('.ms-node-layer').filter({ hasText: FIXTURE_LAYER_TITLE })).toBeVisible({ timeout: 20000 });
            await expect(page.getByText(template.name).first()).toBeVisible();
        });
    });

    test('The description of a map template edited in the creator shows in the context', fromScenario('Context/Plugins/Map_Template — Edit a Map Tempalte'), async({ page, api, data }) => {
        const template = await api.createResource({
            name: data.name('template'),
            description: 'E2E template description',
            category: 'TEMPLATE',
            data: mapConfig([fixtureLayer()])
        });
        data.track({ ...template, category: 'TEMPLATE' });
        await api.setAttribute(template.id, 'format', 'json');
        const context = await data.context({ data: templatesContext([template.id]) });

        await editContext(page, await findCard(page, context.name));
        await wizardNext(page);
        await wizardNext(page);
        await page.locator(`${CREATOR} .mapstore-side-card-container`)
            .filter({ has: page.locator('.mapstore-side-card-title').getByText('Map Templates', { exact: true }) })
            .locator('button:has(.glyphicon-1-map)').click();
        await page.locator('.mapstore-side-card').filter({ hasText: template.name }).locator('button:has(.glyphicon-pencil)').click();
        const dialog = page.getByRole('dialog').filter({ hasText: 'Edit properties' });
        await dialog.getByPlaceholder('Type a description...').fill('E2E edited template description');
        await dialog.getByRole('button', { name: 'Save' }).click();
        await expect(dialog).toHaveCount(0, { timeout: 15000 });
        await expect(page.getByText(/error/i).filter({ hasNot: page.locator('input') })).toHaveCount(0);
        await expect.poll(async() => (await api.findResources('TEMPLATE', template.name))[0]?.description, { timeout: 15000 })
            .toBe('E2E edited template description');
        // Closes the templates panel, then the last step saves the context.
        await page.locator('[role="dialog"]').filter({ hasText: 'Enabled map templates' }).locator('button:has(.glyphicon-1-close)').first().click();
        await wizardNext(page);
        await saveContext(page);

        // A context opened in the page where the creator saved it bounces back home.
        await page.reload();
        await ensureSignedIn(page);
        await openAppTarget(page, `#/context/${context.name}`);
        await expect(page.locator('.ol-viewport')).toBeVisible({ timeout: 30000 });
        await expect(async() => {
            if (!await page.locator('a').filter({ hasText: 'Map Templates' }).first().isVisible()) {
                await page.locator('#ms-burger-menu-container').click();
            }
            await page.locator('a').filter({ hasText: 'Map Templates' }).first().click({ force: true, timeout: 2000 });
            await expect(page.getByText(template.name).first()).toBeVisible({ timeout: 3000 });
        }).toPass({ timeout: 20000 });
        await expect(page.locator('.mapstore-side-card').filter({ hasText: template.name })).toContainText('E2E edited template description');
    });
});
