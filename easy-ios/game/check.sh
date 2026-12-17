#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
bash game/build.sh smoke
work="$(mktemp -d "${RUNNER_TEMP:-/tmp}/easy-ios-check.XXXXXXXX")"
device=''
cleanup() {
    if [[ -n "$device" ]]; then xcrun simctl shutdown "$device" || true; fi
    rm -rf -- "$work"
}
trap cleanup EXIT
unzip -q build/game/KeepTheFireLauncher-Simulator.ipa -d "$work"
check_device() {
    local family="$1" id container result retry
    device="$(xcrun simctl list devices available --json | python3 -c '
import json, sys
groups = json.load(sys.stdin)["devices"]
print(next(device["udid"] for runtime, devices in groups.items() if ".iOS-" in runtime
           for device in devices if device["isAvailable"] and device["name"].startswith(sys.argv[1])))
' "$family")"
    xcrun simctl boot "$device"
    xcrun simctl bootstatus "$device" -b
    id='local.keepthefire.easyios.game'
    xcrun simctl install "$device" "$work/Payload/KeepTheFireLauncher.app"
    xcrun simctl launch "$device" "$id" --easy-game-smoke
    container="$(xcrun simctl get_app_container "$device" "$id" data)"
    for retry in {1..32}; do
        result="$(find "$container" -name easy-game-result.txt -print -quit)"
        if [[ -n "$result" ]]; then
            cat "$result"
            if grep -Fxq 'PASS native sidebar layout and session continuity' "$result"; then
                xcrun simctl io "$device" screenshot "build/game/workspace-$family.png"
                xcrun simctl shutdown "$device"
                device=''
                return
            fi
            break
        fi
        sleep 2
    done
    xcrun simctl io "$device" screenshot build/game/smoke.png
    echo "Easy game reentry failed on $family." >&2
    exit 1
}

if [[ "$#" == 0 ]]; then set -- iPhone; fi
for family in "$@"; do check_device "$family"; done
