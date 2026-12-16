#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
: "${AIR_SDK:?Set AIR_SDK to AIR SDK 51.5.1.1 for macOS}"
work="$(mktemp -d "${RUNNER_TEMP:-/tmp}/easy-runtime.XXXXXXXX")"
device=''
cleanup() {
    if [[ -n "$device" ]]; then xcrun simctl shutdown "$device" || true; fi
    rm -rf -- "$work"
}
trap cleanup EXIT
compiler="$AIR_SDK/bin/mxmlc"
"$compiler" +configname=air -swf-version=32 -output "$work/Fixture.swf" Fixture.as
python3 - "$work" <<'PYTHON'
from pathlib import Path
import sys
work = Path(sys.argv[1])
host = Path("RuntimeProbe.as").read_text(encoding="utf-8")
fixture = (work / "Fixture.swf").read_bytes()
(work / "RuntimeProbe.as").write_text(host.replace("__FIXTURE_HEX__", fixture.hex()), encoding="utf-8")
PYTHON
"$compiler" +configname=air -swf-version=32 -output "$work/RuntimeProbe.swf" "$work/RuntimeProbe.as"
"$AIR_SDK/bin/adt" -package -target ipa-test-interpreter-simulator "$work/RuntimeProbe.ipa" application.xml \
    -platformsdk "$(xcrun --sdk iphonesimulator --show-sdk-path)" -C "$work" RuntimeProbe.swf
unzip -q "$work/RuntimeProbe.ipa" -d "$work"
device="$(xcrun simctl list devices available --json | python3 -c '
import json, sys
groups = json.load(sys.stdin)["devices"]
print(next(device["udid"] for runtime, devices in groups.items() if ".iOS-" in runtime
           for device in devices if device["isAvailable"] and device["name"].startswith("iPhone")))
')"
xcrun simctl boot "$device"
xcrun simctl bootstatus "$device" -b
id='local.keepthefire.easyios.runtimeprobe'
xcrun simctl install "$device" "$work/Payload/EasyRuntimeProbe.app"
xcrun simctl launch "$device" "$id"
container="$(xcrun simctl get_app_container "$device" "$id" data)"
for retry in {1..12}; do
    result="$(find "$container" -name easy-runtime-result.txt -print -quit)"
    if [[ -n "$result" ]]; then
        cat "$result"
        grep -Fxq 'PASS fixture-ran-in-child-domain' "$result"
        exit
    fi
    sleep 2
done
echo 'No result from the ActionScript runtime probe.' >&2
exit 1
