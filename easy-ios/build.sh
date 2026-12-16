#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
case "${1:-simulator}" in
    simulator) sdk=iphonesimulator; target="$(uname -m)-apple-ios16.0-simulator"; out=simulator ;;
    device) sdk=iphoneos; target=arm64-apple-ios16.0; out=device ;;
    *) echo 'Usage: bash easy-ios/build.sh [simulator|device]' >&2; exit 2 ;;
esac
bundle="build/$out/EasyMobile.app"
mkdir -p "$bundle/launcher"
cp Info.plist "$bundle/Info.plist"
cp web/* "$bundle/launcher/"
node build-shell.cjs "$bundle/launcher"
node build-core.cjs "$bundle/launcher/core.generated.js" --web
sdk_path="$(xcrun --sdk "$sdk" --show-sdk-path)"
xcrun --sdk "$sdk" swiftc -swift-version 5 -parse-as-library -target "$target" -sdk "$sdk_path" \
    -module-name EasyMobile -framework UIKit -framework WebKit Host.swift OfficialSelection.swift -o "$bundle/EasyMobile"
if [[ "$out" == simulator ]]; then
    /usr/libexec/PlistBuddy -c 'Add :CFBundleSupportedPlatforms array' "$bundle/Info.plist"
    /usr/libexec/PlistBuddy -c 'Add :CFBundleSupportedPlatforms:0 string iPhoneSimulator' "$bundle/Info.plist"
    codesign --force --sign - "$bundle"
else
    /usr/libexec/PlistBuddy -c 'Add :CFBundleSupportedPlatforms array' "$bundle/Info.plist"
    /usr/libexec/PlistBuddy -c 'Add :CFBundleSupportedPlatforms:0 string iPhoneOS' "$bundle/Info.plist"
fi
printf '%s\n' "$PWD/$bundle"
