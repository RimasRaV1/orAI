#!/usr/bin/env bash
set -euo pipefail
export COPYFILE_DISABLE=1

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
BUILD_DIR="$SCRIPT_DIR/build"
APP_NAME="orAI"
APP_BUNDLE="$BUILD_DIR/$APP_NAME.app"
CONTENTS_DIR="$APP_BUNDLE/Contents"
MACOS_DIR="$CONTENTS_DIR/MacOS"
RESOURCES_DIR="$CONTENTS_DIR/Resources"
WEB_DEST_DIR="$RESOURCES_DIR/web"
ICONSET_DIR="$BUILD_DIR/AppIcon.iconset"
ICNS_PATH="$RESOURCES_DIR/AppIcon.icns"

echo "[1/5] Building standalone web bundle (npm run build)..."
(
    cd "$PROJECT_DIR"
    npm run build
)

if [[ ! -f "$PROJECT_DIR/dist/index.html" ]]; then
    echo "Error: $PROJECT_DIR/dist/index.html not found after npm run build" >&2
    exit 1
fi

echo "[2/5] Preparing app bundle structure..."
rm -rf "$APP_BUNDLE" "$ICONSET_DIR"
mkdir -p "$MACOS_DIR" "$RESOURCES_DIR" "$WEB_DEST_DIR"

cp "$SCRIPT_DIR/Resources/Info.plist" "$CONTENTS_DIR/Info.plist"
printf 'APPL????' > "$CONTENTS_DIR/PkgInfo"
cp -RX "$PROJECT_DIR/dist/." "$WEB_DEST_DIR/"

echo "[3/5] Generating AppIcon.icns..."
swift "$SCRIPT_DIR/generate-icon.swift" "$ICONSET_DIR"
iconutil -c icns "$ICONSET_DIR" -o "$ICNS_PATH"
rm -rf "$ICONSET_DIR"

echo "[4/5] Compiling native macOS Swift sources (arm64 + x86_64, macOS 13.0+)..."
SDK_PATH="$(xcrun --show-sdk-path)"
SWIFT_SOURCES=(
    "$SCRIPT_DIR/Sources/LocalWebServer.swift"
    "$SCRIPT_DIR/Sources/HotkeyManager.swift"
    "$SCRIPT_DIR/Sources/WindowCoverage.swift"
    "$SCRIPT_DIR/Sources/DesktopWindowManager.swift"
    "$SCRIPT_DIR/Sources/MenuBarController.swift"
    "$SCRIPT_DIR/Sources/AppDelegate.swift"
    "$SCRIPT_DIR/Sources/main.swift"
)

for arch in arm64 x86_64; do
  swiftc \
    -O \
    -swift-version 6 \
    -target "${arch}-apple-macos13.0" \
    -sdk "$SDK_PATH" \
    -framework AppKit \
    -framework WebKit \
    -framework Network \
    -framework Carbon \
    -framework ServiceManagement \
    -framework QuartzCore \
    -o "$BUILD_DIR/$APP_NAME-$arch" \
    "${SWIFT_SOURCES[@]}"
done
xcrun lipo -create "$BUILD_DIR/$APP_NAME-arm64" "$BUILD_DIR/$APP_NAME-x86_64" -output "$MACOS_DIR/$APP_NAME"
for arch in arm64 x86_64; do
    xcrun lipo "$MACOS_DIR/$APP_NAME" -verify_arch "$arch"
done
chmod 755 "$MACOS_DIR/$APP_NAME"

echo "[5/5] Ad-hoc signing and verifying bundle..."
codesign --force --options runtime --sign - "$APP_BUNDLE"
codesign --verify --deep --strict "$APP_BUNDLE"

BUNDLE_SIZE="$(du -sh "$APP_BUNDLE" | awk '{print $1}')"
echo "Build succeeded: $APP_BUNDLE ($BUNDLE_SIZE)"
