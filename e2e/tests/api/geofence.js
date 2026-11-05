/**
 * Client of the GeoFence integrated in the GeoServer of the geofence profile, through the
 * GeoServer REST API, to prepare and check the rules of the Rules Manager suite.
 */

import { getServiceUrl } from '../config.js';
import { rest, authorization } from './geoserver.js';

/** Priority of the rule profiles/geofence/seed.sh adds: it allows everything. */
const BASE_RULE_PRIORITY = 9999;

async function listRules() {
    return (await rest('GET', '/geofence/rules.json')).rules;
}

/**
 * @param {object} rule GeoFence rule, e.g. `{ priority: 0, workspace: 'e2e', access: 'DENY' }`
 * @returns {Promise<number>} id of the new rule
 */
async function createRule(rule) {
    return Number(await rest('POST', '/geofence/rules', JSON.stringify({ Rule: rule })));
}

/** Removes every rule but the base one. */
async function deleteTestRules() {
    for (const { id, priority } of await listRules()) {
        if (priority !== BASE_RULE_PRIORITY) {
            await rest('DELETE', `/geofence/rules/id/${id}`);
        }
    }
}

/** Clears the cache of the access decisions of GeoFence, so new rules apply at once. */
async function invalidateCache() {
    const response = await fetch(`${getServiceUrl('geoserver')}/rest/geofence/ruleCache/invalidate`, { headers: { Authorization: authorization() } });
    if (!response.ok) {
        throw new Error(`GeoFence cache invalidation failed: ${response.status}`);
    }
}

async function createUser(userName, password) {
    await rest('POST', '/security/usergroup/users', JSON.stringify({ user: { userName, password, enabled: true } }));
}

async function deleteUser(userName) {
    await rest('DELETE', `/security/usergroup/user/${userName}`).catch(() => {});
}

/**
 * Names of the layers of the WMS capabilities, as anonymous or as a GeoServer user.
 *
 * @param {{user: string, password: string}} [credentials]
 */
async function wmsLayerNames(credentials) {
    const headers = credentials
        ? { Authorization: `Basic ${Buffer.from(`${credentials.user}:${credentials.password}`).toString('base64')}` }
        : {};
    const response = await fetch(`${getServiceUrl('geoserver')}/wms?service=WMS&version=1.3.0&request=GetCapabilities`, { headers });
    const capabilities = await response.text();

    return [...capabilities.matchAll(/<Name>([^<]+)<\/Name>/g)].map(([, name]) => name);
}

/** Content type of a GetMap of the fixture layer by an anonymous user: an image when allowed. */
async function anonymousGetMapType() {
    const params = 'service=WMS&version=1.1.1&request=GetMap&layers=e2e:e2e_points&styles=&srs=EPSG:4326'
        + '&bbox=8,40,15,46&width=64&height=64&format=image/png';
    const response = await fetch(`${getServiceUrl('geoserver')}/wms?${params}`);

    return response.headers.get('content-type');
}

export { BASE_RULE_PRIORITY, anonymousGetMapType, listRules, createRule, deleteTestRules, invalidateCache, createUser, deleteUser, wmsLayerNames };
