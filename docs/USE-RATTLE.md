# How to Use the Rattle Language

A practical, beginner-friendly guide — with the honest status first.

> **Unofficial guide by Its2Pawan.** Rattle is Anthropic's research-preview
> language. This guide and the RattleHub registry are not affiliated with
> Anthropic. Nothing here has been compiled or proved with the Rattle
> compiler yet; the examples run today because Rattle's dialect is a subset
> of Rust, so plain `rustc` can compile them.

## What is Rattle?

Rattle is a systems programming language from Anthropic that looks a lot like
Rust — but with one big twist: your functions carry **contracts**, and you
**prove** that your code keeps them.

A normal Rust function only says what types go in and out. A Rattle function
can also say what must be true before it runs (`requires`) and what it
guarantees when it finishes (`ensures`). Read a contract as: "Give me a
width greater than zero, and I guarantee every pixel ends up holding its row
number — and I will never panic." That is not a comment or a test. It is a
claim the toolchain checks with a mathematical proof, written in **AnTT**,
Rattle's companion proof assistant (see the FAQ below).

The long-term goal is *end-to-end verification*: the proof about your
contracts should carry all the way down through the compiler's intermediate
representation (MIR) and its verified backends to the actual x86 Linux
executable bytes. Treat the project's speed goals (10x faster debug builds,
under-100ms incremental builds) as goals, not results you can rely on today.

**The honest status, up front:** Rattle is a **research preview**. It is
**not maintained**, it does **not accept contributions**, it has **not been
security audited**, and it has **known holes**. There are no releases and no
prebuilt binaries — source only. The language and standard library are
incomplete: no package manager, no proc macros, no build scripts, and most
library functions do not have functional contracts yet. It runs only on
**x86-64 Linux**.

## When to use it / when not to

**Good reasons to use Rattle:**

- **Learning verified programming** — contracts, loop invariants, and
  machine-checked proofs in a Rust-like language.
- **Research** — how a dependently-typed language, a proof assistant, and
  verified compiler backends fit together.
- **Small verified-core experiments** — prove a small piece of logic correct
  against a written spec.
- **Reading the examples** — `chunks`, `exprc`, `ray_tracer`, `rounding`,
  `zlib` in the source repo.

**Do not use Rattle for:**

- **Production or deployment of any kind.** The project says this explicitly.
- **Anything security-critical**, or verifying untrusted code.
- **Cross-platform software.** x86-64 Linux only.
- **Normal application development** or anything with a deadline.

In one line: **use Rattle to learn and experiment; use Rust to ship.**

## Step 1: Install the rattle CLI

The `rattle` CLI finds and installs libraries from RattleHub (15 libraries
today). You need **Node.js 18 or newer**; the setup script installs Node.js
20 for you if yours is older.

On Debian or Ubuntu, run the one-command setup:

```bash
curl -fsSL https://its2pawan.github.io/rattlehub/setup.sh | sudo bash
```

This adds the signed RattleHub APT source and installs the `rattle` package.
After that, plain APT works too:

```bash
sudo apt install rattle
rattle list
```

If `rattle list` shows the libraries, the CLI is installed correctly.

## Step 2: Get a library

```bash
rattle search          # browse / search packages, choose to install
rattle info rattle-json
rattle install rattle-json
```

`rattle search` shows matching packages and lets you pick one to install
right there. `rattle install <name>` downloads the package and verifies its
SHA-256 checksum before copying files.

## Step 3: Write your first Rattle program

Save this as `main.rs`. It is a small bank withdrawal whose promise is
written as a contract:

```rust
//! First Rattle-style program: a bank withdrawal with a contract.
//!
//! Rattle is a Rust dialect, so this plain-Rust version compiles and runs
//! with `rustc` today. The `requires:` / `ensures:` lines below are doc
//! comments (the style used in our rattle-queue library): rustc does not
//! prove them. In a real Rattle `.rt` file the same contract is written as
//! clauses in the signature — `requires { ... }` / `ensures { ... }` — and
//! the Rattle compiler checks it with a proof. That proof has not been run
//! for this example.

/// Withdraw `amount` from `balance`, returning the new balance.
///
/// requires: `amount > 0`
/// ensures: on `Some(new_balance)`, `new_balance + amount == balance`
///          (money is neither created nor lost, and the balance drops);
///          on `None`, `amount > balance` and nothing is withdrawn.
fn withdraw(balance: u64, amount: u64) -> Option<u64> {
    if amount > balance {
        None
    } else {
        Some(balance - amount)
    }
}

fn main() {
    let balance: u64 = 1_000;

    match withdraw(balance, 250) {
        Some(new_balance) => {
            assert_eq!(new_balance + 250, balance); // the `ensures` promise
            println!("Withdrew 250, new balance: {}", new_balance);
        }
        None => println!("Withdrawal refused: not enough balance"),
    }

    match withdraw(balance, 5_000) {
        Some(new_balance) => println!("Withdrew 5000, new balance: {}", new_balance),
        None => println!("Withdrawal of 5000 refused: balance stays {}", balance),
    }
}
```

Compile and run it:

```sh
rustc --edition 2021 main.rs -o main && ./main
```

Output (verified):

```text
Withdrew 250, new balance: 750
Withdrawal of 5000 refused: balance stays 1000
```

The contract has two sides. `requires` is what the caller must guarantee
before the call — here, a positive amount. `ensures` is what the function
promises in return. In real Rattle (`.rt` files) these clauses live in the
function signature and the compiler proves them; here they are doc comments,
so `rustc` runs the program, but no Rattle proof has been checked yet.

## Step 4: Use a library — `rattle-json` parse example

Libraries are plain Rust (std only, zero external crates), so today you use
one with plain `rustc` — no Cargo needed. Save this as `main.rs`:

```rust
use rattle_json::{parse, Value};

fn main() {
    let value = parse(r#"{"name":"Pawan","age":25,"tags":["rust","json"]}"#)
        .expect("valid JSON");
    println!("name = {}", value.get("name").and_then(Value::as_str).unwrap_or("?"));
    println!("age = {:?}", value.get("age").and_then(Value::as_i64));
    println!("first tag = {}", value.get("tags")
        .and_then(|t| t.get_index(0))
        .and_then(Value::as_str).unwrap_or("?"));
    println!("compact: {}", value.to_string());
    println!("pretty:\n{}", value.to_pretty(2));
}
```

Build and run (from the `rattle-libraries` folder):

```bash
rustc --edition 2021 --crate-type rlib --crate-name rattle_json \
  rattle-json/src/lib.rs -o /tmp/librattle_json.rlib
rustc --edition 2021 main.rs \
  --extern rattle_json=/tmp/librattle_json.rlib -o /tmp/main
/tmp/main
```

Output (verified):

```text
name = Pawan
age = Some(25)
first tag = rust
compact: {"name":"Pawan","age":25,"tags":["rust","json"]}
pretty:
{
  "name": "Pawan",
  "age": 25,
  "tags": [
    "rust",
    "json"
  ]
}
```

Every library ships a runnable `examples/basic.rs` built exactly this way —
copy its header commands for any other library (hyphens become underscores:
`rattle-json` → `rattle_json`).

## Step 5: Test a library with `rustc --test`

Each library keeps its unit tests inside `src/lib.rs`, so one command
compiles and runs them — the exact command `run-tests.sh` uses:

```bash
rustc --edition 2021 --test rattle-json/src/lib.rs -o /tmp/rattle-json-test-bin
/tmp/rattle-json-test-bin
# test result: ok. 28 passed; 0 failed

./run-tests.sh   # all libraries at once
```

> **Honest status:** this is a `rustc` logic test, not compiler proof. It
> does **not** prove anything with the Rattle compiler, and contract lines
> in doc comments are documentation only until a Rattle build checks them.

## Step 6: Write your own package and publish it (fork + PR)

Your package lives in **your own public GitHub repository**; the registry
only stores metadata plus a SHA-256 checksum.

```text
rattle-my-package/
├── rattlehub.json      manifest (name, version, repo, tests, status, license)
├── README.md           what it does, and honestly how it was tested
├── BUILD.bazel         rattle_library target
├── LICENSE
├── src/lib.rs          source, tests included
└── examples/basic.rs   runnable example (recommended)
```

1. Scaffold: `rattlehub init rattle-my-package` (name must be
   `rattle-<name>`), or copy the registry `template/` folder.
2. Write `src/lib.rs`, run the Step 5 test command until green, put the
   **real** test count and status in `rattlehub.json` and the README.
3. Push to your public GitHub repo **before** publishing.
4. Publish by fork + pull request, or let the CLI do it:
   `rattlehub publish --dry-run --folder ./rattle-my-package` then
   `rattlehub publish --auto --folder ./rattle-my-package`.
   Live only after a maintainer merges the PR.

Full walkthrough: [Publishing to RattleHub by Fork + Pull Request](FORK-PUBLISH.md).

## If you want the real Rattle compiler

There are no releases, tags, or prebuilt binaries — source only, and
building it is a serious job.

**Machine you need (documented):** 12 cores, 32 GiB RAM, bootstrap takes
**4–6 hours**. A healthy run can stay silent for up to an hour. Rebuilding
after an edit takes about 45 minutes. Result: `build/rattle` under `rattle/`.

**You also need:** x86-64 Linux with AVX2; for running programs 16 GiB RAM,
~10 GB disk, gcc, Bazelisk as `bazel`; for building additionally rustup,
Bash 4.4+, GNU coreutils 8.31+, and the sibling `x86-model` folder.
Pinned versions: Bazel **9.3.1** (`rattle/.bazelversion`), Rust
**nightly-2026-08-15** minimal profile (`antt/rust-toolchain.toml`).

Exact bootstrap commands (from `rattle/README.md`, "Building from source",
run inside the `rattle/` folder):

```sh
(cd ../antt && rustup target add x86_64-unknown-linux-musl)
./bootstrap.sh
```

This builds AnTT with Cargo, uses AnTT to build a first compiler, then
rebuilds the compiler with itself four times, checking the last two builds
match byte for byte. The final executable is not itself verified.

**Free GitHub Actions runner?** You can try, but a free runner is much
smaller than 12 cores / 32 GiB, so it may fail or run out of memory/time.
A big VPS meeting the documented specs is the realistic option.

## Using Rattle for a Discord bot

Short answer: the protocol logic for a Noor-style bot is ready and tested,
but a real live Discord connection from Rattle is **not possible yet**,
because the TLS layer does not exist.

**Ready (protocol logic, rustc-tested, std-only):**

- `rattle-discord` — gateway opcodes/intents, Identify/Heartbeat/Resume
  payloads, envelope parsing, REST request building, embeds.
- `rattle-websocket` — RFC 6455 handshake and frames; caller owns socket.
- `rattle-lavalink` — Lavalink v4 client logic for Noor.
- `rattle-queue` — full playback-queue core.

**Missing — TLS (design only):** Discord needs `https`/`wss`, both need TLS.
`rattle-tls` defines the interface and hostname validation only; no
handshake, encryption, or certificate verification yet. FFI plan: wrap
rustls in a small Rust C-ABI shim declared to Rattle as FFI axioms — proofs
stop at that boundary.

**Bottom line for Noor:** keep Noor on its current stack. The Rattle
libraries are a tested foundation ready to wire up once a real compiler is
built and the TLS backend exists.

## FAQ

### What does "verified" actually mean here?

The toolchain checks a mathematical proof that your code satisfies the
contracts you wrote, aiming to extend down to the final x86 executable
bytes. It does **not** mean "guaranteed correct and safe": the frontend is
trusted not proved, the final executable is not itself verified, proofs end
at a model of x86/Linux, there are known holes (stale caches, custom
axioms, weak contracts), and an FFI contract is an unproved axiom.

### What is AnTT?

AnTT is the dependent type theory and proof assistant Rattle's contracts and
proofs are written in — specs in `specs/Lib.antt`, proofs in `proofs/`.
Agda-like syntax, cubical core; a proof is a term whose type is the
statement. Expect a real learning curve; writing the spec and closing proof
goals is most of the work.

### How is Rattle different from Rust?

Contracts and proofs on top of Rust-like syntax; operations like `+` and
indexing generate proof goals; proof-friendly style is pushed hard; missing
pieces (no package manager, proc macros, `asm!`); one platform (x86-64
Linux); and maturity — Rust ships, Rattle is an unmaintained research
preview.

### Why is building the compiler so hard?

Nothing to download except source. Bootstrap is 4–6 hours on 12 cores with
32 GiB RAM, pinned tool versions, and long silent stretches. You need a
large Linux workstation or big VPS before your first line.

### Will it run on Windows, Mac, or ARM?

No. x86-64 Linux only, no glibc. No Windows, macOS, ARM, mobile, or Wasm.

### Is it safe to use in production?

No — explicitly not. Research preview, not maintained, not security
audited, known holes. Learn and experiment with it; ship in a maintained
language.
