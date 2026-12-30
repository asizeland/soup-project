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

## Exploratory idea: system-aware map for Yakimo

Owner-proposed name ("system aware map"); exact scope is still open and should be
confirmed when revisited. Rather than silently choosing one design, these are the
plausible meanings worth exploring (they may also overlap or compose):

- **Live-system model / query map**: a single consistent map relating installed
  packages, store paths, owned files and symlinks, conffile and imported-config
  state, declarative hooks, OpenRC service links, and declared ABI/link
  interfaces. Could enable richer or faster inspection (`pkg why`, `pkg info`,
  file-to-owner lookup, deleted-inode or service-impact analysis) and
  pre-transaction impact previews. Open questions: which questions it answers
  better than current SQLite queries; keeping it a derived cache/view rebuilt
  from the DB and store manifests rather than a second source of truth; and
  staying consistent with atomic transactions and `pkg undo`.
- **Hardware-aware package/driver map**: maps hardware identity on a machine
  (PCI/USB vendor:device IDs, kernel `modules.alias` modaliases, ACPI/device-tree
  compatible strings, CPU features) to candidate kernel modules, firmware
  packages, and graphics/display driver recipes. Could let the installer or live
  image builder select hardware-matched packages offline, verify boot-critical
  drivers are present before committing an install, and tailor USB images to
  machines without bundling every firmware blob. Open questions: curated recipe
  metadata vs generated mapping, keeping mappings current across kernel/recipe
  bumps, and safe offline fallback plus explicit warning on unknown hardware.
- **Declarative machine / environment map**: maps a named machine or profile to a
  desired package set, build options, enabled services, and imported `/etc`
  configs so several machines can share one declared map and report drift from
  installed state. Open questions: overlap with existing `pkg profile` and
  declarative config/hooks (`pkg config apply`), and whether this belongs in
  `pkg` core or a separate higher-level orchestration layer.

Whichever direction is chosen, preserve a single source of truth for installed
state and amend the package-manager specification before implementing new
schema or on-disk state.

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
