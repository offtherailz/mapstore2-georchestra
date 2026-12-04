#!/bin/bash
# Runs the geOrchestra selection of the MapStore suites, one worker. The JSON results
# (reports/results.json) feed the C169 report and the scenario review page.
cd "$(dirname "$0")/.."
mkdir -p reports
nice -n 10 npm test -- "$@" > reports/run.log 2> reports/run.err
echo "exit $?"
