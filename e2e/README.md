# E2E tests for mapstore2-georchestra

The MapStore Playwright suites, run against mapstore2-georchestra, to check a release
against the functional test plan (CucumberStudio "MS - Functional test").

The specs in `tests/` are a copy of the MapStore E2E runner (`utility/e2e-test-runner` of
the `e2e-playwright-suites` branch, commit in `RUNNER_REF`). Only the geOrchestra adapters
differ from the original:

- `tests/helpers/auth.js`: signing in sends the identity to the gateway stub instead of
  using the MapStore login form.
- `tests/helpers/navigation.js`: `#/` of the specs (the MapStore home page) opens `#/home`,
  because `#/` is the default map in geOrchestra.
- `tests/api/geostore.js`, `tests/api/extensions.js`: the API clients send the identity
  header instead of Basic authentication; the `everyone` group is read from the user
  details, because `usergroups/group/name/everyone` answers 500 with the LDAP group DAO.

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
npm install
cp .env.example .env.local
node gateway-stub.mjs &            # 127.0.0.1:8281
bash scripts/run-all.sh            # all the specs, one worker
python3 scripts/c169-report.py <plan.md> reports/results.json reports/c169.md reports/c169.csv
```

`DEFAULT_USER=admin PORT=8282 node gateway-stub.mjs` gives a second entry point where every
request is made as the administrator, to browse the stack by hand.

## Watching the tests

`playwright.demo.config.js` runs the same suites in a visible browser, slowed down
(`slowMo` 500 ms, window 1280x1000). With `--ui` the Playwright interface opens too: pick
the tests on the left and turn on "Show browser" in the settings to see the browser window.

```bash
npx playwright test -c playwright.demo.config.js --ui
npx playwright test -c playwright.demo.config.js tests/maps.spec.js tests/timeline.spec.js
```
