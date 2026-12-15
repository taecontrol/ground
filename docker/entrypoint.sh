#!/bin/bash
set -euo pipefail

if [ "$#" -gt 0 ]; then
    exec ground "$@"
fi

ground migrate --force

ground queue:work &
ground schedule:work &
ground serve &

stop() {
    kill -TERM $(jobs -p) 2>/dev/null
    wait
    exit 0
}
trap stop TERM INT

set +e
wait -n
status=$?
kill -TERM $(jobs -p) 2>/dev/null
wait
exit "$status"
