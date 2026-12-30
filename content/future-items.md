# Future items and accepted developer tooling

This document records implemented developer tooling and ideas that should wait
until after the first successful live-system boot. The debug shell and typed
hooks below are implemented and covered by dedicated end-to-end tests.

## Implemented: interactive debug shell

Package authors need a way to inspect a real build environment, reproduce a
failure, and test a fix without rebuilding every source file after each edit.

```sh
pkg debug-shell foobar
pkg debug-shell --phase compile foobar
pkg debug-shell --resume foobar
pkg debug-shell --export ./fixes --resume foobar
pkg debug-shell --remove-tree foobar
```

A debug shell uses the same declared dependencies, environment variables,
paths, source pins, and sandbox restrictions as an ordinary build. It has no
network access and cannot modify the live installed root. Build logs and
generated configuration remain available in its workspace.

`--phase` runs successful prerequisite phases and enters the shell before the
named phase. `compile` is the user-facing name for the internal build phase.
A failed phase leaves the workspace available for inspection and resume.

Workspaces persist after the shell exits. `--resume` neither wipes nor
refetches them. Only `--remove-tree` deliberately removes the workspace.
Resuming after package identity, options, dependencies, or recipe inputs have
changed must produce an error rather than silently using stale state.

Incremental compilation is permitted only inside this development workspace.
Interactive output must never enter the artifact cache, become an installed
package, or be published as a verified build. After finding a fix, the author
must run an ordinary pristine build to validate and package it.

Export produces reviewable unified diffs against the original source and the
original recipe. Source patches belong in the recipe's `files/` directory and
must be covered by the normal pinned-source and clean-build path. Export must
not create a separate patch package.

## Implemented: typed transaction hooks

Packages need shared maintenance and state operations after their files change. Examples
include rebuilding font, MIME, and icon caches, refreshing the dynamic
loader cache, and (added by the post-v15 config & hooks amendment, spec §7.12.1)
ensuring declared groups/users exist and managing OpenRC runlevel enablement links
via `[[hooks.openrc_services]]`. Live daemon start/stop/restart inside hooks, Simmer
candidate apply, initramfs generation, and arbitrary maintainer shell commands
remain outside the typed hook operation set.

Recipes declare operations, not shell commands:

```toml
[hooks]
operations = ["font-cache", "mime-cache", "desktop-database", "glib-schemas"]
```

Yakimo owns and reviews each operation's implementation. The operation set is
`ldconfig`, `font-cache`, `mime-cache`, `icon-cache`, `desktop-database`, and
`glib-schemas`. Operations are
idempotent, have a centrally defined order, and run once per transaction or
build plan even when several packages request them. Activation, removal,
autoremove, undo, and same-identity rebuilds must all reconcile the relevant
state.

Hooks run after the package-state commit, without network access. They see the
selected target root rather than the host root and receive only the filesystem
write access required by the operation. Standard output, standard error, and
failures are logged in a readable, persistent location.

A hook failure does **not** roll back an already activated package set or make
the database pretend that activation did not happen. The transaction command
reports the failure, Yakimo records the outstanding operation, and later
operations still run. These commands inspect and retry outstanding work:

```sh
pkg hooks status
pkg hooks retry
```

A successful retry clears the recorded failure and does not create a package
transaction generation. Undo reruns applicable hooks; it does not attempt to
reverse arbitrary changes made by hook programs.

## Deferred until after the first live-system boot: ABI checking

A maintainer tool should compare old and new libraries for removed or added
symbols, changed symbol versions, function signatures where debug information
permits, public structure layout, sonames, and ELF dependencies:

```sh
pkg abi-diff libfoobar-2.0 libfoobar-2.1
```

The argument order is always old, then new. The report should distinguish
probably breaking, probably additive, and uncertain changes. Added symbols do
not by themselves require rebuilds, and unchanged symbols do not prove
compatibility. Tests and upstream knowledge remain necessary.

The existing scanner's soname, symbol-version, and header fingerprints remain
the lightweight build-time mechanism. For deep analysis, evaluate existing
tools such as libabigail before implementing DWARF and type-layout analysis in
Yakimo. The tool may inform maintainer review and rebuild planning, but must
not automatically suppress a conservative rebuild.

## Deferred until after the first live-system boot: kernel packages

Different users need different kernel policies, but every additional variant
adds patch, configuration, module, and hardware-testing work. Start with one
reliably booting kernel. Then consider distinct, parallel-installable packages
for LTS and current stable kernels. Release candidates belong in an explicitly
experimental channel. Hardened and CachyOS variants require their own patchset
maintenance and should follow only when they can be supported and tested.

GRUB and Limine can already present entries for several Linux kernels. Each
entry must select the matching kernel image, initramfs, microcode, modules,
and arguments. Keep a known-good entry, protect the running kernel, and never
remove the last bootable kernel. Test every supported variant with the
installed DKMS modules on real hardware.

## Base images and installer

A development stage 3 path now exists. `image/build-stage3.sh` builds a fresh
base root in the Debian container, including the static package manager, package
store and database, recipes, base userspace, compiler, networking, Git, init
system, wireless regulatory data, and Intel Wi-Fi firmware. It excludes the
kernel, build workspaces, runtime state, and external cache links.
`e2e/stage3.sh` verifies and extracts the archive, checks the included wireless
files and service policy, uses the archive's own `pkg` to install Linux, and
boots the result in QEMU.
The tested archive and its SHA-256 file are available from the
[`yakimo-stage3` Yakimo release](https://github.com/asizeland/yakimo-stage3/releases/tag/Yakimo).
The archive has a SHA-256 checksum, not yet a signed release manifest. The ASUS
test machine has booted the published base into its root console. Full physical
validation remains outstanding: Intel Wi-Fi service integration, package
install/undo checks, and graphics firmware still need work. The dedicated
installer remains deferred until that installed system is stable.

Build the installer from this known-working base rather than as a substitute for
proving the bootstrap. A FreeBSD-style installer can offer a short text flow:
identify the target disk, show the destructive plan and require confirmation,
partition and mount, extract the base image, configure accounts, hostname and
networking, select services and optional packages, generate the required
initramfs/microcode setup, and install a bootloader entry while preserving a
recovery entry. A small live image must supply the installer and its base
payload. Include a rescue shell and clear error reporting.

Do not compile the distribution on every installing machine by default. A source
build can remain a developer mode, but normal installation should consume the
verified base image. Extend the same image-building path to produce VM images
and installation ISOs so all three formats test the same package set.

## Deferred design proposal: clean build scratch by default

Today `pkg` keeps every build's `*-scratch` workspace after normal installs. On
the reference Dell laptop these accumulated to ~15 GB across 188 scratch
directories (`gcc-scratch` ~3.1 GB, `linux-scratch` ~2.7 GB) on top of a small
source/artifact cache. For desktop and gaming users, retaining every build tree
costs substantial disk space without helping normal package installs.

Key rationale: cache hits come from the **artifact cache and store** (keyed by
ABI/option tags), not from build scratch, and new package versions unpack fresh
source anyway. Cleaning successful builds' scratch therefore does not slow down
ordinary installs or updates. It also reduces SSD write amplification because
unflushed object-file pages can be discarded before writeback rather than flushed
to NAND only to be deleted later. (Reducing disk I/O *during* compilation itself
is a separate concern — e.g. tmpfs build roots trading RAM/swap pressure.)

Proposed behaviour (requires a specification amendment to build-phase lifecycle
and `pkg clean` before changing code):

- Clean a package's scratch **only after its store commit and activation succeed**.
  Never delete scratch for failed `build`, `check`, scanner-gate, or activation
  failures — keep those trees for debugging.
- When a failure leaves scratch behind, print the workspace path, how to inspect
  or resume it (`pkg debug-shell`), and how to clean it. Bound retained failure
  scratch: prune older scratch for the same package name when a new build of that
  package succeeds, and/or expire retained scratch after a configured age.
- Opt-in retention for manual debugging: `--keep-scratch` on `pkg build` /
  `pkg install`, `[build] keep_scratch = true` in `/etc/pkg/config.toml`, and
  always retain workspaces for explicit `pkg debug-shell` sessions.
- Add `pkg clean --build` (or `--scratch`) to reclaim retained build workspaces on
  demand, and report retained build-scratch size in `pkg clean` output alongside
  store and cache reclamation.
- Concurrency guardrail: key scratch directories by build/job identity (not only
  `<name>-scratch`) so with `max_pkg_jobs > 1` one worker never deletes another
  worker's active tree, and only remove a tree when no active job or
  `debug-shell` session references it.

## Proposed direction: system-aware map (declarative machine map)

Owner-clarified meaning of "system aware map": primarily a **declarative map of a
machine's desired system state** (interpretation 3 below), with the related
hardware-aware package map (interpretation 2) also viewed by the owner as well
aligned with the project's direction. A lower-priority query-view idea
(interpretation 1) is noted only for later. Nothing here is implemented yet;
amend the package-manager specification before adding new on-disk state.

### 1. System-aware declarative machine/environment map (owner's intended meaning)

Maps a named machine or reusable profile to its desired package set, build
options, enabled services, and imported `/etc` configuration files. Several
machines can share one declared map (e.g. "laptop-dev" or "desktop-gaming"),
receive small per-machine overrides where needed, and report how their live
installed state differs from the map (drift / diff report) or converge toward
it through normal `pkg` transactions.

Why it fits Yakimo's existing pieces:
- Reuse `pkg`'s resolver and transaction pipeline for convergence: applying a
  map goes through ordinary package-set commits, store activation, and DB
  updates so history and `pkg undo` keep working — never side-channel file edits.
- Compose with declarative mechanisms already implemented:
  - imported `/etc` configs (`/etc/pkg/config.d/*.toml` + `pkg config apply`),
    where entries state destination path and literal file text without Nix-like
    option/type checking (matches owner's stated preference for simple text);
  - declarative state hooks (`[[hooks.groups]]`, `[[hooks.users]]`,
    `[[hooks.openrc_services]]`) for accounts and OpenRC enablement links, which
    already run post-sequence from installed package sidecars;
  - existing `pkg profile` concept — decide whether machine maps extend `pkg
    profile` or form a thin layer above it rather than duplicating profiles.

Key design constraints to preserve when designing:
- Keep it simpler than Nix: plain declarative text/TOML with explicit paths and
  content, shallow per-machine overrides at most, no deep module inheritance or
  type-lattice validation in `pkg`.
- Conffile semantics stay authoritative: user-modified conffiles (Part A) must
  never be silently overwritten by map convergence. Drift reporting should
  distinguish "managed by map and differs from desired content" from "user
  conffile intentionally preserved by `pkg`".
- Ownership boundary is explicit: define which packages/services a map manages
  so applying a map never unexpectedly `remove`s or `autoremove`s packages the
  user installed by hand outside the map, unless the user asks for strict mode.
- Drift check (`status`/`diff`) is read-only and side-effect free; `apply` is
  transactional and reports exactly which packages/configs/services will change
  before committing.

Open questions for when revisited: map file location and format
(`/etc/pkg/maps/<name>.toml` vs repository-provided maps plus local overrides),
exact interplay with `pkg profile`, whether services are declared per map or
rely purely on `openrc_services` hooks, and how drift handles manual local edits
to map-managed packages between applies.

### 2. Hardware-aware package/driver map (also aligned with project)

Maps hardware identity on a machine (PCI/USB vendor:device IDs, kernel
`modules.alias` modaliases, ACPI/device-tree compatible strings, CPU features)
to candidate kernel modules, firmware packages, and graphics/display driver
recipes. Useful directly for the live USB image builder and the FreeBSD-style
installer: select hardware-matched driver/firmware packages offline, verify
boot-critical drivers are present before committing an install, and tailor
images to target machines without bundling every firmware blob. Open questions:
curated recipe metadata vs generated mapping, keeping mappings current across
kernel/recipe `watch.toml` bumps, and safe offline fallback plus explicit
warning on unknown hardware. A natural consumer could be the declarative map in
section 1 (hardware map feeding package choices into a machine's desired map).

### 3. Lower-priority later idea: live-system query map (interpretation 1)

Owner views this as a smaller detail for later. A derived read-only view/index
relating packages, store paths, files, conffiles, hooks, services, and ABI links
for faster or richer queries and pre-transaction impact previews. If ever built,
treat it purely as a rebuildable cache/view over the SQLite DB and store
manifests — never a second source of truth.

## Rejected: rename recipe metadata to `.pkg` and `.watch`

Keep the established layout:

```text
foobar/
├── pkg-meta.toml
├── watch.toml
└── files/
    └── 0001-fix-something.patch
```

`pkg-meta.toml` and `watch.toml` describe their purpose and format. `.pkg`
would suggest a package artifact, while `.watch` hides the TOML format.
Renaming would also require changes to every recipe, parser, repository tool,
and documentation example without adding capability. Recipe directories and
`files/` already provide the desired organization for patches.
