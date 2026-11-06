/**
 * geOrchestra authentication adapter.
 *
 * In geOrchestra the gateway authenticates the user and forwards the identity to MapStore
 * with the sec-username / sec-roles headers. The tests run behind gateway-stub.mjs, which
 * plays the gateway: the browser sends the x-e2e-user header and the stub turns it into
 * the gateway headers. Browsers drop request headers whose name starts with "Sec-", so the
 * tests cannot send them directly.
 *
 * Signing in means sending x-e2e-user on every request to the MapStore origin and
 * reloading; signing out means removing it. The exported functions keep the signatures of
 * the MapStore helpers, so the specs are unchanged.
 *
 * With E2E_AUTH_MODE=gateway the tests use the real gateway instead (e.g. a development
 * instance): signing in loads the session cookies created by the gateway login form, see
 * gateway.js.
 */
import { expect } from '@playwright/test';
import fs from 'node:fs';
import { config } from '../config.js';
import { openAppTarget } from './navigation.js';
import { isGatewayMode, gatewayState, logoutUrl } from './gateway.js';

const identities = new WeakMap();
const routed = new WeakSet();

/** Value of x-e2e-user for a username: admin, user, or `name|ROLE_A;ROLE_B`. */
function identityFor(username = config.adminUser) {
    if (username === config.adminUser) {
        return 'admin';
    }
    if (username === (process.env.MS_USER_STANDARD ?? 'testuser')) {
        return 'user';
    }
    return `${username}|ROLE_USER`;
}

async function setIdentity(page, identity) {
    const origin = new URL(config.baseURL).origin;
    if (!routed.has(page)) {
        routed.add(page);
        await page.route((url) => url.origin === origin, (route) => {
            const value = identities.get(page);
            const headers = { ...route.request().headers() };
            if (value) {
                headers['x-e2e-user'] = value;
            }
            return route.continue({ headers });
        });
    }
    identities.set(page, identity);
}

async function isSignedIn(page) {
    if (isGatewayMode()) {
        const response = await page.request.get(`${config.baseURL}rest/geostore/users/user/details`, {
            headers: { Accept: 'application/json' }
        });
        return response.ok();
    }
    const value = identities.get(page);
    if (!value) {
        return false;
    }
    const response = await page.request.get(`${config.baseURL}rest/geostore/users/user/details`, {
        headers: { Accept: 'application/json', 'x-e2e-user': value }
    });
    return response.ok();
}

/**
 * Waits until the home page has loaded its resources: a navigation started earlier
 * would cancel the load of the next page (e.g. the map of #/viewer/<id>).
 */
async function waitForHome(page) {
    await expect(page.getByRole('button', { name: 'Order by' })).toBeVisible({ timeout: 30000 });
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
}

async function login(page, username = config.adminUser) {
    if (isGatewayMode()) {
        const state = JSON.parse(fs.readFileSync(await gatewayState(username), 'utf8'));
        await page.context().clearCookies();
        await page.context().addCookies(state.cookies);
        identities.set(page, username);
        await openAppTarget(page, '#/');
        await expect.poll(() => isSignedIn(page), { timeout: 15000 }).toBe(true);
        await waitForHome(page);
        return;
    }
    await setIdentity(page, identityFor(username));
    await openAppTarget(page, '#/');
    await expect.poll(() => isSignedIn(page), { timeout: 15000 }).toBe(true);
    await waitForHome(page);
}

async function logout(page) {
    if (isGatewayMode()) {
        await page.goto(logoutUrl());
        await page.context().clearCookies();
        identities.set(page, null);
        await openAppTarget(page, '#/');
        await waitForHome(page);
        return;
    }
    await setIdentity(page, null);
    await page.evaluate(() => {
        Object.keys(window.localStorage).filter((key) => /persist(ence)?\.security$/.test(key))
            .forEach((key) => window.localStorage.removeItem(key));
    }).catch(() => {});
    await openAppTarget(page, '#/');
    await waitForHome(page);
}

async function closeLoginDialog() {}

async function ensureSignedIn(page) {
    if (!identities.get(page)) {
        await login(page);
    } else {
        await openAppTarget(page, '#/');
        await waitForHome(page);
    }
}

export { login, logout, closeLoginDialog, ensureSignedIn, isSignedIn, identityFor };
