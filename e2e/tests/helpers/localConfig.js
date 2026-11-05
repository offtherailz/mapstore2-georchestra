/**
 * Serves `configs/localConfig.json` changed by `patch` to the pages loaded after the call,
 * as a deployment that edits its local configuration would.
 *
 * @param {import('@playwright/test').Page} page
 * @param {(config: object) => object} patch receives the served configuration, returns the new one
 */
async function routeLocalConfig(page, patch) {
    await page.route('**/configs/localConfig.json*', async(route) => {
        const response = await route.fetch();

        await route.fulfill({ response, json: patch(await response.json()) });
    });
}

/**
 * Adds `cfg` to the plugin named `name` in every plugin list of the configuration.
 * Plugins listed by name only become objects.
 *
 * @param {object} config localConfig.json content
 * @param {string} name plugin name, e.g. `Login`
 * @param {object} cfg plugin configuration merged into the existing one
 * @returns {object} the patched configuration
 */
function withPluginCfg(config, name, cfg) {
    const patchEntry = (entry) => {
        const plugin = typeof entry === 'string' ? { name: entry } : entry;

        return plugin?.name === name ? { ...plugin, cfg: { ...plugin.cfg, ...cfg } } : entry;
    };
    const plugins = Object.fromEntries(Object.entries(config.plugins ?? {})
        .map(([mode, list]) => [mode, Array.isArray(list) ? list.map(patchEntry) : list]));

    return { ...config, plugins };
}

export { routeLocalConfig, withPluginCfg };
