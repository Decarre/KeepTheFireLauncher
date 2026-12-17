#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
: "${AIR_SDK:?Set AIR_SDK to the macOS AIR SDK 51.5.1.1}"
case "${1:-simulator}" in
    simulator|smoke|device) ;;
    *) echo 'Usage: bash easy-ios/game/build.sh simulator|smoke|device' >&2; exit 2 ;;
esac

adt="$AIR_SDK/bin/adt"
compiler="$AIR_SDK/bin/mxmlc"
[[ "$("$adt" -version)" == "51.5.1.1" ]]
work="$(mktemp -d "${RUNNER_TEMP:-/tmp}/easy-ios-game.XXXXXXXX")"
trap 'rm -rf -- "$work"' EXIT
mkdir -p "$work/"{device,simulator,extensions,launcher,session} build/game
mkdir "$work/tasks"
node build-tasks.cjs "$work/tasks"
cp web/* "$work/launcher/"
node build-shell.cjs "$work/launcher"
cp game/{entry,selector}.js "$work/session/"
node build-core.cjs "$work/launcher/core.generated.js" --web

"$AIR_SDK/bin/acompc" -swf-version=32 -source-path game -include-classes NativeBridge -output "$work/NativeBridge.swc"
unzip -p "$work/NativeBridge.swc" library.swf > "$work/device/library.swf"
cp "$work/device/library.swf" "$work/simulator/library.swf"

sdk="$(xcrun --sdk iphonesimulator --show-sdk-path)"
device_sdk="$(xcrun --sdk iphoneos --show-sdk-path)"
for arch in arm64 x86_64; do
    xcrun --sdk iphonesimulator clang -target "$arch-apple-ios16.0-simulator" -isysroot "$sdk" \
        -fobjc-arc -I "$AIR_SDK/include" -c game/EasyIOSBridge.m -o "$work/$arch.o"
    xcrun ar -rcs "$work/$arch.a" "$work/$arch.o"
done
xcrun lipo -create "$work/arm64.a" "$work/x86_64.a" -output "$work/simulator/libEasyIOS.a"
xcrun --sdk iphoneos clang -target arm64-apple-ios16.0 -isysroot "$device_sdk" \
    -fobjc-arc -I "$AIR_SDK/include" -c game/EasyIOSBridge.m -o "$work/device.o"
xcrun ar -rcs "$work/device/libEasyIOS.a" "$work/device.o"
"$adt" -package -target ane "$work/extensions/EasyIOS.ane" game/extension.xml -swc "$work/NativeBridge.swc" \
    -platform iPhone-ARM -platformoptions game/platform.xml -C "$work/device" . \
    -platform iPhone-x86 -platformoptions game/platform.xml -C "$work/simulator" .

debug=()
if [[ "$1" == smoke ]]; then debug=(-debug=true); fi
"$compiler" +configname=air -swf-version=32 ${debug[@]+"${debug[@]}"} -source-path="game,$work/tasks" -output "$work/EasyGame.swf" game/EasyGame.as
node build-features.cjs "$work/features"
files=(EasyGame.swf launcher session features)
if [[ "$1" == smoke ]]; then
    "$compiler" +configname=air -swf-version=32 -source-path="game,game/fixtures/escort" -output "$work/Fixture.swf" game/Fixture.as
    cat game/daily-smoke.js >> "$work/launcher/launcher.js"
    node build-features.cjs "$work/features" "$work/Fixture.swf"
    mv "$work/Fixture.swf" "$work/fixture.bin"
    cp "$work/fixture.bin" build/game/fixture.bin
    for variant in a b; do
        second=false
        [[ "$variant" == a ]] || second=true
        "$compiler" +configname=air -swf-version=32 "-define=CONFIG::second,$second" \
            -output "$work/model-$variant.swf" game/fixtures/ModelSymbol.as
        mv "$work/model-$variant.swf" "$work/fixture-model-$variant.bin"
        files+=("fixture-model-$variant.bin")
    done
    files+=(fixture.bin)
fi
output="build/game/KeepTheFireLauncher-Simulator.ipa"
"$adt" -package -target ipa-test-interpreter-simulator "$output" game/application.xml \
    -platformsdk "$sdk" -extdir "$work/extensions" -C "$work" "${files[@]}"
if [[ "$1" == device ]]; then
    simulator="$output"
    output="build/game/KeepTheFireLauncher-0.3.17-Unsigned.ipa"
    python3 game/package-device.py "$simulator" "$work/device/libEasyIOS.a" "$AIR_SDK" "$output"
fi
printf '%s\n' "$PWD/$output"
