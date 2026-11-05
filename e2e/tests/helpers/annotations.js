/**
 * Annotations editor helpers.
 */

import { expect } from '@playwright/test';
import { moveAwayFromTooltips } from './navigation.js';
import { annotationLayer } from './content.js';

/**
 * Annotations layer whose polygon is a square south of `point`, so that it stays a valid
 * polygon when a vertex is removed.
 *
 * @param {string} title
 * @param {number[]} point [lon, lat] of the marker
 */
function squareAnnotation(title, point) {
    const layer = annotationLayer({ title, point });
    const [lon, lat] = point;
    const polygon = layer.features.find((feature) => feature.geometry.type === 'Polygon');
    polygon.geometry.coordinates = [[[lon - 1, lat - 2], [lon + 1, lat - 2], [lon + 1, lat - 4], [lon - 1, lat - 4], [lon - 1, lat - 2]]];

    return layer;
}

async function openToc(page) {
    await page.locator('button.ms-drawer-menu-button:has(.glyphicon-1-layer)').click();
    await moveAwayFromTooltips(page);
}

/** Opens the annotations editor on an annotations layer of the TOC. */
async function editAnnotations(page, title) {
    await openToc(page);
    await page.locator('.ms-node-layer').filter({ hasText: title }).click();
    await moveAwayFromTooltips(page);
    await page.locator('button.toc-toolbar-button:has(.glyphicon-pencil)').click();
    await expect(page.getByRole('button', { name: /Geometries/ })).toBeVisible({ timeout: 15000 });
}

/** Applies the edited annotations, closes the editor, then saves the map. */
async function applyAndSave(page) {
    await page.locator('[class*="annotation"] button:has(.glyphicon-download)').first().click();
    // Applying keeps the editor open.
    await page.locator('[class*="annotation"] button:has(.glyphicon-1-close)').first().click();
    const discard = page.getByRole('dialog').getByRole('button', { name: /^(Close|Yes|Confirm)$/ });
    if (await discard.isVisible().catch(() => false)) {
        await discard.click();
    }
    await expect(page.getByRole('button', { name: /Geometries/ })).toHaveCount(0, { timeout: 15000 });
    await page.locator('.ms-brand-navbar button:has(.glyphicon-floppy-disk)').first().click();
    await expect(page.getByText('Saved successfully')).toBeVisible({ timeout: 20000 });
}

async function savedAnnotations(api, mapId) {
    const data = await (await api.context.get(`data/${mapId}`)).json();

    return data.map.layers.filter((layer) => String(layer.id).startsWith('annotations:'));
}

/** Point in the map area at an offset from the centre of the viewport. */
async function mapPoint(page, dx, dy) {
    const box = await page.locator('.ol-viewport').boundingBox();

    return [box.x + box.width / 2 + dx, box.y + box.height / 2 + dy];
}

export { squareAnnotation, openToc, editAnnotations, applyAndSave, savedAnnotations, mapPoint };
