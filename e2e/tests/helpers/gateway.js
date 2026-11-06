/**
 * Sign in through the geOrchestra gateway, for E2E_AUTH_MODE=gateway.
 *
 * The gateway login is a plain form (username, password) posted to /login; the session is
 * kept in a cookie. The session of each user is created once and saved as a Playwright
 * storage state, shared by the browser pages and by the API clients of the tests.
 *
 * Environment:
 *   E2E_AUTH_MODE=gateway   use the gateway login (default: stub, see gateway-stub.mjs)
 *   E2E_LOGIN_URL           login form, default <origin of BASE_URL>/login
 *   E2E_LOGOUT_URL          default <origin of BASE_URL>/logout
 *   MS_USER / MS_PASSWORD, MS_USER_STANDARD / MS_PASSWORD_STANDARD  gateway users
 */
import fs from 'node:fs';
import path from 'node:path';
import { request } from '@playwright/test';
import { config } from '../config.js';

const STATE_DIR = path.join(process.cwd(), 'reports', '.auth');

function isGatewayMode() {
    return (process.env.E2E_AUTH_MODE ?? 'stub') === 'gateway';
}

function origin() {
    return new URL(config.baseURL).origin;
}

function loginUrl() {
    return process.env.E2E_LOGIN_URL ?? `${origin()}/login`;
}

function logoutUrl() {
    return process.env.E2E_LOGOUT_URL ?? `${origin()}/logout`;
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
        throw new Error(`[e2e] no password for '${username}': set it in the environment (see .env.example)`);
    }
    const context = await request.newContext({ ignoreHTTPSErrors: true });
    try {
        await context.post(loginUrl(), { form: { username, password }, maxRedirects: 5 });
        const check = await context.get(`${config.baseURL}rest/geostore/users/user/details`, {
            headers: { Accept: 'application/json' }
        });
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

/** Removes the saved sessions, so the next run signs in again. */
function clearGatewayStates() {
    fs.rmSync(STATE_DIR, { recursive: true, force: true });
}

export { isGatewayMode, gatewayState, clearGatewayStates, loginUrl, logoutUrl };
