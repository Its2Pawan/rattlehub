#!/usr/bin/env bash
#
# build-debs.sh — rebuild the RattleHub APT .deb packages.
#
# Packages built:
#   rattle            Unofficial RattleHub CLI (binary: /usr/bin/rattle),
#                     built from this registry repo's CLI files
#                     (bin/, lib/, package.json, index.json).
#                     This is NOT the Anthropic official Rattle compiler.
#   rattle-libraries  Community library folders (rattle-json, rattle-http,
#                     ...) built from ../rattle-libraries.
#
# Output (APT pool layout):
#   apt/pool/main/r/rattle/rattle_0.3.1_all.deb
#   apt/pool/main/r/rattle-libraries/rattle-libraries_<version>_all.deb
#
# This script only builds .deb files into the pool. It does NOT generate
# or sign APT repository metadata (dists/, Release, Packages) — that is a
# separate step.
#
# SECURITY: the repository signing PRIVATE key must NEVER be committed to
# this repo, copied into a package, or handled by this script. Signing
# happens outside the repo with the maintainer's private key; only the
# public keyring (rattlehub-archive-keyring.gpg) is published.
#
# Environment overrides:
#   RATTLE_VERSION            rattle package version   (default: 0.3.1)
#   RATTLE_LIBRARIES_VERSION  libraries version        (default: read from
#                             ../rattle-libraries/package.json, else 0.3.0)
#   RATTLE_LIBRARIES_DIR      libraries source dir     (default: ../rattle-libraries)
#   APT_POOL_DIR              output pool directory    (default: ./apt/pool)
#
# Usage:
#   packaging/build-debs.sh

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REGISTRY_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
LIBRARIES_DIR="${RATTLE_LIBRARIES_DIR:-$(cd "${REGISTRY_DIR}/.." && pwd)/rattle-libraries}"
POOL_DIR="${APT_POOL_DIR:-${REGISTRY_DIR}/apt/pool}"
MAINTAINER="Its2Pawan"
HOMEPAGE="https://github.com/Its2Pawan/rattle-registry"

RATTLE_VERSION="${RATTLE_VERSION:-0.3.1}"

# Read "version" from a package.json without requiring node/jq.
json_version() {
    sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$1" | head -n 1
}

LIBRARIES_VERSION="${RATTLE_LIBRARIES_VERSION:-}"
if [ -z "$LIBRARIES_VERSION" ] && [ -f "${LIBRARIES_DIR}/package.json" ]; then
    LIBRARIES_VERSION="$(json_version "${LIBRARIES_DIR}/package.json")"
fi
LIBRARIES_VERSION="${LIBRARIES_VERSION:-0.3.0}"

command -v dpkg-deb >/dev/null 2>&1 || {
    echo "ERROR: dpkg-deb not found. Install it with: sudo apt-get install dpkg" >&2
    exit 1
}
[ -f "${REGISTRY_DIR}/bin/cli.js" ] || {
    echo "ERROR: ${REGISTRY_DIR}/bin/cli.js not found — run this from the rattle-registry repo." >&2
    exit 1
}
[ -d "$LIBRARIES_DIR" ] || {
    echo "ERROR: libraries directory not found: ${LIBRARIES_DIR}" >&2
    echo "Clone Its2Pawan/rattle-libraries next to this repo, or set RATTLE_LIBRARIES_DIR." >&2
    exit 1
}

STAGE_ROOT="$(mktemp -d)"
trap 'rm -rf "$STAGE_ROOT"' EXIT

# write_control <staging-dir> <package> <version> <depends> <description...>
write_control() {
    local stage="$1" package="$2" version="$3" depends="$4"
    shift 4
    local installed_size
    installed_size="$(du -sk --exclude=DEBIAN "$stage" | cut -f1)"
    mkdir -p "${stage}/DEBIAN"
    {
        echo "Package: ${package}"
        echo "Version: ${version}"
        echo "Section: devel"
        echo "Priority: optional"
        echo "Architecture: all"
        echo "Maintainer: ${MAINTAINER}"
        echo "Homepage: ${HOMEPAGE}"
        [ -n "$depends" ] && echo "Depends: ${depends}"
        echo "Installed-Size: ${installed_size}"
        echo "Description: $1"
        shift
        for line in "$@"; do
            if [ -z "$line" ]; then
                echo " ."
            else
                echo " ${line}"
            fi
        done
    } >"${stage}/DEBIAN/control"
    chmod 0644 "${stage}/DEBIAN/control"
}

# build_deb <staging-dir> <package> <version>
build_deb() {
    local stage="$1" package="$2" version="$3"
    local out_dir="${POOL_DIR}/main/r/${package}"
    local out_file="${out_dir}/${package}_${version}_all.deb"
    mkdir -p "$out_dir"
    # dpkg-deb requires sane directory permissions regardless of the
    # builder's umask (DEBIAN/ must be >=0755 and <=0775).
    find "$stage" -type d -exec chmod 0755 {} +
    find "$stage" -type f ! -perm /111 -exec chmod 0644 {} +
    dpkg-deb --root-owner-group --build "$stage" "$out_file"
    echo "Built: ${out_file}"
}

# ---------------------------------------------------------------------------
# Package: rattle (unofficial RattleHub CLI)
# ---------------------------------------------------------------------------
echo "==> Building rattle ${RATTLE_VERSION}"
RATTLE_STAGE="${STAGE_ROOT}/rattle"
mkdir -p "${RATTLE_STAGE}/usr/bin" \
         "${RATTLE_STAGE}/usr/share/rattle/bin" \
         "${RATTLE_STAGE}/usr/share/rattle/lib" \
         "${RATTLE_STAGE}/usr/share/doc/rattle"

cp "${REGISTRY_DIR}/bin/cli.js" "${RATTLE_STAGE}/usr/share/rattle/bin/cli.js"
cp "${REGISTRY_DIR}"/lib/*.js "${RATTLE_STAGE}/usr/share/rattle/lib/"
cp "${REGISTRY_DIR}/package.json" "${RATTLE_STAGE}/usr/share/rattle/package.json"
[ -f "${REGISTRY_DIR}/index.json" ] && \
    cp "${REGISTRY_DIR}/index.json" "${RATTLE_STAGE}/usr/share/rattle/index.json"

# Keep `rattle --version` in sync with the package version. Only the staged
# copy is edited; the repo's package.json is never touched.
sed -i "s/\"version\"[[:space:]]*:[[:space:]]*\"[^\"]*\"/\"version\": \"${RATTLE_VERSION}\"/" \
    "${RATTLE_STAGE}/usr/share/rattle/package.json"

# /usr/bin/rattle wrapper (the CLI resolves lib/ relative to bin/cli.js,
# so it must run from its real location under /usr/share/rattle).
cat >"${RATTLE_STAGE}/usr/bin/rattle" <<'EOF'
#!/bin/sh
exec node /usr/share/rattle/bin/cli.js "$@"
EOF
chmod 0755 "${RATTLE_STAGE}/usr/bin/rattle" \
           "${RATTLE_STAGE}/usr/share/rattle/bin/cli.js"
chmod 0644 "${RATTLE_STAGE}/usr/share/rattle/lib/"*.js \
           "${RATTLE_STAGE}/usr/share/rattle/package.json"
[ -f "${RATTLE_STAGE}/usr/share/rattle/index.json" ] && \
    chmod 0644 "${RATTLE_STAGE}/usr/share/rattle/index.json"

[ -f "${REGISTRY_DIR}/LICENSE" ] && \
    cp "${REGISTRY_DIR}/LICENSE" "${RATTLE_STAGE}/usr/share/doc/rattle/copyright"
[ -f "${REGISTRY_DIR}/README.md" ] && \
    cp "${REGISTRY_DIR}/README.md" "${RATTLE_STAGE}/usr/share/doc/rattle/README.md"

write_control "$RATTLE_STAGE" "rattle" "$RATTLE_VERSION" "nodejs (>= 18)" \
    "Unofficial RattleHub CLI for the Rattle language" \
    "RattleHub is an unofficial, community package registry for the Rattle" \
    "language, maintained by Its2Pawan. The rattle command lets you search" \
    "the registry and install library packages, for example:" \
    "" \
    "  rattle list" \
    "  rattle install rattle-json" \
    "" \
    "This package is NOT affiliated with or endorsed by Anthropic and does" \
    "NOT contain the official Rattle compiler. It is not an official" \
    "Debian or Ubuntu package."

build_deb "$RATTLE_STAGE" "rattle" "$RATTLE_VERSION"

# ---------------------------------------------------------------------------
# Package: rattle-libraries (community library folders)
# ---------------------------------------------------------------------------
echo "==> Building rattle-libraries ${LIBRARIES_VERSION}"
LIBS_STAGE="${STAGE_ROOT}/rattle-libraries"
mkdir -p "${LIBS_STAGE}/usr/share/rattle-libraries" \
         "${LIBS_STAGE}/usr/share/doc/rattle-libraries"

found=0
for lib_dir in "${LIBRARIES_DIR}"/rattle-*/; do
    [ -d "$lib_dir" ] || continue
    lib_name="$(basename "$lib_dir")"
    cp -a "$lib_dir" "${LIBS_STAGE}/usr/share/rattle-libraries/${lib_name}"
    # Never ship VCS data or installed dependencies inside the package.
    rm -rf "${LIBS_STAGE}/usr/share/rattle-libraries/${lib_name}/.git" \
           "${LIBS_STAGE}/usr/share/rattle-libraries/${lib_name}/node_modules"
    echo "    + ${lib_name}"
    found=$((found + 1))
done
if [ "$found" -eq 0 ]; then
    echo "ERROR: no rattle-* library folders found in ${LIBRARIES_DIR}" >&2
    exit 1
fi

# Normalise permissions: directories 0755, files 0644 (scripts stay runnable
# only if they already were — library sources do not need the exec bit).
find "${LIBS_STAGE}/usr/share/rattle-libraries" -type d -exec chmod 0755 {} +
find "${LIBS_STAGE}/usr/share/rattle-libraries" -type f -exec chmod 0644 {} +

[ -f "${LIBRARIES_DIR}/LICENSE" ] && \
    cp "${LIBRARIES_DIR}/LICENSE" "${LIBS_STAGE}/usr/share/doc/rattle-libraries/copyright"
[ -f "${LIBRARIES_DIR}/README.md" ] && \
    cp "${LIBRARIES_DIR}/README.md" "${LIBS_STAGE}/usr/share/doc/rattle-libraries/README.md"

write_control "$LIBS_STAGE" "rattle-libraries" "$LIBRARIES_VERSION" \
    "rattle (>= ${RATTLE_VERSION})" \
    "Community libraries for the Rattle language (unofficial RattleHub)" \
    "A collection of unofficial community library folders for the Rattle" \
    "language (for example rattle-json, rattle-http and rattle-websocket)," \
    "installed under /usr/share/rattle-libraries/. Use the rattle command" \
    "from the rattle package to work with the RattleHub registry:" \
    "" \
    "  rattle list" \
    "  rattle install rattle-json" \
    "" \
    "This package is NOT affiliated with or endorsed by Anthropic and does" \
    "NOT contain the official Rattle compiler. It is not an official" \
    "Debian or Ubuntu package."

build_deb "$LIBS_STAGE" "rattle-libraries" "$LIBRARIES_VERSION"

echo "Done. Packages are in ${POOL_DIR}/main/r/"
echo "Next step (separate): regenerate and sign the APT metadata under apt/dists/."
echo "Reminder: the signing private key must never be committed to this repo."
