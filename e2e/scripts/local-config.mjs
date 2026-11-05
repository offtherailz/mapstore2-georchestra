// Writes the localConfig.json used by the tests: the one of the geOrchestra datadir with
// the local GeoServer as catalog service, as the MapStore geoserver profile does.
//   node scripts/local-config.mjs <datadir localConfig.json> <output>
import fs from 'node:fs';

const [, , input, output] = process.argv;
const config = JSON.parse(fs.readFileSync(input, 'utf8'));
const GS = 'http://localhost:8082/geoserver';
const services = {
    local_geoserver_wms: { url: `${GS}/wms`, type: 'wms', title: 'Local GeoServer WMS', autoload: true },
    local_geoserver_wfs: { url: `${GS}/wfs`, type: 'wfs', title: 'Local GeoServer WFS', autoload: false },
    local_geoserver_csw: { url: `${GS}/csw`, type: 'csw', title: 'Local GeoServer CSW', autoload: false }
};
const catalog = config.initialState?.defaultState?.catalog?.default;
if (!catalog) {
    throw new Error('initialState.defaultState.catalog.default not found');
}
catalog.services = { ...services, ...catalog.services };
catalog.selectedService = 'local_geoserver_wms';
const editor = (config.plugins.dashboard ?? []).find((p) => p?.name === 'DashboardEditor');
if (editor) {
    editor.cfg = {
        ...editor.cfg,
        services: {
            'Local GeoServer WFS': { url: `${GS}/wfs`, type: 'wfs', title: 'Local GeoServer WFS' },
            'Local GeoServer WMS': { url: `${GS}/wms`, type: 'wms', title: 'Local GeoServer WMS' },
            'Local GeoServer CSW': { url: `${GS}/csw`, type: 'csw', title: 'Local GeoServer CSW' },
            ...editor.cfg?.services
        },
        selectedService: 'Local GeoServer WFS'
    };
}
fs.writeFileSync(output, JSON.stringify(config, null, 2));
console.log(`written ${output}`);
