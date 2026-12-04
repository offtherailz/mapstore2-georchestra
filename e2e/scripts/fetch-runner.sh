#!/bin/bash
# Copies the MapStore E2E test runner into .mapstore-runner, at the version of RUNNER_REF.
#
# MAPSTORE_E2E_RUNNER: folder of a local copy of the runner (utility/e2e-test-runner of a
# MapStore2 checkout). Without it the runner is taken from the MapStore2 repository
# (MAPSTORE_E2E_REPO).
set -euo pipefail
cd "$(dirname "$0")/.."
REF="$(cat RUNNER_REF)"
TARGET=.mapstore-runner
REPO="${MAPSTORE_E2E_REPO:-https://github.com/geosolutions-it/MapStore2.git}"

rm -rf "$TARGET"
if [ -n "${MAPSTORE_E2E_RUNNER:-}" ]; then
    # a copy, not a link: the runner must find the Playwright installed here
    mkdir -p "$TARGET"
    tar -C "$MAPSTORE_E2E_RUNNER" --exclude=node_modules --exclude=.tmp --exclude=reports --exclude='.env*' -cf - . | tar -C "$TARGET" -xf -
    echo "Runner copied from $MAPSTORE_E2E_RUNNER"
else
    TMP="$(mktemp -d)"
    git clone --quiet --filter=blob:none --no-checkout "$REPO" "$TMP"
    git -C "$TMP" sparse-checkout set utility/e2e-test-runner
    git -C "$TMP" checkout --quiet "$REF"
    mv "$TMP/utility/e2e-test-runner" "$TARGET"
    rm -rf "$TMP"
    echo "Runner $REF taken from $REPO"
fi

# The runner is installed as a package from this copy. npm keeps the installed copy of a
# folder whose version did not change, so it is removed first.
rm -rf node_modules/@mapstore/e2e-test-runner
npm install --no-audit --no-fund
