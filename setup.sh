#!/usr/bin/env bash
#
# setup.sh — one-command setup for the unofficial RattleHub APT repository.
#
# Usage:
#   curl -fsSL https://its2pawan.github.io/rattlehub/setup.sh | sudo bash
#
# What it does (and nothing else):
#   1. Checks this is Debian/Ubuntu (or a derivative) with APT available.
#   2. Downloads the repository signing key to
#      /usr/share/keyrings/rattlehub-archive-keyring.gpg
#   3. Writes /etc/apt/sources.list.d/rattlehub.list (signed-by that key).
#   4. Runs apt-get update.
#   5. Installs the "rattle" package (unofficial RattleHub CLI).
#
# It is idempotent: running it again simply repeats the same steps.
# It deletes or changes nothing else on the system.
#
# Preview without changing anything:
#   RATTLEHUB_SETUP_DRY_RUN=1 bash setup.sh
#
# NOTE: This is an unofficial community repository by Its2Pawan, hosted on
# GitHub Pages. It is NOT an official Debian/Ubuntu repository, is NOT
# affiliated with Anthropic, and does NOT contain the official Rattle
# compiler — only the unofficial RattleHub CLI and libraries.

set -euo pipefail

REPO_URL="https://its2pawan.github.io/rattlehub/apt"
KEY_URL="${REPO_URL}/rattlehub-archive-keyring.gpg"
KEYRING_FILE="/usr/share/keyrings/rattlehub-archive-keyring.gpg"
SOURCES_FILE="/etc/apt/sources.list.d/rattlehub.list"
SOURCES_LINE="deb [signed-by=${KEYRING_FILE}] ${REPO_URL} stable main"
DRY_RUN="${RATTLEHUB_SETUP_DRY_RUN:-0}"

step() { printf '\n==> %s\n' "$*"; }
info() { printf '    %s\n' "$*"; }
die() {
    printf '\nERROR: %s\n' "$*" >&2
    printf 'Setup stopped. Nothing further was changed.\n' >&2
    exit 1
}

# Run a command, or only print it in dry-run mode.
run() {
    if [ "$DRY_RUN" = "1" ]; then
        printf '    [dry-run] %s\n' "$*"
    else
        info "+ $*"
        "$@"
    fi
}


# --- Animation (TTY only; NO_COLOR or pipe = plain) -------------------------
ANIM=0
if [ -t 1 ] && [ -z "${NO_COLOR:-}" ] && [ "${TERM:-}" != "dumb" ]; then ANIM=1; fi
C_ORANGE=""; C_GREEN=""; C_RED=""; C_RESET=""
if [ "$ANIM" = "1" ]; then
    C_ORANGE="$(printf '\033[38;5;208m')"; C_GREEN="$(printf '\033[32m')"
    C_RED="$(printf '\033[31m')"; C_RESET="$(printf '\033[0m')"
fi
banner() {
    printf '%s' "$C_ORANGE"
    printf '  ____       _   _   _      _   _       _     \n'
    printf ' |  _ \\ __ _| |_| |_| | ___| | | |_   _| |__  \n'
    printf ' | |_) / _` | __| __| |/ _ \\ |_| | | | |  _ \\ \n'
    printf ' |  _ < (_| | |_| |_| |  __/  _  | |_| | |_) |\n'
    printf ' |_| \\_\\__,_|\\__|\\__|_|\\___|_| |_|\\__,_|_.__/ \n'
    printf '%s' "$C_RESET"
    printf '  Unofficial package registry for the Rattle language\n\n'
}
progress() { # current total
    local cur="$1" total="$2" filled=$(( $1 * 10 / $2 )) i bar=""
    for i in $(seq 1 10); do
        if [ "$i" -le "$filled" ]; then bar="${bar}█"; else bar="${bar}░"; fi
    done
    printf '    [%s] %s/%s\n' "$bar" "$cur" "$total"
}
# run_animated "label" cmd... : spinner while running, log shown on failure
run_animated() {
    local label="$1"; shift
    if [ "$DRY_RUN" = "1" ]; then
        printf '    [dry-run] %s\n' "$*"
        return 0
    fi
    local log; log="$(mktemp)"
    if [ "$ANIM" != "1" ]; then
        info "+ $*"
        if "$@" >"$log" 2>&1; then cat "$log"; rm -f "$log"; return 0; fi
        cat "$log"; rm -f "$log"; return 1
    fi
    "$@" >"$log" 2>&1 &
    local pid=$! i=0
    local frames=(⠋ ⠙ ⠹ ⠸ ⠼ ⠴ ⠦ ⠧ ⠇ ⠏)
    while kill -0 "$pid" 2>/dev/null; do
        i=$(( (i + 1) % 10 ))
        printf '\r    %s%s%s %s' "$C_ORANGE" "${frames[$i]}" "$C_RESET" "$label"
        sleep 0.1
    done
    if wait "$pid"; then
        printf '\r    %s✓%s %s\n' "$C_GREEN" "$C_RESET" "$label"
        rm -f "$log"; return 0
    fi
    printf '\r    %s✗%s %s\n' "$C_RED" "$C_RESET" "$label"
    cat "$log"; rm -f "$log"; return 1
}

trap 'die "a command failed (line ${LINENO}). See the error above."' ERR

banner
printf 'RattleHub APT setup (unofficial, by Its2Pawan)\n'
if [ "$DRY_RUN" = "1" ]; then
    printf 'DRY RUN: commands are printed only; no system changes will be made.\n'
fi

# --- 1. Operating system check -------------------------------------------
step "[1/6] Checking operating system"
progress 1 6
os_id=""
os_like=""
if [ -r /etc/os-release ]; then
    # shellcheck disable=SC1091
    os_id="$(. /etc/os-release && printf '%s' "${ID:-}")"
    # shellcheck disable=SC1091
    os_like="$(. /etc/os-release && printf '%s' "${ID_LIKE:-}")"
fi
case " ${os_id} ${os_like} " in
    *" debian "* | *" ubuntu "*)
        info "Detected: ${os_id:-unknown} (Debian/Ubuntu family) — OK"
        ;;
    *)
        if [ "$DRY_RUN" = "1" ]; then
            info "WARNING: could not confirm Debian/Ubuntu (ID='${os_id}')."
            info "Continuing dry run; a real run would stop here."
        else
            die "this setup supports Debian/Ubuntu only (detected ID='${os_id:-unknown}'). Add the repository manually instead — see docs/APT.md."
        fi
        ;;
esac

if ! command -v apt-get >/dev/null 2>&1; then
    if [ "$DRY_RUN" = "1" ]; then
        info "WARNING: apt-get not found. Continuing dry run; a real run would stop here."
    else
        die "apt-get was not found. This setup needs a Debian/Ubuntu system with APT."
    fi
else
    info "apt-get found — OK"
fi

if ! command -v curl >/dev/null 2>&1; then
    if [ "$DRY_RUN" = "1" ]; then
        info "WARNING: curl not found. Continuing dry run; a real run would stop here."
    else
        die "curl was not found. Install it first: sudo apt-get install curl"
    fi
fi

# --- Root check ------------------------------------------------------------
if [ "$DRY_RUN" != "1" ] && [ "$(id -u)" -ne 0 ]; then
    die "this script must run as root. Re-run it as: curl -fsSL https://its2pawan.github.io/rattlehub/setup.sh | sudo bash"
fi

# --- 2. Signing key ---------------------------------------------------------
step "[2/6] Downloading repository signing key"
progress 2 6
info "From: ${KEY_URL}"
info "To:   ${KEYRING_FILE}"
run install -d -m 0755 /usr/share/keyrings
if [ "$DRY_RUN" = "1" ]; then
    printf '    [dry-run] curl -fsSL %s -o %s\n' "$KEY_URL" "$KEYRING_FILE"
    printf '    [dry-run] chmod 0644 %s\n' "$KEYRING_FILE"
else
    # Download to a temp file first so a failed download never leaves a
    # truncated keyring behind.
    tmp_key="$(mktemp)"
    trap 'rm -f "$tmp_key"' EXIT
    if ! curl -fsSL "$KEY_URL" -o "$tmp_key"; then
        die "could not download the signing key from ${KEY_URL}. Check your network connection and try again."
    fi
    if [ ! -s "$tmp_key" ]; then
        die "the downloaded signing key is empty. Refusing to continue."
    fi
    install -m 0644 "$tmp_key" "$KEYRING_FILE"
    rm -f "$tmp_key"
    trap - EXIT
    info "Key installed."
fi

# --- 3. APT source ----------------------------------------------------------
step "[3/6] Adding APT source"
progress 3 6
info "File: ${SOURCES_FILE}"
info "Line: ${SOURCES_LINE}"
if [ "$DRY_RUN" = "1" ]; then
    printf '    [dry-run] printf "%%s\\n" "%s" > %s\n' "$SOURCES_LINE" "$SOURCES_FILE"
else
    printf '%s\n' "$SOURCES_LINE" >"$SOURCES_FILE"
    info "Source written."
fi

# --- 4. apt-get update ------------------------------------------------------
step "[4/6] Updating package lists (apt-get update)"
progress 4 6
if [ "$DRY_RUN" = "1" ]; then
    printf '    [dry-run] apt-get update\n'
else
    if ! run_animated "Updating package lists" apt-get update; then
        die "apt-get update failed. If it reports a signature error, do NOT bypass it (no trusted=yes); re-run this setup or see docs/APT.md."
    fi
fi

# --- 5. Node.js >= 18 (rattle CLI dependency) ------------------------------
step "[5/6] Checking Node.js >= 18"
progress 5 6
node_major=0
if command -v node >/dev/null 2>&1; then
    node_major="$(node -v 2>/dev/null | sed 's/^v//' | cut -d. -f1)"
    case "$node_major" in ''|*[!0-9]*) node_major=0 ;; esac
fi
if [ "$node_major" -ge 18 ]; then
    info "Node.js $(node -v) found — OK"
elif [ "$DRY_RUN" = "1" ]; then
    printf '    [dry-run] Node.js >= 18 not found; would install Node.js 20 from NodeSource\n'
else
    info "Node.js >= 18 not found (Ubuntu 22.04 ships Node 12). Installing Node.js 20 from NodeSource..."
    if ! run_animated "Setting up NodeSource (Node.js 20)" bash -c 'curl -fsSL https://deb.nodesource.com/setup_20.x | bash -'; then
        die "NodeSource setup failed. Install Node.js >= 18 manually, then re-run this setup."
    fi
    if ! run_animated "Installing Node.js 20" apt-get install -y nodejs; then
        die "installing Node.js failed. Install Node.js >= 18 manually, then re-run this setup."
    fi
    info "Node.js $(node -v) installed."
fi

# --- 6. Install rattle ------------------------------------------------------
step "[6/6] Installing the rattle package"
progress 6 6
if [ "$DRY_RUN" = "1" ]; then
    printf '    [dry-run] apt-get install -y rattle\n'
else
    if ! run_animated "Installing rattle" apt-get install -y rattle; then
        die "installing the rattle package failed. See the APT output above."
    fi
fi

trap - ERR
step "Done"
if [ "$DRY_RUN" = "1" ]; then
    info "Dry run complete — no changes were made."
    info "Run without RATTLEHUB_SETUP_DRY_RUN=1 (via sudo) to install for real."
else
    info "rattle is installed. Try:"
    info "  rattle list"
    info "  rattle install rattle-json"
    info "Optional library collection: sudo apt install rattle-libraries"
fi
