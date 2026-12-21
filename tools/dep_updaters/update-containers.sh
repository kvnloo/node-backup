#!/bin/sh
set -e
# Shell script to update containers in the source tree to the most recent
# version. containers has no releases yet, so the latest commit on the main
# branch is used.

BASE_DIR=$(cd "$(dirname "$0")/../.." && pwd)
DEPS_DIR="$BASE_DIR/deps"

# shellcheck disable=SC1091
. "$BASE_DIR/tools/dep_updaters/utils.sh"

NEW_UPSTREAM_SHA1=$(git ls-remote "https://github.com/jasnell/node-containers.git" HEAD | awk '{print $1}')
NEW_VERSION=$(echo "$NEW_UPSTREAM_SHA1" | head -c 7)

echo "Making temporary workspace..."

WORKSPACE=$(mktemp -d 2> /dev/null || mktemp -d -t 'tmp')

cleanup () {
  EXIT_CODE=$?
  [ -d "$WORKSPACE" ] && rm -rf "$WORKSPACE"
  exit $EXIT_CODE
}

trap cleanup INT TERM EXIT

cd "$WORKSPACE"

echo "Fetching containers source archive..."
CONTAINERS_TARBALL="archive-$NEW_VERSION.tar.gz"
curl -sL -o "$CONTAINERS_TARBALL" "https://github.com/jasnell/node-containers/archive/$NEW_UPSTREAM_SHA1.tar.gz"
log_and_verify_sha256sum "containers" "$CONTAINERS_TARBALL"
gzip -dc "$CONTAINERS_TARBALL" | tar xf -
mv node-containers-* source
rm "$CONTAINERS_TARBALL"

# The ESM entry points are not needed: node:containers/* are loaded through
# the CommonJS implementation and core provides the ESM facade.
rm source/lib/*.mjs

echo "Comparing $NEW_VERSION with the current files"

# The files that are vendored. Every file under lib/ must also be listed in
# deps_files in node.gyp.
CONTAINERS_FILES="LICENSE README.md package.json lib"

UP_TO_DATE=true
for p in $CONTAINERS_FILES; do
  if ! diff -r "$WORKSPACE/source/$p" "$DEPS_DIR/containers/$p" > /dev/null 2>&1; then
    UP_TO_DATE=false
  fi
done

if [ "$UP_TO_DATE" = "true" ]; then
  echo "Skipped because containers is on the latest version."
  exit 0
fi

echo "Replacing existing containers"
mkdir -p "$DEPS_DIR/containers"
for p in $CONTAINERS_FILES; do
  rm -rf "${DEPS_DIR:?}/containers/$p"
  cp -R "$WORKSPACE/source/$p" "$DEPS_DIR/containers/$p"
done

for f in $(cd "$DEPS_DIR/containers" && find lib -name '*.js' | sort); do
  if ! grep -q "'deps/containers/$f'" "$BASE_DIR/node.gyp"; then
    echo "WARNING: deps/containers/$f is not listed in deps_files in node.gyp"
  fi
done

# Update the version number on maintaining-dependencies.md
# and print the new version as the last line of the script as we need
# to add it to $GITHUB_ENV variable
finalize_version_update "containers" "$NEW_VERSION"
