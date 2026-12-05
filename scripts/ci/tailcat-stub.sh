#!/usr/bin/env bash
# A deterministic stand-in for the real tailcat binary.
#
# It exists only so the screenshot workflow can render every state of the
# console without downloading anything: it answers `version`, creates a saved
# key file for `genkey`, and prints the same stderr/stdout lines the real
# program prints for `serve`. It is not part of the published package.

set -euo pipefail

# A stable fake address. `tc` plus 27 characters: long enough to be treated as
# an address everywhere (the console masks it, and it can be encoded in a QR).
DEMO_ADDRESS="tcDEMO1a2b3c4d5e6f7g8h9i0j"
DEFAULT_KEY_NAME="tailcat-webui"
DEMO_PEER="nodekey:4f2a9c7e1b8d3650a4c9e2f7b1d8a6350c4e9f2a7b5d8c1e4f6a9b2c5d7e8f01"
DEMO_STRANGER="nodekey:9c1d4b7a2e5f8c3047a9d2e5b8c1f4073690a2d5e8f1b4c7a0d3e6f9b2c5e8a1f"
CONFIG_ROOT="${XDG_CONFIG_HOME:-$HOME/.config}"

subcommand=""
key_name="$DEFAULT_KEY_NAME"
force=0
targets=""

for argument in "$@"; do
  case "$argument" in
    version | genkey | serve)
      subcommand="$argument"
      ;;
    --key=*)
      key_name="${argument#--key=}"
      ;;
    --force)
      force=1
      ;;
    --* | -*)
      ;;
    *)
      targets="$argument"
      ;;
  esac
done

case "$subcommand" in
  version)
    printf 'tailcat version v0.8.0 (screenshot stub)\n'
    ;;

  genkey)
    if [[ "$key_name" == */* || "$key_name" == *\\* ]]; then
      key_file="$key_name"
    else
      key_file="$CONFIG_ROOT/tailcat/keys/$key_name.private.json"
    fi
    mkdir -p "$(dirname "$key_file")"
    created_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    if [ "$force" -eq 1 ]; then
      generation="rotated-$RANDOM"
    else
      generation="initial-1"
    fi
    printf '{\n  "version": 1,\n  "keyName": "%s",\n  "nodeKey": "%s",\n  "address": "%s",\n  "generation": "%s",\n  "createdAt": "%s"\n}\n' \
      "$key_name" "$DEMO_PEER" "$DEMO_ADDRESS" "$generation" "$created_at" >"$key_file"
    chmod 600 "$key_file" 2>/dev/null || true
    printf '%s\n' "$DEMO_PEER"
    printf '# Saved a stub key at %s\n' "$key_file" >&2
    ;;

  serve)
    # The console reads the JSON line on stdout first; the stderr lines below
    # are what a human would see (and what the diagnostics log shows).
    printf '{"listenAddr":"%s","keyName":"%s","targets":"%s"}\n' "$DEMO_ADDRESS" "$key_name" "$targets"
    printf '# Selected bootstrap relay region 304, Tokyo\n' >&2
    if [ "$key_name" = "new" ]; then
      printf '# 🐈 Server listening with new address: %s\n' "$DEMO_ADDRESS" >&2
    else
      printf '# 🐈 Server listening with saved key "%s": %s\n' "$key_name" "$DEMO_ADDRESS" >&2
    fi
    printf '[conn] open peer=%s proto=tcp port=13080 service=forward via=relay:tokyo\n' "$DEMO_PEER" >&2
    printf '[conn] close peer=%s proto=tcp port=13080 service=forward via=relay:tokyo duration=4.208s\n' "$DEMO_PEER" >&2
    printf '[peer] refused key=%s reason=not-in-allow\n' "$DEMO_STRANGER" >&2
    # Stay alive until the supervisor terminates us; `exec` keeps the process
    # tree simple so SIGTERM ends the stub immediately.
    exec sleep 86400
    ;;

  *)
    printf 'stub tailcat: unsupported invocation: %s\n' "$*" >&2
    exit 2
    ;;
esac
