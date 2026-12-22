#!/usr/bin/env bash
# build-apt-repo.sh — regenerate signed APT repository metadata for RattleHub.
#
# Layout produced (repo root = parent of packaging/):
#   apt/pool/main/.../*.deb                                  (input, built elsewhere)
#   apt/dists/stable/main/binary-amd64/Packages[.gz]         (amd64 + arch-all)
#   apt/dists/stable/main/binary-all/Packages[.gz]           (arch-all only)
#   apt/dists/stable/Release                                 (apt-ftparchive release)
#   apt/dists/stable/InRelease                               (clearsigned Release)
#   apt/dists/stable/Release.gpg                             (detached signature)
#   apt/rattlehub-archive-keyring.gpg / .asc                 (public key only)
#
# The private signing key NEVER lives in this repository. It is kept in a
# dedicated GnuPG homedir outside the repo:
#   RATTLEHUB_GNUPG_HOME   (default: ~/workspace/private/rattlehub-gnupg)
# If no "RattleHub (Its2Pawan)" secret key exists there yet, one is generated
# (ed25519, sign-only, no passphrase, no expiry) and only its fingerprint is
# printed. Back that homedir up privately: losing it means clients must
# re-trust a new key; leaking it means anyone can sign packages as RattleHub.
#
# Optional override (mainly for testing): RATTLEHUB_APT_DIR=/path/to/apt
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
APT_DIR="${RATTLEHUB_APT_DIR:-$REPO_ROOT/apt}"
GNUPG_HOME="${RATTLEHUB_GNUPG_HOME:-$HOME/workspace/private/rattlehub-gnupg}"
KEY_UID="RattleHub (Its2Pawan)"
SUITE="stable"

for tool in gpg apt-ftparchive gzip awk find; do
    command -v "$tool" >/dev/null 2>&1 || { echo "error: $tool not found in PATH" >&2; exit 1; }
done

mkdir -p "$APT_DIR/pool/main" \
         "$APT_DIR/dists/$SUITE/main/binary-amd64" \
         "$APT_DIR/dists/$SUITE/main/binary-all"
mkdir -p "$GNUPG_HOME"
chmod 700 "$GNUPG_HOME"

TMPDIR_WORK="$(mktemp -d)"
trap 'rm -rf "$TMPDIR_WORK"' EXIT

# --- 1. Signing key (generate once, reuse afterwards) -----------------------
if ! gpg --homedir "$GNUPG_HOME" --batch --list-secret-keys --with-colons "$KEY_UID" 2>/dev/null | grep -q '^sec:'; then
    echo "Generating new ed25519 sign-only key for $KEY_UID in $GNUPG_HOME"
    cat > "$TMPDIR_WORK/key-params" <<EOF
%no-protection
Key-Type: eddsa
Key-Curve: ed25519
Key-Usage: sign
Name-Real: $KEY_UID
Expire-Date: 0
%commit
EOF
    gpg --homedir "$GNUPG_HOME" --batch --pinentry-mode loopback \
        --gen-key "$TMPDIR_WORK/key-params"
fi

FINGERPRINT="$(gpg --homedir "$GNUPG_HOME" --batch --list-secret-keys --with-colons "$KEY_UID" \
    | awk -F: '$1 == "fpr" { print $10; exit }')"
[ -n "$FINGERPRINT" ] || { echo "error: could not determine key fingerprint" >&2; exit 1; }
echo "Signing key fingerprint: $FINGERPRINT"

# Public key exports (binary keyring for signed-by=, armored for humans).
gpg --homedir "$GNUPG_HOME" --batch --export "$FINGERPRINT" \
    > "$APT_DIR/rattlehub-archive-keyring.gpg"
gpg --homedir "$GNUPG_HOME" --batch --armor --export "$FINGERPRINT" \
    > "$APT_DIR/rattlehub-archive-keyring.asc"

# --- 2. Packages indexes ------------------------------------------------------
# Run from the apt/ root so Filename: entries are pool/main/... relative paths.
# binary-amd64 gets amd64 + arch-all stanzas (so clients pinned to
# arch=amd64 still see arch-all packages); binary-all gets arch-all only.
DEB_COUNT="$(find "$APT_DIR/pool" -name '*.deb' -type f | wc -l | tr -d ' ')"
if [ "$DEB_COUNT" -eq 0 ]; then
    echo "warning: no .deb files under $APT_DIR/pool — generating empty indexes;" >&2
    echo "         rerun this script after the .deb files are built." >&2
fi

(cd "$APT_DIR" && apt-ftparchive packages pool) > "$TMPDIR_WORK/Packages.all"

filter_packages() { # $1 = architecture regex, $2 = output file
    awk -v arch="$1" '
        BEGIN { RS = ""; ORS = "\n\n" }
        $0 ~ ("(^|\n)Architecture:[ \t]*(" arch ")[ \t]*(\n|$)") { print }
    ' "$TMPDIR_WORK/Packages.all" > "$2"
    gzip -9 -n -c "$2" > "$2.gz"
}
filter_packages 'amd64|all' "$APT_DIR/dists/$SUITE/main/binary-amd64/Packages"
filter_packages 'all'       "$APT_DIR/dists/$SUITE/main/binary-all/Packages"

# --- 3. Release file ----------------------------------------------------------
# Remove previous Release/signatures first so apt-ftparchive does not hash
# them into the new Release, and write via a temp file outside dists/.
rm -f "$APT_DIR/dists/$SUITE/Release" \
      "$APT_DIR/dists/$SUITE/InRelease" \
      "$APT_DIR/dists/$SUITE/Release.gpg"

cat > "$TMPDIR_WORK/release.conf" <<'EOF'
APT::FTPArchive::Release {
  Origin "RattleHub";
  Label "RattleHub";
  Suite "stable";
  Codename "stable";
  Architectures "amd64 all";
  Components "main";
  Description "RattleHub APT repository";
};
EOF
apt-ftparchive -c "$TMPDIR_WORK/release.conf" release "$APT_DIR/dists/$SUITE" \
    > "$TMPDIR_WORK/Release"
mv "$TMPDIR_WORK/Release" "$APT_DIR/dists/$SUITE/Release"

# --- 4. Sign ------------------------------------------------------------------
GPG_SIGN=(gpg --homedir "$GNUPG_HOME" --batch --yes --pinentry-mode loopback
          --digest-algo SHA256 --local-user "$FINGERPRINT")
"${GPG_SIGN[@]}" --clearsign \
    --output "$APT_DIR/dists/$SUITE/InRelease" \
    "$APT_DIR/dists/$SUITE/Release"
"${GPG_SIGN[@]}" --armor --detach-sign \
    --output "$APT_DIR/dists/$SUITE/Release.gpg" \
    "$APT_DIR/dists/$SUITE/Release"

echo "Done: $DEB_COUNT .deb file(s) indexed."
echo "  $APT_DIR/dists/$SUITE/main/binary-amd64/Packages (+ .gz)"
echo "  $APT_DIR/dists/$SUITE/main/binary-all/Packages (+ .gz)"
echo "  $APT_DIR/dists/$SUITE/Release, InRelease, Release.gpg"
echo "  $APT_DIR/rattlehub-archive-keyring.gpg, rattlehub-archive-keyring.asc"
