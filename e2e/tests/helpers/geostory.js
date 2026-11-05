/**
 * GeoStory helpers.
 *
 * A story opens in view mode; the editing tools only exist after switching to edit mode.
 */

import { expect } from '@playwright/test';
import { openAppTarget } from './navigation.js';

/**
 * @param {import('@playwright/test').Page} page
 * @param {number} id resource id of a GEOSTORY
 */
async function openGeostory(page, id) {
    await openAppTarget(page, `#/geostory/${id}`);
    await expect(page.locator('.ms-brand-navbar')).toBeVisible({ timeout: 30000 });
    // Edits made before the story is loaded are replaced by it: the story is ready once
    // it shows its sections, or the empty state when it has none.
    await expect(page.getByText('This story is empty').or(page.locator('.ms-section')).first()).toBeVisible({ timeout: 30000 });
}

/**
 * Switches a story from view mode to edit mode. The edit mode loads the story again:
 * edits made before that load ends are replaced by it.
 */
async function enterEditMode(page) {
    const reloaded = page.waitForResponse((r) => /\/rest\/geostore\/data\/\d+/.test(r.url()));
    await page.locator('button:has(.glyphicon-pencil)').first().click();
    await reloaded;
    await expect(page.locator('button:has(.glyphicon-plus)').first()).toBeVisible({ timeout: 15000 });
}

/**
 * Adds a section through the add bar.
 *
 * @param {string} type section glyph suffix, e.g. 'title', 'paragraph', 'media'
 */
async function addSection(page, type) {
    const sections = page.locator('.ms-section');
    const before = await sections.count();
    // Right after the story or its edit mode opens, the add bar can drop the click: it is
    // repeated until the story holds one more section.
    await expect(async() => {
        if (!await page.locator('.add-bar-popover').isVisible()) {
            await page.locator('button:has(.glyphicon-plus)').last().click({ timeout: 2000 });
        }
        await page.locator(`.add-bar-popover button:has(.glyphicon-story-${type}-section)`).click({ timeout: 2000 });
        await expect(sections).toHaveCount(before + 1, { timeout: 3000 });
    }).toPass({ timeout: 20000 });
}

/**
 * Saves the story resource through the top toolbar. The confirmation of a previous save
 * can still be on screen, so the save is the upload of the story data.
 */
async function saveGeostory(page) {
    const saved = page.waitForResponse((r) => /\/rest\/geostore\/data\/\d+/.test(r.url()) && r.request().method() === 'PUT');
    await page.locator('.ms-brand-navbar button:has(.glyphicon-floppy-disk)').first().click();
    expect((await saved).ok()).toBe(true);
    await expect(page.getByText('Saved successfully')).toBeVisible({ timeout: 20000 });
}

export { openGeostory, enterEditMode, addSection, saveGeostory };
