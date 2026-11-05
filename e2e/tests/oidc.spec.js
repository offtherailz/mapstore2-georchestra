import { test, expect, describeIfFeature, fromScenario } from './fixtures.js';
import { getIdentity } from './config.js';
import { openAppTarget } from './helpers/navigation.js';
import { logout } from './helpers/auth.js';
import { routeLocalConfig } from './helpers/localConfig.js';

const ACCOUNT_MENU = 'button.dropdown-toggle.btn-success';

/**
 * Signs in with the Keycloak button of the login dialog: MapStore redirects to the login
 * page of Keycloak, which redirects back once the credentials are accepted.
 */
async function keycloakLogin(page, { username, password }) {
    // OpenID providers hide the account info unless their configuration asks for it.
    await routeLocalConfig(page, (config) => ({
        ...config,
        authenticationProviders: config.authenticationProviders.map((provider) => provider.type === 'openID'
            ? { ...provider, showAccountInfo: true }
            : provider)
    }));
    await openAppTarget(page, '#/');
    await page.locator('#mapstore-login-menu').click();
    await page.getByRole('menuitem', { name: 'Login' }).click();
    await page.getByRole('button', { name: 'Keycloak' }).click();
    await page.locator('#username').fill(username);
    await page.locator('#password').fill(password);
    await page.locator('#kc-login').click();
    await expect(page.locator(ACCOUNT_MENU)).toBeVisible({ timeout: 30000 });
}

/** Role shown by the user details dialog of the account menu. */
async function accountRole(page) {
    await page.locator(ACCOUNT_MENU).click();
    await page.getByRole('menuitem', { name: 'Account Info' }).click();
    const details = page.locator('.ms-user-details-table');
    await expect(details).toBeVisible();
    const role = await details.getByText('Role').locator('xpath=ancestor::*[contains(@class,"row")][1]').innerText();
    await page.getByRole('dialog').filter({ hasText: 'User Details' }).getByRole('button').first().click();

    return role;
}

describeIfFeature('oidc', 'OpenID login', () => {
    test('A Keycloak administrator signs in and out', fromScenario('Authentication — Login/logout as Keycloak user with admin credential'), async({ page }) => {
        const identity = getIdentity('oidcAdmin');
        test.skip(!identity, 'Requires an oidcAdmin identity');

        await keycloakLogin(page, identity);
        await page.locator(ACCOUNT_MENU).click();
        for (const manager of ['Manage Accounts', 'Manage Groups', 'Manage Tags', 'Manage IP Ranges']) {
            await expect(page.locator('.dropdown-menu li').filter({ hasText: manager }).first()).toBeVisible();
        }
        await page.keyboard.press('Escape');
        expect(await accountRole(page)).toMatch(/Admin/);
        await logout(page);
        await expect(page.locator(ACCOUNT_MENU)).toHaveCount(0);
    });

    test('A Keycloak user signs in and out', fromScenario('Authentication — Login/logout as Keycloak user'), async({ page }) => {
        const identity = getIdentity('oidcUser');
        test.skip(!identity, 'Requires an oidcUser identity');

        await keycloakLogin(page, identity);
        await page.locator(ACCOUNT_MENU).click();
        await expect(page.locator('.dropdown-menu li').filter({ hasText: 'Manage Accounts' })).toHaveCount(0);
        await page.keyboard.press('Escape');
        expect(await accountRole(page)).toMatch(/User/);
        await logout(page);
        await expect(page.locator(ACCOUNT_MENU)).toHaveCount(0);
    });
});
