/**
 * geOrchestra adapter of the MapStore E2E runner (E2E_ADAPTER).
 *
 * In geOrchestra the gateway authenticates the user and forwards the identity to MapStore
 * with the sec-username / sec-roles headers, so the suites do not use the MapStore login
 * form. Two modes, chosen with E2E_AUTH_MODE:
 *
 * - `stub` (default): the tests run behind gateway-stub.mjs, which plays the gateway. The
 *   browser sends the x-e2e-user header and the stub turns it into the gateway headers.
 *   Browsers drop request headers whose name starts with "Sec-", so the tests cannot send
 *   them directly.
 * - `gateway`: the real gateway (e.g. a development instance). The login form creates a
 *   session for each user, saved once per run in reports/.auth/ and used by the browser
 *   pages and by the API clients.
 *
 * Environment of the gateway mode:
 *   E2E_LOGIN_URL    login form, default <origin of BASE_URL>/login
 *   E2E_LOGOUT_URL   default <origin of BASE_URL>/logout
 *   MS_USER / MS_PASSWORD, MS_USER_STANDARD / MS_PASSWORD_STANDARD   gateway users
 */

import fs from 'node:fs';
import path from 'node:path';
import { expect, request } from '@playwright/test';
import { config } from '@mapstore/e2e-test-runner/tests/config.js';
import { openAppTarget } from '@mapstore/e2e-test-runner/tests/helpers/navigation.js';

const STATE_DIR = path.join(process.cwd(), 'reports', '.auth');
const DETAILS_URL = `${config.baseURL}rest/geostore/users/user/details`;

const identities = new WeakMap();
const routed = new WeakSet();

function isGatewayMode() {
    return (process.env.E2E_AUTH_MODE ?? 'stub') === 'gateway';
}

function gatewayUrl(name) {
    return process.env[`E2E_${name.toUpperCase()}_URL`] ?? `${new URL(config.baseURL).origin}/${name}`;
}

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

/** Password of a configured user; the gateway mode has no default passwords. */
function passwordOf(username) {
    if (username === config.adminUser) {
        return config.adminPassword;
    }
    if (username === process.env.MS_USER_STANDARD) {
        return process.env.MS_PASSWORD_STANDARD ?? '';
    }
    const identity = Object.values(JSON.parse(process.env.E2E_IDENTITIES_JSON || '{}'))
        .find((entry) => entry?.username === username);

    return identity?.password ?? '';
}

/**
 * Signs `username` in through the gateway form and returns the path of its storage state.
 * The state is created once per run and reused.
 */
async function gatewayState(username = config.adminUser, password = passwordOf(username)) {
    const file = path.join(STATE_DIR, `${username}.json`);

    if (fs.existsSync(file)) {
        return file;
    }
    if (!password) {
        throw new Error(`[e2e] no password for '${username}': set it in the environment (see .env.gateway.example)`);
    }
    const context = await request.newContext({ ignoreHTTPSErrors: true });

    try {
        await context.post(gatewayUrl('login'), { form: { username, password }, maxRedirects: 5 });
        const check = await context.get(DETAILS_URL, { headers: { Accept: 'application/json' } });

        if (!check.ok()) {
            throw new Error(`[e2e] gateway login of '${username}' failed (users/user/details answered ${check.status()})`);
        }
        fs.mkdirSync(STATE_DIR, { recursive: true });
        await context.storageState({ path: file });

        return file;
    } finally {
        await context.dispose();
    }
}

/**
 * Sends x-e2e-user with every request of the browser context to MapStore, until the
 * identity is cleared. The identity belongs to the context, as a session cookie does, so
 * the pages a test opens next to the first one are the same user.
 */
async function setIdentity(page, identity) {
    const context = page.context();
    const origin = new URL(config.baseURL).origin;

    if (!routed.has(context)) {
        routed.add(context);
        await context.route((url) => url.origin === origin, (route) => {
            const value = identities.get(context);
            const headers = { ...route.request().headers() };

            if (value) {
                headers['x-e2e-user'] = value;
            }

            return route.continue({ headers });
        });
    }
    identities.set(context, identity);
}

async function isSignedIn(page) {
    const value = identities.get(page.context());

    if (!isGatewayMode() && !value) {
        return false;
    }
    const response = await page.request.get(DETAILS_URL, {
        headers: { Accept: 'application/json', ...(isGatewayMode() ? {} : { 'x-e2e-user': value }) }
    });

    return response.ok();
}

/**
 * Waits until the home page has loaded its resources: a navigation started earlier
 * would cancel the load of the next page (e.g. the map of #/viewer/<id>).
 */
async function openHome(page, { reload = false } = {}) {
    if (reload) {
        // A change of hash alone would keep the user MapStore read when the page was loaded.
        await page.goto('about:blank');
    }
    await openAppTarget(page, '#/');
    await expect(page.getByRole('button', { name: 'Order by' })).toBeVisible({ timeout: 30000 });
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
}

async function login(page, username = config.adminUser) {
    if (isGatewayMode()) {
        const state = JSON.parse(fs.readFileSync(await gatewayState(username), 'utf8'));

        await page.context().clearCookies();
        await page.context().addCookies(state.cookies);
        identities.set(page.context(), username);
    } else {
        await setIdentity(page, identityFor(username));
    }
    await expect.poll(() => isSignedIn(page), { timeout: 15000 }).toBe(true);
    await openHome(page, { reload: true });
}

async function logout(page) {
    if (isGatewayMode()) {
        await page.goto(gatewayUrl('logout'));
        await page.context().clearCookies();
        identities.set(page.context(), null);
    } else {
        await setIdentity(page, null);
        // the user MapStore keeps in the browser would still look signed in
        await page.evaluate(() => {
            Object.keys(window.localStorage).filter((key) => /persist(ence)?\.security$/.test(key))
                .forEach((key) => window.localStorage.removeItem(key));
        }).catch(() => {});
    }
    await openHome(page, { reload: true });
}

/**
 * Signs in unless the browser context already has a user. The home page is loaded anew: a
 * change of hash while the application is still loading (e.g. right after a reload) is
 * lost, and the page would stay where it was.
 */
async function ensureSignedIn(page) {
    if (!identities.get(page.context())) {
        await login(page);
    } else {
        await openHome(page, { reload: true });
    }
}

/**
 * A visitor without access is sent to the login of the gateway: on LOGIN_REQUIRED the
 * application loads `<MapStore path>?login` (js/epics/login.js), which the gateway turns
 * into its login page.
 */
async function expectLoginRequired(page, open) {
    const loginPath = new URL(config.baseURL).pathname;
    const redirected = page.waitForRequest((request) => {
        const url = new URL(request.url());

        return request.isNavigationRequest() && url.pathname === loginPath && url.searchParams.has('login');
    }, { timeout: 20000 });
    await open();
    await redirected;
}

/** The API clients carry the identity like the browser: gateway session or stub header. */
async function apiContextOptions({ username, password }) {
    if (isGatewayMode()) {
        return { storageState: await gatewayState(username, password || undefined), ignoreHTTPSErrors: true };
    }

    return { extraHTTPHeaders: { 'x-e2e-user': username === config.adminUser ? 'admin' : `${username}|ROLE_USER` } };
}

/** Gateway sessions are created again at every run. */
function beforeSetup() {
    fs.rmSync(STATE_DIR, { recursive: true, force: true });
}

/**
 * What the geOrchestra build or its datadir leaves out of MapStore (see `unsupported` in
 * tests/adapter.js of the runner):
 * - users and groups belong to the geOrchestra console and its LDAP directory;
 * - signing in is done by the gateway, and the geOrchestra Login plugin replaces the
 *   MapStore account menu;
 * - the language follows the browser, with no selector;
 * - the About, Footer and Map Views plugins are not configured (or not built);
 * - the datadir hides the properties panel to anonymous visitors (ResourceDetails
 *   `disablePluginIf`) and the area filter of the dashboard widgets (QueryPanel
 *   `hideSpatialFilter`).
 */
const unsupported = [
    'accounts',
    'loginForm',
    'accountMenu',
    'languageSelector',
    'about',
    'productFooter',
    'mapViews',
    'anonymousDetails',
    'dashboardSpatialFilter'
];

export { login, logout, ensureSignedIn, expectLoginRequired, apiContextOptions, beforeSetup, unsupported };
