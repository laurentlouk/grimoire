#!/bin/sh
# Builds VoiceListen.app, a menu-bar-only app around voice-listen, from listen.swift on this Mac.
# It has to be an app launched with `open`: macOS then asks for the microphone and speech
# recognition in its own name. Started as a child of Claude Code, macOS holds Claude Code
# responsible, finds no reason for speech recognition in its Info.plist, and kills the listener.
#
#   build.sh [--out PATH] [--id IDENTIFIER]   build, unless PATH already holds this build
#   build.sh --check [--out PATH] [--id ID]   exit 0 if PATH holds this build, 1 if not
#
# PATH defaults to ~/.claude/grimoire-voice/VoiceListen.app (the user's voice folder, which a
# plugin update never replaces) and IDENTIFIER to local.grimoire-voice.listen. Tests build their
# own copy elsewhere, under an identifier of their choosing.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
out="$HOME/.claude/grimoire-voice/VoiceListen.app"
id=local.grimoire-voice.listen
check=
while [ $# -gt 0 ]; do
  case $1 in
    --out) out=${2:?--out needs a path}; shift 2 ;;
    --id) id=${2:?--id needs a bundle identifier}; shift 2 ;;
    --check) check=1; shift ;;
    *) echo "build.sh: unknown option $1" >&2; exit 2 ;;
  esac
done

# A build is named by its sources and its identifier: a plugin update that changes the listener,
# or another identifier, builds it again; anything else reuses it.
stamp="$(cat "$here/listen.swift" "$here/Info.plist" "$here/build.sh" | /usr/bin/shasum -a 256 | cut -c1-64) $id"
if [ -x "$out/Contents/MacOS/voice-listen" ] && [ "$(cat "$out/Contents/Resources/build-stamp" 2>/dev/null)" = "$stamp" ]; then
  [ -n "$check" ] || echo "up to date: $out"
  exit 0
fi
[ -z "$check" ] || exit 1

# Without the Command Line Tools, xcrun would open Apple's install dialog: say what to run instead.
if ! /usr/bin/xcode-select -p >/dev/null 2>&1; then
  echo "The listener is built on this Mac with the Xcode Command Line Tools, which are not installed. Install them with: xcode-select --install" >&2
  exit 3
fi

# Built beside its place and moved there whole, so a failed build never leaves half an app.
tmp="$out.building.$$"
trap 'rm -rf "$tmp"' EXIT
rm -rf "$tmp"
mkdir -p "$tmp/Contents/MacOS" "$tmp/Contents/Resources"
cp "$here/Info.plist" "$tmp/Contents/Info.plist"
/usr/bin/plutil -replace CFBundleIdentifier -string "$id" "$tmp/Contents/Info.plist"
/usr/bin/plutil -convert xml1 "$tmp/Contents/Info.plist"
/usr/bin/xcrun swiftc -O -swift-version 5 -o "$tmp/Contents/MacOS/voice-listen" "$here/listen.swift" \
  -Xlinker -sectcreate -Xlinker __TEXT -Xlinker __info_plist -Xlinker "$tmp/Contents/Info.plist"
printf '%s\n' "$stamp" > "$tmp/Contents/Resources/build-stamp"
# An ad-hoc signature names the build by its hash, so macOS would forget the microphone and speech
# grants at every rebuild. Naming it by its bundle identifier instead lets the grants carry over.
/usr/bin/codesign --force --sign - -r="designated => identifier \"$id\"" "$tmp"
rm -rf "$out"
mkdir -p "$(dirname "$out")"
mv "$tmp" "$out"
echo "built $out ($id)"
