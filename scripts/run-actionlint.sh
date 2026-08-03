#!/usr/bin/env bash
set -euo pipefail

readonly ACTIONLINT_VERSION="1.7.12"
readonly ACTIONLINT_ARCHIVE="actionlint_${ACTIONLINT_VERSION}_linux_amd64.tar.gz"
readonly ACTIONLINT_SHA256="8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8"

VINCITY_ACTIONLINT_DIR=$(mktemp -d "${TMPDIR:-/tmp}/vincity-actionlint.XXXXXX")
readonly VINCITY_ACTIONLINT_DIR

cleanup() {
  rm -rf -- "$VINCITY_ACTIONLINT_DIR"
}
trap cleanup EXIT

curl --proto '=https' --tlsv1.2 --fail --silent --show-error --location \
  "https://github.com/rhysd/actionlint/releases/download/v${ACTIONLINT_VERSION}/${ACTIONLINT_ARCHIVE}" \
  --output "$VINCITY_ACTIONLINT_DIR/$ACTIONLINT_ARCHIVE"

printf '%s  %s\n' "$ACTIONLINT_SHA256" "$VINCITY_ACTIONLINT_DIR/$ACTIONLINT_ARCHIVE" \
  | sha256sum --check
tar -xzf "$VINCITY_ACTIONLINT_DIR/$ACTIONLINT_ARCHIVE" \
  -C "$VINCITY_ACTIONLINT_DIR" actionlint
"$VINCITY_ACTIONLINT_DIR/actionlint" "$@"
