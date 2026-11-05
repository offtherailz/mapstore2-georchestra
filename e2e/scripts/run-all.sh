#!/bin/bash
# Runs every spec, one worker, and keeps the JSON results for the C169 report.
cd "$(dirname "$0")/.."
set -a; . ./.env.local; set +a
export PATH=$HOME/.nvm/versions/node/v24.10.0/bin:$PATH
nice -n 10 npx playwright test "$@" > reports/run.log 2> reports/run.err
echo "exit $?"
