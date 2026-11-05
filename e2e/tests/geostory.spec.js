import { test, expect, fromScenario } from './fixtures.js';
import { login } from './helpers/auth.js';
import { openAppTarget } from './helpers/navigation.js';
import { openGeostory, enterEditMode, addSection, saveGeostory } from './helpers/geostory.js';

/**
 * Replaces the text of a content editor of the story. A new section mounts its editor
 * again right after it appears, losing what was typed: the text is typed again until the
 * editor holds it.
 */
async function writeContent(page, editor, text) {
    await expect(async() => {
        await editor.click({ timeout: 2000 });
        await page.keyboard.press('ControlOrMeta+a');
        await editor.pressSequentially(text, { delay: 20 });
        await expect(editor).toContainText(text, { timeout: 2000 });
    }).toPass({ timeout: 30000 });
}

test.describe('GeoStory', () => {
    test.beforeEach(async({ page }) => {
        await login(page);
    });

    test('Saved geostory opens on its empty state', async({ page, data }) => {
        const story = await data.geostory();

        await openGeostory(page, story.id);

        await expect(page.getByText(story.name)).toBeVisible();
        await expect(page.getByText('This story is empty')).toBeVisible();
    });

    test('Title section can be added and survives a reload', async({ page, data }) => {
        const story = await data.geostory();
        const sectionTitle = 'E2E story section';

        await openGeostory(page, story.id);
        await enterEditMode(page);

        await test.step('Add a title section and write into it', async() => {
            await addSection(page, 'title');

            await writeContent(page, page.locator('[contenteditable="true"]').first(), sectionTitle);
        });

        await test.step('Save the story and reload it', async() => {
            await saveGeostory(page);
            await openGeostory(page, story.id);
            await expect(page.getByText(sectionTitle)).toBeVisible({ timeout: 20000 });
        });
    });

    test('Admin can create and delete a geostory from the homepage', fromScenario('GeoStory/CreateDelete — Create a GeoStory', 'GeoStory/CreateDelete — Delete a GeoStory'), async({ page, api, data }) => {
        const storyName = data.name('geostory');

        await test.step('Create a geostory', async() => {
            await page.getByRole('button', { name: 'Add Resource' }).click();
            await page.getByRole('menuitem', { name: 'Create geostory' }).click();
            await expect(page.locator('.ms-brand-navbar')).toBeVisible({ timeout: 30000 });
        });

        await test.step('Save it under a unique name', async() => {
            await page.locator('.ms-brand-navbar button:has(.glyphicon-floppy-open), '
                + '.ms-brand-navbar button:has(.glyphicon-floppy-disk)').first().click();
            await page.getByRole('textbox').fill(storyName);
            await page.getByRole('button', { name: /^(create|save)$/i }).click();
            await expect(page).toHaveURL(/#\/geostory\/\d+/, { timeout: 20000 });
        });

        await test.step('Adopt the story, so it is removed even if a later step fails', async() => {
            const [resource] = await api.findResources('GEOSTORY', storyName);
            expect(resource, `geostory ${storyName} not found through the API`).toBeTruthy();
            data.track({ id: resource.id, name: storyName, category: 'GEOSTORY' });
        });

        await test.step('It shows on the homepage and can be deleted', async() => {
            await openAppTarget(page, '#/');
            const card = page.locator('.ms-resource-card').filter({ hasText: storyName });
            await expect(card).toBeVisible({ timeout: 15000 });
            await card.locator('.glyphicon-option-vertical').click();
            await page.getByRole('menuitem', { name: 'Delete' }).click();
            await page.getByRole('button', { name: 'Delete' }).click();
            await expect(page.locator('.ms-resource-card').filter({ hasText: storyName })).toHaveCount(0);
        });
    });

    test('Paragraph section can be added', async({ page, data }) => {
        const story = await data.geostory();

        await openGeostory(page, story.id);
        await enterEditMode(page);
        await addSection(page, 'paragraph');

        await expect(page.getByText('Paragraph Section')).toBeVisible({ timeout: 15000 });
        await expect(page.getByText('Insert text here...')).toBeVisible();
    });

    test('Title and paragraph sections are kept when the story is reopened', async({ page, data }) => {
        const story = await data.geostory();
        const titleText = 'E2E story title';
        const paragraphText = 'E2E story paragraph';

        await openGeostory(page, story.id);
        await enterEditMode(page);

        await test.step('Write a title section', async() => {
            await addSection(page, 'title');
            await writeContent(page, page.locator('[contenteditable="true"]').first(), titleText);
        });

        await test.step('Write a paragraph section', async() => {
            await addSection(page, 'paragraph');
            await expect(page.getByText('Insert text here...')).toBeVisible({ timeout: 15000 });
            await writeContent(page, page.locator('[contenteditable="true"]').last(), paragraphText);
        });

        await test.step('Save, reopen and find both texts', async() => {
            await saveGeostory(page);
            await openGeostory(page, story.id);
            await expect(page.getByText(titleText)).toBeVisible({ timeout: 20000 });
            await expect(page.getByText(paragraphText)).toBeVisible({ timeout: 20000 });
        });
    });

    test('Section content can be removed', async({ page, api, data }) => {
        const story = await data.geostory();

        await openGeostory(page, story.id);
        await enterEditMode(page);
        await addSection(page, 'title');
        await expect(page.getByText('Title Section')).toBeVisible({ timeout: 15000 });

        // Control: saved before the removal, the story holds the section.
        await saveGeostory(page);
        expect((await api.getData(story.id)).sections).toHaveLength(1);

        await test.step('Remove the content of the section and confirm', async() => {
            await expect(page.locator('[contenteditable="true"]')).toHaveCount(1);

            // The section toolbar sits at the right edge of the content. A title section holds
            // a single content: removing it leaves no section in the story.
            await page.getByText('Title Section').hover();
            await page.locator('button.square-button.no-border:has(.glyphicon-trash)').first().click();
            await expect(page.getByText('Do you want to remove this content from the story?')).toBeVisible();
            await page.getByRole('button', { name: 'Yes' }).click();

            await expect(page.locator('[contenteditable="true"]')).toHaveCount(0, { timeout: 15000 });
        });

        await test.step('The saved story has no section left', async() => {
            await saveGeostory(page);
            const saved = await api.getData(story.id);
            expect(saved.sections ?? []).toHaveLength(0);
        });
    });
});
