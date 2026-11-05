/**
 * Application context helpers.
 *
 * The context creator is a four step wizard. Its buttons share their labels with other
 * buttons of the page, so every locator is scoped to the creator page.
 */

import { expect } from '@playwright/test';
import { openAppTarget } from './navigation.js';

const CREATOR = '#page-context-creator';
const STEPS = ['General Settings', 'Configure Map', 'Configure Plugins', 'Theme'];

/**
 * Resolves once the creator has loaded the list of the plugins: it sets up the wizard
 * again with it, clearing what was typed in the fields before.
 */
function creatorLoaded(page) {
    return page.waitForResponse((r) => r.url().includes('pluginsConfig.json'));
}

/** Opens the creator through the homepage menu: a hash jump alone bounces back home. */
async function openContextCreator(page) {
    const ready = creatorLoaded(page);
    await page.getByRole('button', { name: 'Add Resource' }).click();
    await page.getByRole('menuitem', { name: 'Create context' }).click();
    await expect(page.locator(CREATOR)).toBeVisible({ timeout: 30000 });
    await ready;
}

/**
 * Fills the mandatory fields of the first step. Both are required: the wizard refuses to
 * advance while either is empty.
 */
async function fillGeneralSettings(page, name, windowTitle = name) {
    await page.getByPlaceholder('Enter app context name...').fill(name);
    await page.getByPlaceholder('Enter window title...').fill(windowTitle);
}

/** Name of the active step: the stepper shows it in bold. */
function activeStep(page) {
    return page.getByRole('button').locator('strong').filter({ hasText: new RegExp(`^(${STEPS.join('|')})$`) }).innerText();
}

/**
 * Advances the wizard to the next step. A click on Next is lost while the step is still
 * validating its fields, so it is repeated until the next step is the active one.
 */
async function wizardNext(page) {
    const current = await activeStep(page);
    const next = STEPS[STEPS.indexOf(current) + 1];
    await expect(async() => {
        if (await activeStep(page) === current) {
            await page.locator(CREATOR).getByRole('button', { name: 'Next' }).click({ timeout: 2000 });
        }
        expect(await activeStep(page)).toBe(next);
    }).toPass({ timeout: 20000 });
}

/** Searches a resource from the homepage and returns its card. */
async function findCard(page, name) {
    await openAppTarget(page, '#/');
    await page.getByPlaceholder('Search...').first().fill(name);
    const searched = page.waitForResponse((response) => response.url().includes('extjs/search/list')
        && (response.request().postData() ?? '').includes(name));
    await page.keyboard.press('Enter');
    await searched;

    return page.locator('.ms-resource-card').filter({ hasText: name });
}

/** Opens the context creator on an existing context, from its card. */
async function editContext(page, card) {
    const ready = creatorLoaded(page);
    await card.locator(':is(button, a):has(.glyphicon-pencil)').first().click();
    await expect(page.locator(CREATOR)).toBeVisible({ timeout: 30000 });
    await ready;
}

/** Saves the context from the last step of the wizard, which then goes back home. */
async function saveContext(page) {
    await page.locator(CREATOR).getByRole('button', { name: /^save$/i }).click();
    await expect(page.getByText('Saved successfully')).toBeVisible({ timeout: 20000 });
    await expect(page).toHaveURL(/#\/(\?.*)?$/, { timeout: 20000 });
}

export { CREATOR, STEPS, openContextCreator, fillGeneralSettings, wizardNext, findCard, editContext, saveContext };

