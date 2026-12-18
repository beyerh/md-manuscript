#!/usr/bin/env bash
#
# Build the Obsidian plugin and install it, so that no copy is ever updated by
# hand.
#
#   scripts/install.sh                 build and update this repository's copy
#   scripts/install.sh /path/to/vault  also install into another vault
#
# The plugin's TypeScript source is obsidian-manuscript-build/src/main.ts and
# main.js is built from it; editing a main.js directly is always a mistake,
# because the next build overwrites it. The build script and Lua filters under
# resources/ have no build step and are edited in place -- they are copied to
# other vaults as they are.

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PLUGIN_ID="obsidian-md-manuscript"
SOURCE_DIR="$REPO_ROOT/obsidian-manuscript-build"
PLUGIN_DIR="$REPO_ROOT/.obsidian/plugins/$PLUGIN_ID"
TARGET_VAULT="${1:-}"

say() { printf '  %s\n' "$*"; }

printf '\nmd-manuscript: build and install\n\n'

# ---------------------------------------------------------------- build ----
say "Building the plugin from src/main.ts ..."
cd "$SOURCE_DIR"
npm run build >/dev/null
say "Built $(wc -l < main.js | tr -d ' ') lines of main.js"

# ------------------------------------------------- this repository's copy ---
for file in main.js manifest.json styles.css; do
    if [ -f "$SOURCE_DIR/$file" ]; then
        cp "$SOURCE_DIR/$file" "$PLUGIN_DIR/$file"
    fi
done
say "Updated $PLUGIN_DIR"

VERSION="$(python3 -c "import json,sys; print(json.load(open(sys.argv[1]))['version'])" \
    "$PLUGIN_DIR/manifest.json")"
say "Plugin version $VERSION"

# --------------------------------------------------------- another vault ---
if [ -n "$TARGET_VAULT" ]; then
    if [ ! -d "$TARGET_VAULT/.obsidian" ]; then
        printf '\nError: %s is not an Obsidian vault (no .obsidian directory).\n\n' \
            "$TARGET_VAULT" >&2
        exit 1
    fi

    TARGET_DIR="$TARGET_VAULT/.obsidian/plugins/$PLUGIN_ID"
    mkdir -p "$TARGET_DIR"
    rsync -a --delete \
        --exclude '__pycache__' \
        --exclude '.DS_Store' \
        "$PLUGIN_DIR/" "$TARGET_DIR/"
    say "Installed into $TARGET_DIR"
    printf '\n  Reload the plugin in that vault: Settings -> Community plugins,\n'
    printf '  toggle md-manuscript off and on.\n'
fi

# --------------------------------------------------------------- verify ----
printf '\n  Checking that every copy matches ...\n'
status=0
for file in main.js manifest.json styles.css; do
    [ -f "$SOURCE_DIR/$file" ] || continue
    if ! diff -q "$SOURCE_DIR/$file" "$PLUGIN_DIR/$file" >/dev/null; then
        say "MISMATCH: $file"
        status=1
    fi
done
if [ -n "$TARGET_VAULT" ]; then
    if ! diff -rq \
        --exclude '__pycache__' --exclude '.DS_Store' \
        "$PLUGIN_DIR" "$TARGET_VAULT/.obsidian/plugins/$PLUGIN_ID" >/dev/null; then
        say "MISMATCH: target vault differs"
        status=1
    fi
fi
if [ "$status" -eq 0 ]; then
    printf '\n  All copies in sync.\n\n'
else
    printf '\n  Some copies differ; see above.\n\n'
fi
exit "$status"
