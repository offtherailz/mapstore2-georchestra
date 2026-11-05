import { config } from '../config.js';

function normalizeBase(baseURL) {
    const base = new URL(baseURL);

    if (!base.pathname.endsWith('/')) {
        base.pathname = `${base.pathname}/`;
    }

    return base;
}

// In MapStore #/ is the home page. In geOrchestra #/ opens the default map and the home
// page is #/home, so the specs that open the home page get #/home.
const HOME_HASH = process.env.E2E_HOME_HASH ?? '#/home';

function homeTarget(target) {
    return target === '#/' || target === '#' ? HOME_HASH : target;
}

function resolveAppUrl(target, baseURL = config.baseURL) {
    const base = normalizeBase(baseURL);

    if (/^https?:\/\//i.test(target)) {
        const source = new URL(target);

        source.protocol = base.protocol;
        source.host = base.host;
        source.pathname = base.pathname;

        return source.toString();
    }

    if (target.startsWith('#') || target.startsWith('?')) {
        return new URL(homeTarget(target), base.toString()).toString();
    }

    return new URL(target, base.toString()).toString();
}

/**
 * @param {import('@playwright/test').Page} page
 * @param {string} target
 */
async function openAppTarget(page, target) {
    await page.goto(resolveAppUrl(target));
}

/**
 * Moves the pointer to an empty area of the viewport.
 *
 * MapStore renders its button tooltips as overlays that stay under the pointer after a
 * click; they intercept pointer events on the toolbar button next to them, so the next
 * click times out. Call this between two clicks on adjacent toolbar buttons.
 *
 * @param {import('@playwright/test').Page} page
 */
async function moveAwayFromTooltips(page) {
    const viewport = page.viewportSize() ?? { width: 1280, height: 720 };

    await page.mouse.move(Math.round(viewport.width / 2), Math.round(viewport.height / 2));
    await page.locator('[role="tooltip"]').first().waitFor({ state: 'hidden' }).catch(() => {});
}

export { resolveAppUrl, openAppTarget, moveAwayFromTooltips };
