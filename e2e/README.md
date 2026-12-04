# E2E tests for mapstore2-georchestra

The MapStore Playwright suites, run against mapstore2-georchestra, to check a release
against the functional test plan (CucumberStudio "MS - Functional test").

The suites are the ones of the MapStore E2E test runner (`utility/e2e-test-runner` of
MapStore2), copied into `.mapstore-runner` at the commit of `RUNNER_REF` and run unchanged.
What geOrchestra does differently is in three places:

- `adapter.mjs` (the `E2E_ADAPTER` of the runner): signing in sends the identity to the
  gateway stub, or uses the gateway login form, instead of the MapStore login form; the API
  clients carry the same identity instead of Basic authentication; a visitor without access
  is expected to be sent to the gateway login (`?login`); `unsupported` lists what the
  geOrchestra build or datadir leaves out (accounts, MapStore login dialog and account menu,
  language selector, About, footer, Map Views, properties panel for anonymous visitors, area
  filter of the dashboard widgets), so the runner skips those tests or steps.
- `playwright.config.js`: `#/` of the specs (the MapStore home page) opens `#/home`, because
  `#/` is the default map in geOrchestra (`E2E_HOME_HASH`); the window is 1280x808
  (`E2E_VIEWPORT`), so that below the geOrchestra header the map has the size the suites
  expect.
- `package.json`: the suites of other geOrchestra components are left out of the run:
  users and groups (console and LDAP), sign in and sign out (gateway), the MapStore LDAP and
  OpenID Connect providers.

## How it works

geOrchestra authenticates users in its gateway, which forwards the identity to MapStore
with the `sec-username` and `sec-roles` headers. `gateway-stub.mjs` plays that part: it
listens on `127.0.0.1:8281`, forwards to MapStore and turns the `x-e2e-user` header sent by
the tests (`admin`, `user`, or `name|ROLE_A;ROLE_B`) into those headers. Browsers drop the
request headers whose name starts with `Sec-`, so the tests cannot send them directly.

## Stack

The `georchestra/docker` composition (database, ldap) with the MapStore image built from
this branch, a GeoServer and a PostGIS for the test data (`docker/compose.e2e.yml`).

```bash
# MapStore image from this branch
npm run compile && mvn -B package -DskipTests -pl web
cp web/target/mapstore.war docker/MapStore-local.war
docker build -t georchestra/mapstore:pr825-local .

# localConfig.json of the geOrchestra datadir, with the local GeoServer in the catalog
node e2e/scripts/local-config.mjs <datadir>/mapstore/configs/localConfig.json e2e/docker/localConfig.generated.json

# stack, from the georchestra/docker folder
export E2E_DIR=<this repo>/e2e E2E_LOCAL_CONFIG=$E2E_DIR/docker/localConfig.generated.json
docker compose -p georpr825 -f docker-compose.yml -f $E2E_DIR/docker/compose.e2e.yml \
  up -d database ldap e2e-postgis e2e-geoserver
# MapStore last, without dependencies: copy-datadir rewrites the datadir volume when it
# runs, and the localConfig.json mounted on it would be lost
docker compose -p georpr825 -f docker-compose.yml -f $E2E_DIR/docker/compose.e2e.yml \
  up -d --no-deps --force-recreate mapstore

# GeoServer test layers (e2e:*)
GEOSERVER_ADMIN_USER=admin GEOSERVER_ADMIN_PASSWORD=geoserver \
  bash e2e/docker/seed-geoserver.sh http://127.0.0.1:8082/geoserver
```

An existing database must be migrated first: see the release notes (GeoStore SQL script).

## Run

```bash
cd e2e
npm run runner                     # copies the MapStore runner at RUNNER_REF and installs it
cp .env.example .env.local
node gateway-stub.mjs &            # 127.0.0.1:8281
bash scripts/run-all.sh            # the geOrchestra selection of the suites, one worker
python3 scripts/c169-report.py <plan.md> reports/results.json reports/c169.md reports/c169.csv
```

The runner is a dependency of this package (`@mapstore/e2e-test-runner`, installed from
the copy in `.mapstore-runner`), and Playwright comes with it: this package declares no
Playwright of its own. `.npmrc` makes npm install the copy as a package instead of a
link, so that the runner and the adapter load the same Playwright.

Until the runner is published in the MapStore2 repository, `npm run runner` needs a local
copy of it:

```bash
MAPSTORE_E2E_RUNNER=/path/to/MapStore2/utility/e2e-test-runner npm run runner
```

`npm test -- --suites maps,dashboard` runs only some suites; `npm run suites` lists them.

### Reviewing a run scenario by scenario

`E2E_TRACE=on E2E_VIDEO=on bash scripts/run-all.sh` records a video and a trace of every
test. The review page puts each scenario of the functional test plan (the Cucumber feature
files) next to the tests that cover it, with the steps they executed and their recordings:

```bash
npm run review -- --features <folder of the .feature files> \
    --results georchestra=reports/results.json --out reports/review.html
```

`DEFAULT_USER=admin PORT=8282 node gateway-stub.mjs` gives a second entry point where every
request is made as the administrator, to browse the stack by hand.

## Watching the tests

`playwright.demo.config.js` runs the same suites in a visible browser, slowed down
(`slowMo` 500 ms, window 1280x1000). With `--ui` the Playwright interface opens too: pick
the tests on the left and turn on "Show browser" in the settings to see the browser window.

```bash
npx playwright test -c playwright.demo.config.js --ui
npx playwright test -c playwright.demo.config.js node_modules/@mapstore/e2e-test-runner/tests/maps.spec.js node_modules/@mapstore/e2e-test-runner/tests/timeline.spec.js
```

## Without the gateway stub (real gateway, e.g. a development instance)

With `E2E_AUTH_MODE=gateway` the tests sign in through the real geOrchestra gateway: the
login form (`<origin>/login`, LDAP users) creates a session for each user, saved once per run
in `reports/.auth/` and used by the browser pages and the API clients. No stub is needed.

```bash
cp .env.gateway.example .env.dev.local      # fill BASE_URL, users and passwords
E2E_ENV_FILE=.env.dev.local npm test -- --suites maps,dashboard
```

On a shared instance:

- the tests create resources named `E2E_*` and delete them at the end; the global setup also
  deletes the `E2E_*` resources left by an interrupted run, and nothing else;
- the users need the `MAPSTORE_ADMIN` role (administrator) and a standard role;
- the suites that need the test layers (`geoserverIntegration`, `geoserverDb`) run only if the
  `e2e:*` layers are published on the GeoServer of the instance (`docker/seed-geoserver.sh`);
  otherwise leave those features out of `E2E_FEATURES`.

Locally, `docker/compose.gateway.yml` exposes the gateway of the composition on
`127.0.0.1:8090` to try this mode.
