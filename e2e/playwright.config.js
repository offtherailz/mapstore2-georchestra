import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// The runner reads the environment when its modules are loaded: the environment file and
// the geOrchestra adapter have to be chosen before.
process.env.E2E_ENV_FILE = process.env.E2E_ENV_FILE ?? path.join(__dirname, `.env.${process.env.E2E_ENV ?? 'local'}`);
process.env.E2E_ADAPTER = process.env.E2E_ADAPTER ?? path.join(__dirname, 'adapter.mjs');
// In MapStore #/ is the home page. In geOrchestra #/ opens the default map and the home
// page is #/home.
process.env.E2E_HOME_HASH = process.env.E2E_HOME_HASH ?? '#/home';
// The geOrchestra header takes 88 px above the MapStore top bar: a window that much taller
// gives the map the size the suites expect (1280x638 px, MapStore in a 1280x720 window).
process.env.E2E_VIEWPORT = process.env.E2E_VIEWPORT ?? '1280x808';

const { default: runner } = await import('@mapstore/e2e-test-runner/playwright.config.js');

export default runner;
