#!/usr/bin/env bash
# Runs Sigma's React Native runtime tests under the consuming app's Jest (spec D8a).
#   SIGMA_APP_ROOT=/path/to/app tools/sigma/app/run-tests.sh [jest args…]
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
: "${SIGMA_APP_ROOT:?set SIGMA_APP_ROOT to the React Native app whose Jest runs these tests}"
app="$(cd "$SIGMA_APP_ROOT" && pwd)"
export SIGMA_APP_ROOT="$app"
cd "$app"
exec "$app/node_modules/.bin/jest" --config "$here/jest.config.cjs" "$@"
