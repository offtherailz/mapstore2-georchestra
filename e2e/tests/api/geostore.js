/**
 * Minimal GeoStore REST client used by the E2E fixtures.
 *
 * Test data is created and removed through the API rather than the UI: setup stays
 * fast, and teardown still works when the UI step under test has failed. Specs that
 * validate a UI flow assert through the UI and clean up through this client.
 */

import { request } from '@playwright/test';
import { config } from '../config.js';
import { isGatewayMode, gatewayState } from '../helpers/gateway.js';

/** Resource categories handled by the homepage. */
const CATEGORIES = ['MAP', 'DASHBOARD', 'GEOSTORY', 'CONTEXT'];

/** Categories of the resources linked from the homepage ones (thumbnail, details, permalink, template). */
const SUPPORT_CATEGORIES = ['THUMBNAIL', 'DETAILS', 'PERMALINK', 'TEMPLATE'];

/** Prefix every fixture name carries, so leftovers are always identifiable. */
const FIXTURE_PREFIX = 'E2E_';

function restBaseUrl(baseURL = config.baseURL) {
    const base = baseURL.endsWith('/') ? baseURL : `${baseURL}/`;

    return `${base}rest/geostore/`;
}

function basicAuth(username, password) {
    return `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
}

/** GeoStore wraps lists differently per endpoint; normalize to a plain array. */
function toArray(value) {
    if (!value) {
        return [];
    }

    return Array.isArray(value) ? value : [value];
}

/**
 * @param {object} body
 * @param {string|string[]} itemKeys key of the items in the list wrapper; several when
 * GeoStore versions name it differently (UserGroup / Group)
 */
function extractList(body, itemKeys) {
    if (!body || typeof body !== 'object') {
        return [];
    }

    if (Array.isArray(body.results)) {
        return body.results;
    }

    if (body.results && typeof body.results === 'object') {
        return [body.results];
    }

    for (const itemKey of toArray(itemKeys)) {
        const wrapper = Object.values(body).find((value) => value && typeof value === 'object' && value[itemKey]);

        if (wrapper) {
            return toArray(wrapper[itemKey]);
        }
    }

    return [];
}

function uniqueName(bundle, label) {
    const suffix = Math.random().toString(36).slice(2, 8);

    return `${FIXTURE_PREFIX}${bundle}_${label}_${suffix}`;
}

/**
 * Builds an authenticated GeoStore client.
 *
 * @param {object} [options]
 * @param {string} [options.username] defaults to the configured administrator
 * @param {string} [options.password]
 * @param {string} [options.baseURL] defaults to the configured MapStore base URL
 */
async function createGeoStoreClient({ username, password, baseURL } = {}) {
    const user = username ?? config.adminUser;
    const secret = password ?? config.adminPassword;

    // Accept is set per request, not on the context: GeoStore answers the id of a
    // created resource as text/plain and rejects a JSON-only Accept with 406.
    // geOrchestra: the identity goes through the gateway, real (session of the login form)
    // or the stub (x-e2e-user header), see helpers/auth.js
    const context = isGatewayMode()
        ? await request.newContext({ baseURL: restBaseUrl(baseURL), storageState: await gatewayState(user, secret), ignoreHTTPSErrors: true })
        : await request.newContext({
            baseURL: restBaseUrl(baseURL),
            extraHTTPHeaders: { 'x-e2e-user': user === config.adminUser ? 'admin' : `${user}|ROLE_USER` }
        });

    async function expectOk(response, action) {
        if (!response.ok()) {
            throw new Error(`GeoStore ${action} failed: ${response.status()} ${await response.text()}`);
        }

        return response;
    }

    async function json(path) {
        const response = await expectOk(
            await context.get(path, { headers: { Accept: 'application/json' } }),
            `GET ${path}`
        );

        return response.json();
    }

    /** Verifies the credentials, so a wrong environment fails with a clear message. */
    async function whoAmI() {
        const details = await json('users/user/details?includeattributes=true');

        return details?.User ?? details;
    }

    // ── users ────────────────────────────────────────────────────────────────

    async function createUser({ name, password: userPassword, role = 'USER', enabled = true }) {
        const response = await expectOk(await context.post('users/', {
            data: { User: { name, newPassword: userPassword, password: userPassword, role, enabled } }
        }), `create user ${name}`);

        return { id: Number(await response.text()), name, password: userPassword, role };
    }

    /**
     * @param {number} id
     * @returns {Promise<object>} the user, with its attributes and groups as arrays
     */
    async function getUser(id) {
        const body = await json(`users/user/${id}?includeattributes=true`);
        const found = body?.User ?? body;

        return {
            ...found,
            attribute: toArray(found?.attribute),
            groups: toArray(found?.groups?.group ?? found?.groups)
        };
    }

    /**
     * @param {number} id
     * @param {string} newPassword
     */
    async function changePassword(id, newPassword) {
        await expectOk(await context.put(`users/user/${id}`, {
            data: { User: { id, newPassword } }
        }), `change password of user ${id}`);
    }

    async function findUsers(textSearch = FIXTURE_PREFIX) {
        // Wildcards are explicit: some GeoStore versions match the bare text exactly.
        return extractList(await json(`extjs/search/users/*${encodeURIComponent(textSearch)}*`), 'User');
    }

    async function deleteUser(id) {
        await expectOk(await context.delete(`users/user/${id}`), `delete user ${id}`);
    }

    // ── groups ───────────────────────────────────────────────────────────────

    async function createGroup({ groupName, description = 'Created by the E2E suite' }) {
        const response = await expectOk(await context.post('usergroups/', {
            data: { UserGroup: { groupName, description } }
        }), `create group ${groupName}`);

        return { id: Number(await response.text()), groupName };
    }

    async function findGroups(textSearch = FIXTURE_PREFIX) {
        return extractList(await json(`extjs/search/groups/*${encodeURIComponent(textSearch)}*`), ['UserGroup', 'Group']);
    }

    async function deleteGroup(id) {
        await expectOk(await context.delete(`usergroups/group/${id}`), `delete group ${id}`);
    }

    async function addUserToGroup(userId, groupId) {
        await expectOk(
            await context.post(`usergroups/group/${userId}/${groupId}/`),
            `add user ${userId} to group ${groupId}`
        );
    }

    // ── resources ────────────────────────────────────────────────────────────

    /**
     * @param {object} resource
     * @param {string} resource.name
     * @param {string} [resource.description]
     * @param {string} [resource.category] MAP, DASHBOARD, GEOSTORY, CONTEXT
     * @param {object|string} [resource.data] resource payload, defaults to an empty map
     */
    async function createResource({ name, description = '', category = 'MAP', data = {} }) {
        const payload = typeof data === 'string' ? data : JSON.stringify(data);
        const response = await expectOk(await context.post('resources/', {
            headers: { 'Content-Type': 'application/xml' },
            data: `<Resource><metadata></metadata><name>${name}</name><description>${description}</description>`
                + `<category><name>${category}</name></category>`
                + `<store><data><![CDATA[${payload}]]></data></store></Resource>`
        }), `create ${category} ${name}`);

        return { id: Number(await response.text()), name, category };
    }

    /** Returns the stored data of a resource, parsed as JSON. */
    async function getData(id) {
        // The data endpoint answers with the stored payload, whatever its type.
        const response = await expectOk(await context.get(`data/${id}`), `GET data/${id}`);

        return JSON.parse(await response.text());
    }

    async function findResources(category, textSearch = FIXTURE_PREFIX) {
        const path = `extjs/search/category/${category}/*${encodeURIComponent(textSearch)}*/thumbnail,details,featured`;
        const response = await context.get(path, { headers: { Accept: 'application/json' } });

        // A category with no resources answers 404 on some GeoStore versions.
        if (response.status() === 404) {
            return [];
        }

        await expectOk(response, `search ${category}`);

        return extractList(await response.json(), 'Resource');
    }

    /**
     * @param {number} id resource id
     * @param {string} name
     * @param {string} value
     */
    async function setAttribute(id, name, value) {
        await expectOk(await context.put(`resources/resource/${id}/attributes/`, {
            data: { restAttribute: { name, value } }
        }), `set attribute ${name} of resource ${id}`);
    }

    async function getGroupByName(groupName) {
        // geOrchestra: with the LDAP group DAO, usergroups/group/name/<name> answers 500
        // (also in 2025.02). The groups of the signed in user carry the same ids.
        const details = await json('users/user/details');
        const groups = [details?.User?.groups?.group ?? []].flat();
        const group = groups.find((g) => g.groupName === groupName);
        if (group) {
            return group;
        }
        const body = await json(`usergroups/group/name/${encodeURIComponent(groupName)}`);

        return body?.UserGroup ?? body;
    }

    /**
     * Replaces the permissions of a resource.
     *
     * @param {number} id resource id
     * @param {object} [options]
     * @param {boolean} [options.everyone] readable by every visitor, anonymous included
     */
    async function setPermissions(id, { everyone = false } = {}) {
        const owner = await whoAmI();
        const rules = [
            `<SecurityRule><canRead>true</canRead><canWrite>true</canWrite><user><id>${owner.id}</id><name>${owner.name}</name></user></SecurityRule>`
        ];

        if (everyone) {
            const group = await getGroupByName('everyone');
            rules.push(`<SecurityRule><canRead>true</canRead><canWrite>false</canWrite><group><id>${group.id}</id><groupName>everyone</groupName></group></SecurityRule>`);
        }

        await expectOk(await context.post(`resources/resource/${id}/permissions`, {
            headers: { 'Content-Type': 'application/xml' },
            data: `<SecurityRuleList>${rules.join('')}</SecurityRuleList>`
        }), `set permissions of resource ${id}`);
    }

    // ── tags ─────────────────────────────────────────────────────────────────

    /**
     * @param {object} tag
     * @param {string} tag.name
     * @param {string} [tag.description]
     * @param {string} [tag.color]
     */
    async function createTag({ name, description = 'Created by the E2E suite', color = '#3a7bd5' }) {
        const response = await expectOk(await context.post('resources/tag', {
            headers: { 'Content-Type': 'application/xml' },
            data: `<Tag><name><![CDATA[${name}]]></name><description><![CDATA[${description}]]></description><color>${color}</color></Tag>`
        }), `create tag ${name}`);

        return { id: Number(await response.text()), name };
    }

    async function findTags(nameLike = FIXTURE_PREFIX) {
        const response = await context.get('resources/tag', {
            headers: { Accept: 'application/json' },
            params: { nameLike: `%${nameLike}%` }
        });

        await expectOk(response, 'list tags');

        return extractList(await response.json(), 'Tag');
    }

    async function deleteTag(id) {
        const response = await context.delete(`resources/tag/${id}`);

        if (response.status() !== 404) {
            await expectOk(response, `delete tag ${id}`);
        }
    }

    async function tagResource(tagId, resourceId) {
        await expectOk(
            await context.post(`resources/tag/${tagId}/resource/${resourceId}`),
            `tag resource ${resourceId} with ${tagId}`
        );
    }

    // ── IP ranges ────────────────────────────────────────────────────────────

    /** @returns {Promise<object[]>} every IP range of the instance */
    async function listIPRanges() {
        return extractList(await json('ipranges/'), 'IPRange');
    }

    async function deleteIPRange(id) {
        const response = await context.delete(`ipranges/${id}`);

        if (response.status() !== 404) {
            await expectOk(response, `delete IP range ${id}`);
        }
    }

    async function deleteResource(id) {
        const response = await context.delete(`resources/resource/${id}`);

        // Already gone is a success for teardown purposes.
        if (response.status() !== 404) {
            await expectOk(response, `delete resource ${id}`);
        }
    }

    // ── teardown ─────────────────────────────────────────────────────────────

    /**
     * Removes every leftover fixture. Runs in globalSetup so a run that follows a
     * crashed one still starts from a clean instance.
     *
     * @returns {Promise<{resources: number, users: number, groups: number, tags: number, ipRanges: number}>}
     */
    async function deleteFixtures(prefix = FIXTURE_PREFIX) {
        const removed = { resources: 0, users: 0, groups: 0, tags: 0, ipRanges: 0 };

        for (const category of [...CATEGORIES, ...SUPPORT_CATEGORIES]) {
            const resources = await findResources(category, prefix);

            for (const resource of resources) {
                if (String(resource.name ?? '').startsWith(prefix)) {
                    await deleteResource(resource.id);
                    removed.resources += 1;
                }
            }
        }

        for (const fixtureUser of await findUsers(prefix)) {
            if (String(fixtureUser.name ?? '').startsWith(prefix)) {
                await deleteUser(fixtureUser.id);
                removed.users += 1;
            }
        }

        for (const group of await findGroups(prefix)) {
            if (String(group.groupName ?? '').startsWith(prefix)) {
                await deleteGroup(group.id);
                removed.groups += 1;
            }
        }

        // IP ranges have no name: fixtures carry the prefix in their description.
        for (const range of await listIPRanges()) {
            if (String(range.description ?? '').startsWith(prefix)) {
                await deleteIPRange(range.id);
                removed.ipRanges += 1;
            }
        }

        for (const tag of await findTags(prefix)) {
            if (String(tag.name ?? '').startsWith(prefix)) {
                await deleteTag(tag.id);
                removed.tags += 1;
            }
        }

        return removed;
    }

    async function dispose() {
        await context.dispose();
    }

    return {
        context,
        whoAmI,
        createUser,
        getUser,
        changePassword,
        findUsers,
        deleteUser,
        createGroup,
        findGroups,
        deleteGroup,
        addUserToGroup,
        createResource,
        getData,
        findResources,
        deleteResource,
        setAttribute,
        getGroupByName,
        setPermissions,
        createTag,
        findTags,
        deleteTag,
        tagResource,
        listIPRanges,
        deleteIPRange,
        deleteFixtures,
        dispose
    };
}

export { CATEGORIES, FIXTURE_PREFIX, createGeoStoreClient, uniqueName };
