# SoupOS installation media

The current, hardware-verified way to install SoupOS is a **prebuilt live SoupOS
USB image** plus its **offline installer** (`soupos-install`, `/usr/sbin/soupos-install`).
The live system itself is SoupOS — not a foreign OS appliance — and installation
extracts a verified golden rootfs archive without downloading sources or
compiling packages during install.

This procedure has been tested end-to-end on a Dell Latitude 3420 (Intel Tiger
Lake i5-1135G7, Iris Xe graphics, NVMe behind Intel VMD, Intel AX201 Wi-Fi) and
repeatedly in QEMU under OVMF UEFI.

An older installer baseline (a pinned NixOS `installation-cd-minimal` ISO running
`yakimo-install.sh` against a `v0.1.0` stage 3 archive and network kernel builds)
is still kept in the `soupos-installer` repository for reference, but it is not
the procedure below. For `soupos-installer` repository layout and script details,
see its `README.md` alongside `soupos-install.sh` and `build-live-usb.sh`.

## What the live USB image contains

- **Partition layout**: GPT with partition 1 as a 256 MiB FAT32 EFI System
  Partition (label `SOUPOS-EFI`) and partition 2 as an ext4 live root (label
  `soupos-live`). Size of the raw image depends on the package snapshot (the
  current verified build is **12,545 MiB**, ~12.25 GiB, so a 16 GB+ USB stick
  fits; check the build log for the exact MiB figure).
- **Boot path**: `\EFI\BOOT\BOOTX64.EFI` (GRUB EFI binary) and its loader
  `grub.cfg` on the ESP find the live root by filesystem UUID and load
  `/boot/grub/grub.cfg` on ext4. That menu passes `root=PARTUUID=... rootwait`
  to the kernel. With no initramfs, `root=UUID=` would disable `rootwait` before
  USB storage finishes enumerating; `PARTUUID` with `rootwait` keeps the kernel
  waiting for USB storage (typically ~2–5s).
  - `BOOTX64.EFI` embeds a squashfs memdisk. If you inspect devices inside GRUB
    (`ls -l`), `device memdisk: filesystem type squash4` is normal and not an error.
- **Kernel drivers for disk boot built in (`=y`)**: xHCI USB host controller,
  USB storage, SCSI/`sd`, NVMe and Intel VMD, AHCI/SATA, ext4 and vfat. This is
  why the live USB mounts its root directly from USB without an initramfs.
- **Preinstalled desktop and graphics**: OpenRC with sysvinit PID 1, `dbus`,
  `NetworkManager`, `sshd-pkg` enabled in the `default` runlevel; XFCE 4.20;
  Firefox 162.0.2; Mesa `24.3.4-r3` (`iris` for Intel Gen11/Gen12 including
  Tiger Lake, `crocus` for Intel Gen4–Gen9, `softpipe` software fallback) with
  source-built LLVM/clang 19.1.7 and `libclc` 19.1.7; full Intel `i915/` firmware
  set and Intel Wi-Fi firmware (`intel-wifi-firmware`) plus `wireless-regdb`;
  `pm-utils` and `adwaita-icon-theme`. Verified hardware OpenGL renderer on the
  Dell's Iris Xe is `Mesa Intel(R) Iris(R) Xe Graphics (TGL GT2)` at OpenGL 4.6.
- **Package manager and recipes**: `pkg` `0.2.1` (schema v5) with conffile
  tracking, declarative `/etc` config imports (`pkg config apply`) and typed
  state hooks (`groups`, `users`, `openrc_services`), plus a clean git checkout
  of recipes at `/usr/src/ports-git`.
- **Installer payload**: `/usr/sbin/soupos-install`, `/usr/sbin/soupos-wifi`
  (interactive Wi-Fi helper), and `/usr/lib/soupos-install/` holding
  `rootfs.tar.xz` + `rootfs.tar.xz.sha256`, `BOOTX64.EFI`, and static `mkfs.fat`.
  Installed targets also contain `soupos-install` and `BOOTX64.EFI`/`mkfs.fat`
  (without the nested `rootfs.tar.xz`).
- **Wi-Fi credentials and identity hygiene**:
  - By default `build-live-usb.sh` **removes all NetworkManager connection
    profiles** from the golden rootfs and live rootfs. Saved home Wi-Fi passwords
    from the machine used to build the image are **not** in the base image.
  - Live `/etc/machine-id` and SSH host keys are generated at image build time;
    installing to a target generates a **fresh** `/etc/machine-id` and runs
    `ssh-keygen -A` for fresh target SSH host keys.
  - **Test-machine defaults you must know about**: root password is locked
    (`*` in `/etc/shadow`) and tty1 opens a root shell without a password via
    `/etc/inittab` (`c1` line). Root `/root/.ssh/authorized_keys` also contains
    the reference developer key so SSH works out of the box. Do not use this
    default on untrusted networks or machines where open root console access is
    unacceptable (see basic setup below).

## Build the live USB image

Build runs as `root` on a clean SoupOS host (typically the reference laptop or
installed machine). Requirements and pre-flight checks:

- Source root must have clean package state. `build-live-usb.sh` runs
  `pkg db check` itself before snapshotting and aborts on mismatch. Also run
  `pkg check` and `pkg hooks status` beforehand.
- **Close Firefox (and any running X session)** before building. Running
  Firefox as root writes `.parentlock` / `lock` files into its store directory,
  which causes `pkg db check` to report a store manifest mismatch until Firefox
  is closed and stale lock files are removed.
- Stage inputs in a **persistent** directory (for example `/root/soupos-input`),
  **not `/tmp`** — `/tmp` is cleared on reboot and inputs staged there were lost
  during earlier tests. Inputs needed:
  - `BOOTX64.EFI` and static `mkfs.fat` in `--assets-dir` (both are tracked in
    `soupos-installer/assets/`).
  - `soupos-live-install.sh` for `--installer-script`.
  - Put `soupos-wifi-connect.sh` in the same directory as
    `soupos-live-install.sh`; `build-live-usb.sh` automatically installs it as
    `/usr/sbin/soupos-wifi` when present.

Example build command:

```sh
mkdir -p /root/soupos-input
# Copy these from a checkout of soupos-installer (and assets/):
#   build-live-usb.sh
#   soupos-live-install.sh
#   soupos-wifi-connect.sh
#   assets/BOOTX64.EFI
#   assets/mkfs.fat
chmod 0755 /root/soupos-input/mkfs.fat \
           /root/soupos-input/build-live-usb.sh \
           /root/soupos-input/soupos-live-install.sh

/root/soupos-input/build-live-usb.sh \
    --assets-dir /root/soupos-input \
    --installer-script /root/soupos-input/soupos-live-install.sh \
    --work-dir /root/soupos-live-build
```

Outputs are written to `<work-dir>/out/`:

- `soupos-live-x86_64.img` — raw `dd`-writable GPT disk image (size in MiB is
  printed in the log line `Building raw GPT USB image of N MiB...`).
- `soupos-live-x86_64.img.xz` — xz-compressed copy for transport (decompress
  before flashing; `dd` cannot flash `.xz` directly).
- `soupos-live-x86_64.img.sha256` and `soupos-live-x86_64.img.xz.sha256`.

Flags accepted by `build-live-usb.sh`:

| Flag | Meaning |
|---|---|
| `--assets-dir DIR` | Directory containing `BOOTX64.EFI` and static `mkfs.fat` (required). |
| `--installer-script FILE` | Path to `soupos-live-install.sh` to embed (required). |
| `--work-dir DIR` | Workspace directory (default `/root/soupos-live-build`). Holds staging, payload archive, and `out/`. |
| `--src-root DIR` | Root filesystem to snapshot (default `/`). |
| `--img-name NAME` | Output image filename (default `soupos-live-x86_64.img`). |
| `--keep-wifi-credentials` | Opt-in exception: keep host NetworkManager Wi-Fi profiles. Default is to scrub them. |

The build excludes `/proc`, `/sys`, `/dev`, `/run`, `/tmp`, package build and
artifact caches (`/var/lib/pkg/build`, `/var/lib/pkg/cache`, `/var/cache/pkg`),
`/swapfile`, and `/boot/efi` contents from the golden snapshot, and materializes
`/boot/vmlinuz-*` as regular files. On the Dell over wired SSH, a full build and
xz compression takes roughly **10–15 minutes**. Keep `dd`/build operations on
that host free of concurrent `pkg` transactions.

## Write the image to a USB stick

### 1. Verify checksums and identify the target device

USB stick capacity must be **at least the raw `.img` size** (typically 16 GB or
larger; for the current 12,545 MiB raw image, any 16 GB+ stick fits). Confirm
the target path and model:

```sh
lsblk -o NAME,PATH,SIZE,TYPE,FSTYPE,LABEL,MODEL,TRAN,MOUNTPOINTS
(cd /path/to/soupos-installer/out && sha256sum -c soupos-live-x86_64.img.xz.sha256)
```

Prefer the stable `/dev/disk/by-id/` symlink for the USB stick (`ls -l /dev/disk/by-id/`)
so `/dev/sda` cannot point to a different device after replugging. Never select an
internal NVMe disk or a disk holding a mounted filesystem.

### 2. Unmount everything on the stick — and verify nothing is mounted

**This step is critical — a real failure was traced to skipping it.**

On Linux desktops, udisks/file managers automatically mount a USB stick's ext4
partition. If a raw `dd` writes over a stick while its old ext4 partition is
mounted, dirty page-cache blocks from the old mounted filesystem can flush back
over the newly written image. That produced a stick with the new GPT and clean
ESP but a **torn mix of old and new ext4 superblock/journal/group-descriptor
blocks**, failing at boot with:

```text
ext4_check_descriptors: checksum for group 0 failed (...)
VFS: Cannot open root device "/dev/sda2" or unknown-block(8,2): error -117
```

To avoid this, run the write from a **root shell with no GUI file manager open**
(or after stopping desktop auto-mounting), explicitly unmount all stick
partitions, and confirm `MOUNTPOINTS` is empty right before writing:

```sh
lsblk -o NAME,MOUNTPOINTS /dev/CHANGE_ME_WHOLE_DEVICE
sudo umount /dev/disk/by-id/CHANGE_ME_USB-part* 2>/dev/null || true
lsblk -o NAME,MOUNTPOINTS /dev/CHANGE_ME_WHOLE_DEVICE
# Confirm no partitions show a MOUNTPOINT before continuing.
```

### 3. Write and flush

Write to the **whole device**, never a partition:

```sh
cd /path/to/soupos-installer/out
xz -dc soupos-live-x86_64.img.xz | \
    sudo dd of=/dev/disk/by-id/CHANGE_ME_USB_WHOLE_DEVICE \
        bs=4M status=progress conv=fsync
sync
```

Optionally re-read GPT and check the partition layout:

```sh
sudo partprobe /dev/disk/by-id/CHANGE_ME_USB_WHOLE_DEVICE || true
lsblk -o NAME,SIZE,FSTYPE,LABEL,UUID,PARTUUID /dev/disk/by-id/CHANGE_ME_USB_WHOLE_DEVICE
```

- `partprobe` may warn that not all space on the stick is used by the GPT. That
  is expected: the image's partition table is sized to fit inside a compact
  image rather than expanded to the full stick. It does not affect booting.
- The USB root partition's ext4 UUID and `PARTUUID` must match what the ESP
  `grub.cfg` references; after a clean full write they do.

## Boot the live USB

1. Keep **Secure Boot disabled** in firmware — GRUB and the kernel are not
   signed for Secure Boot.
2. Enter the firmware boot menu (F12 on the Dell) and choose the USB stick's
   UEFI entry. The removable-media fallback `\EFI\BOOT\BOOTX64.EFI` also works
   without adding an NVRAM boot entry.
   - On the Dell, F12 boot selection is **one-time**: a later reboot returns to
     the internal NVMe install unless you press F12 again or remove the USB stick.
3. Expected sequence:
   - GRUB menu **`SoupOS Live`** (5 second timeout; auto-boots).
   - Kernel boots directly from the USB ext4 partition. A short wait on USB
     storage enumeration (`rootwait`) is normal.
   - OpenRC starts services including `dbus`, `NetworkManager`, and `sshd-pkg`.
   - tty1 opens a root shell (`soupos-live` hostname). `findmnt -no SOURCE /`
     shows a `/dev/sdXN` partition belonging to the USB stick.

If GRUB drops straight to a `grub>` prompt instead of the menu, record the
`error:` line above the prompt (if visible) and run `echo root=$root`,
`echo prefix=$prefix`, and `ls -l` at `grub>` (in GRUB, `set root` is an
assignment error; `echo $root` prints the value). Capture the output before
typing manual boot commands.

### Network on the live system

- Ethernet with DHCP connects automatically via NetworkManager.
- For Wi-Fi, run the interactive helper (lists networks, prompts for SSID and
  hidden passphrase):

  ```sh
  soupos-wifi
  ```

  Or use `nmcli` directly:

  ```sh
  nmcli device wifi rescan
  nmcli device wifi list
  nmcli device wifi connect "SSID" password "PASSPHRASE"
  ```

  A successful connect writes a `0600` root-owned `*.nmconnection` file under
  `/etc/NetworkManager/system-connections/` in the **live** root filesystem.
  By default `soupos-install` copies live profiles like this onto the installed
  target so it can connect on boot (see below). `soupos-wifi` and Wi-Fi profiles
  are otherwise absent from the clean base image until you connect.

### Desktop on the live system

From tty1 run:

```sh
startx
```

(`/root/.xinitrc` runs `exec startxfce4`; `startxfce4` works too.) On the Dell's
Tiger Lake Iris Xe you should get hardware OpenGL via `iris`. Check the server log:

```sh
grep -E "glamor X acceleration|DRI2.*driver|AIGLX" /var/log/Xorg.0.log
```

Expected lines include `glamor X acceleration enabled on Mesa Intel(R) Iris(R)
Xe Graphics (TGL GT2)` and `[DRI2] DRI driver: iris` (and AIGLX initialized
`iris`). `Install SoupOS` on the root desktop opens `xfce4-terminal` running
`soupos-install`. Running the installer directly from tty1 is recommended for
long installs so the full log stays on screen and does not depend on X.

## Run the offline installer (`soupos-install`)

The installer lives at `/usr/sbin/soupos-install` in the live system and reads
`/usr/lib/soupos-install/` by default (override with `--payload-dir` or
`SOUPOS_PAYLOAD_DIR`). It runs **completely offline**.

### Mode A — wipe whole target disk and create fresh GPT

Recommended on a dedicated test machine. Destroys **all** partitions and data
on `DEV`:

```sh
soupos-install --disk /dev/nvme0n1
```

Creates a 256 MiB FAT32 ESP and an ext4 root partition filling the rest of the
disk (uses its bundled static `mkfs.fat` and target `mkfs.ext4`).

### Mode B — reuse existing partitions

Reformats root ext4 and reuses the existing ESP **without** formatting it unless
`--format-efi` is also given:

```sh
soupos-install --root-dev /dev/nvme0n1p2 \
    --efi-dev /dev/nvme0n1p1 \
    --format-root
```

### Options

| Flag | Effect |
|---|---|
| `--disk DEV` | Wipe whole disk `DEV` and create a fresh GPT (ESP + ext4 root). Mutually exclusive with `--root-dev`. |
| `--root-dev DEV` / `--efi-dev DEV` | Use existing partitions. Both are required together in this mode. |
| `--format-root` | Required with `--root-dev`; allows formatting root ext4. |
| `--format-efi` | Also reformat an existing `--efi-dev` as FAT32 (off by default). |
| `--hostname NAME` | Target hostname (default `soupos`). |
| `--yes` | Skip interactive confirmation. Otherwise the plan is printed and you must type `YES` in capitals. |
| `--copy-wifi` / `--no-copy-wifi` | Copy live NetworkManager connection profiles to target. **`--copy-wifi` is default.** |
| `--no-check` | Skip chroot `pkg db check` and `pkg check` (not recommended). |
| `--payload-dir DIR` | Payload directory (default `/usr/lib/soupos-install` or `SOUPOS_PAYLOAD_DIR`). |

### What the installer does and its safety rails

1. Requires root and required host tools. Verifies `rootfs.tar.xz.sha256`
   before touching the target disk.
2. Rejects partition devices passed to `--disk`, non-block/non-partition paths,
   or `ROOT_DEV`/`EFI_DEV` mixups. For `--root-dev` mode it requires `--format-root`.
3. Refuses to write to any device backing **any currently mounted filesystem**
   (checked by `MAJ:MIN` for target and its child partitions). This prevents
   overwriting the live USB itself from inside live.
4. Prints the plan (mode, root/EFI devices, format behavior, hostname, Wi-Fi
   behavior) and prompts for `YES` unless `--yes`.
5. Partitions (Mode A) and/or formats root ext4, formats ESP when `--format-efi`
   (or Mode A) applies. Mounts target root at a fresh `/tmp/soupos-target.*`
   directory and extracts `rootfs.tar.xz` with `--numeric-owner`.
6. Mounts target ESP at `$TARGET/boot/efi` and writes:
   - `/etc/fstab` with target root UUID (`/`, ext4) and ESP UUID (`/boot/efi`, vfat).
   - `/etc/hostname` and `/etc/hosts`.
   - Fresh random `/etc/machine-id` (removes any stale `/var/lib/dbus/machine-id`).
   - `/etc/ssh/ssh_host_*` regenerated via chroot `ssh-keygen -A`.
   - Live NetworkManager profiles (if `--copy-wifi` and profiles exist) copied
     into `$TARGET/etc/NetworkManager/system-connections/` with mode `0600`
     (`0700` directory). It prints `Copied N NetworkManager profile(s)...`.
7. Installs bootloader files on the target ESP:
   - Copies `BOOTX64.EFI` to `EFI/BOOT/BOOTX64.EFI`, `EFI/SoupOS/` and `EFI/ubuntu/`
     (with `grubx64.efi` copies alongside).
   - Writes loader `grub.cfg` files in those ESP directories with
     `search.fs_uuid <TARGET_ROOT_FS_UUID> root` and
     `prefix=($root)'/boot/grub'` + `configfile`.
   - Writes target `/boot/grub/grub.cfg` with a `SoupOS` menuentry using
     `root=PARTUUID=...` (or `/dev/...` fallback) with `rootwait` and the
     materialized `/boot/vmlinuz-...` kernel filename. Firmware fallback
     `EFI/BOOT/BOOTX64.EFI` boots without a NVRAM boot entry.
8. Mounts `/dev`, `/proc`, `/sys` into target for chroot and runs `ssh-keygen -A`
   and (unless `--no-check`) chroot `pkg db check` and `pkg check`. **Both must
   pass or the installer exits nonzero.**
9. Unmounts every installer-mounted path in reverse order (also runs via an
   EXIT trap on failure), prints `SOUPOS_INSTALL_COMPLETE`, and exits.

`soupos-install` currently **has no `--resume` flag**. If it fails partway,
inspect the target from live (`lsblk`, mounts, logs) and re-run after verifying
the target (`--disk` for a clean wipe, or `--format-root` after checking
partitions). Do not re-run blindly over the live USB's own devices.

### Reboot after install

Power off or reboot (`reboot -f` or `reboot` — both paths work now), remove the
USB stick (or select internal NVMe in F12), and let firmware boot `\EFI\BOOT\BOOTX64.EFI`
on the internal ESP. The installed system should boot straight through GRUB
(`SoupOS` entry) and OpenRC to a root shell on tty1.

## Basic setup suggested for testing and stress-testing the distribution

These suggestions reflect what is **actually available in current SoupOS**.
Several account/login utilities are still being packaged by other work, so
where a tool is missing this section says so rather than giving commands that
fail.

### 1. First-boot health baseline

Run right after first boot on the installed system (before launching browsers):

```sh
uname -r
findmnt -no SOURCE,UUID /
cat /etc/fstab
pkg --version
pkg db check
pkg check
pkg hooks status
rc-service sshd-pkg status
nmcli -t -f DEVICE,TYPE,STATE,CONNECTION device status
```

Expected on a clean install:

- `pkg` `0.2.1`; `pkg db check` prints `sqlite integrity: ok` and schema version
  `5` and exits `0`; `pkg check` prints `system check: clean`; `pkg hooks status`
  prints `no failed hooks`.
- `sshd-pkg` reports `started` and key-based root SSH from the reference machine
  works. NetworkManager shows wired DHCP and/or your copied Wi-Fi profile connected.

Known store quirk when running Firefox as root: Firefox writes `.parentlock`
(and sometimes `lock`) inside its store directory. Running `pkg db check` while
that file exists reports a `firefox` store file-count mismatch. Close Firefox
and remove leftover lock files under
`/usr/lib/pkg/.store/firefox-*/usr/lib/firefox/` only when Firefox is **not**
running. `pkg check` is unaffected.

### 2. Accounts, passwords, and console login — current limitation

Verified on current installed builds:

- **Missing binaries**: `passwd`, `useradd`/`adduser`, `chpasswd`/`groupadd`,
  `login`, `su`, `runuser`/`setpriv`, and `sudo` are **not installed** in the
  current package set. The `shadow`/login stack is being developed on the
  separate `feat/login-stack` branch and is not merged yet. `agetty` exists,
  but there is **no `login` program** for it to exec.
- **Do not replace the `c1` tty1 line in `/etc/inittab` with `agetty` yet.**
  Without a `login` binary, agetty would fail or loop and break local console
  login. Leave the current tty1 root shell line as-is for stress testing.
- Root password is `*` (locked in `/etc/shadow`), tty1 root shell is open on
  boot, and root SSH works by key. Keep such machines on trusted isolated test
  networks only. Remove `/root/.ssh/authorized_keys` if you do not want the
  reference developer key on a machine.
- If you need a root password hash in `/etc/shadow` for an offline test (note
  tty1 still autologins while `c1` remains and `login` is absent), `openssl`
  is installed and produces a SHA-512 crypt hash. Without putting the password
  on a command line:

  ```sh
  cp /etc/shadow /root/shadow.backup
  read -rsp "Password: " PW; echo
  HASH=$(printf '%s' "$PW" | openssl passwd -6 -stdin); unset PW
  python3 - "$HASH" <<'PY'
  import sys
  p = '/etc/shadow'
  lines = open(p).read().splitlines()
  h = sys.argv[1]
  out = []
  for line in lines:
      if line.startswith('root:'):
          fields = line.split(':')
          fields[1] = h
          line = ':'.join(fields)
      out.append(line)
  open(p, 'w').write('\n'.join(out) + '\n')
  PY
  ```

For real non-root user testing with passwords and `login`/`su`/`passwd`, wait for
the `login-stack` work to land and integrate it in the installer; account
creation itself is already supported through declarative `[[hooks.groups]]`
and `[[hooks.users]]` hooks in recipes.

### 3. Swap before heavy package builds

Fresh installs from `soupos-install` intentionally do **not** include `/swapfile`
and do not list swap in `/etc/fstab` (the reference machine's swapfile was kept
out of the golden image). Machines with ~8 GiB RAM have 0 swap by default, which
can OOM-kill large C++ compiles (observed with `cc1plus` during large builds).

To add an 8 GB swapfile (commands verified on SoupOS):

```sh
dd if=/dev/zero of=/swapfile bs=1M count=8192 status=none
chmod 600 /swapfile
mkswap /swapfile
swapon /swapfile
grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
free -h
```

OpenRC's `swap` handling picks up swap entries from `fstab` on subsequent boots.
Build job settings live in `/etc/pkg/config.toml` (`[build] jobs` and
`max_pkg_jobs`); defaults on the image are `jobs = 4`, `max_pkg_jobs = 2`.

### 4. Package builds, installs, hooks, and undo

Use the local clean recipe checkout `/usr/src/ports-git` for recipe-tree builds:

```sh
git -C /usr/src/ports-git pull --ff-only
git -C /usr/src/ports-git status --short
```

- Keep `ports-git` clean and do **not** edit files in it while a `pkg` build is
  running (recipe sidecars are copied from the recipe directory at activation).
- Known-tested small install/undo smoke tests on SoupOS hardware include
  `tty-solitaire` and package upgrades (`yakimo` self-upgrade to `0.2.1` was
  verified on hardware earlier). Example install via local recipe tree:

  ```sh
  pkg install -y --recipe-tree /usr/src/ports-git/ tty-solitaire
  pkg check
  pkg db check
  ```

- Test `pkg undo` on the most recent restorable transaction (`pkg undo`).
  `pkg undo` is **strictly sequential** — undo only transactions in order from
  newest backwards, not arbitrary out-of-order generations. Verify after undo:
  `pkg db check`, `pkg check`, and `pkg hooks status` (hooks are reconciled by
  transactions and state hooks such as `sshd` are re-ensured from installed
  package sidecars after transactions).
- Check hook health and retry transient failures with `pkg hooks status` and
  `pkg hooks retry`. Hook logs live under `/var/log/pkg/` (`hook-*.log`).

### 5. Desktop, graphics, and network stress tests

- Run `startx` and use Firefox, terminal, file manager, and compositing-heavy
  windows; watch for hangs, flicker, or `softpipe` fallback. Check:
  `grep -E "glamor X acceleration|DRI2.*driver|AIGLX|\(EE\)" /var/log/Xorg.0.log`.
- Benign Xorg warnings to expect on current builds:
  - `Failed to load module "intel"`, `"fbdev"`, `"vesa"`: Xorg's `modesetting`
    driver is used; these optional drivers are not installed.
  - `Open ACPI failed (/var/run/acpid.socket)`: `acpid` is not running; kernel
    input devices still work via `libinput`.
  - `i915 ... Failed to load DMC firmware i915/tgl_dmc_ver2_12.bin` at ~0.5s in
    early kernel boot: `i915` is built into the kernel (`=y`) and probes before
    rootfs is mounted on a no-initramfs boot. The firmware file is installed on
    disk for module-style loading, but at 0.5s root is not mounted yet. DMC only
    controls display idle power states — OpenGL speed and `iris` rendering are
    unaffected. (`iwlwifi` is a module loaded later, so Wi-Fi firmware loads fine.)
- Network stress: Wi-Fi (`nmcli device status`, `nmcli device wifi list`,
  reconnect tests), wired failover, and `sshd` after `pkg` transactions
  (`sshd -t` and a fresh SSH login — `openssh` declarative hooks ensure the
  `sshd` user and group exist after every package transaction).

### 6. Upgrade testing (weekly or after `ports` changes)

`pkg` supports previewing the full cascade before applying:

```sh
pkg upgrade --dry-run
```

- Review direct updates, rebuild counts, and cascade size. `--skip-rebuilds` can
  defer rebuild cascades (it refuses security-relevant cascades without an
  explicit `--defer-security <I-understand>` confirmation — leave security
  rebuilds enabled during testing).
- Apply upgrades (`pkg upgrade` or `pkg upgrade -y` for unattended test runs),
  then run `pkg db check`, `pkg check`, and `pkg hooks status`, and test a clean
  reboot. Use `pkg undo` (sequentially) when an upgrade regression needs
  reverting, and re-run all three health checks afterwards.
- Reboot/shutdown commands (`reboot`, `shutdown -h now`) run through OpenRC
  runlevels 0/6 via `/etc/inittab` entries (`openrc shutdown` then poweroff or
  reboot syscall) and have been verified on physical hardware (clean ACPI S5
  poweroff and clean reboot cycles). Test them on new machines too.

### 7. Logging and capturing evidence when something breaks

There is **no syslog daemon** enabled in default OpenRC runlevels, so kernel
ring-buffer messages are lost on reboot. After a hang, GPU reset, OOM, or
driver error, **save `dmesg` to a file on disk before rebooting**:

```sh
dmesg > /root/dmesg-$(date +%s).log
```

Other useful files and commands to include when reporting a problem:

- `/var/log/Xorg.0.log` (and `/var/log/Xorg.0.log.old`), `/root/startx.log` if
  started with `startx > /root/startx.log 2>&1`.
- `/var/log/pkg/` package and hook logs.
- `pkg history` (transactions), `pkg hooks status`, `pkg db check`, `pkg check`
  output and their exit codes (`echo $?`), plus `lsblk` and `findmnt` output if
  storage or install layout is involved.

## QEMU verification of built images

Use `soupos-installer/qemu-verify.sh` to test an image end-to-end in UEFI before
flashing or after changing the builder. It needs no root privileges on the host
(when `/dev/kvm` is accessible to the user):

```sh
QEMU_BIN=/path/to/qemu-system-x86_64 \
OVMF_CODE=/path/to/edk2-x86_64-code.fd \
OVMF_VARS=/path/to/edk2-i386-vars.fd \
/path/to/soupos-installer/qemu-verify.sh \
    --image /path/to/soupos-live-x86_64.img \
    --work-dir /tmp/soupos-qemu-verify \
    --ssh-key ~/.ssh/id_ed25519_soupos
```

What it verifies (success prints `QEMU_VERIFY_OK` and exits `0`):

1. Boots the raw image from a QEMU `usb-storage` device under OVMF via GRUB
   `EFI/BOOT/BOOTX64.EFI` into OpenRC (`/dev/sda2` root), checks `pkg db check`
   and `pkg check` in live, and checks `crocus_dri.so` presence.
2. SSHes in and runs `/usr/sbin/soupos-install` interactively (`YES` typed)
   onto a blank 32 GiB scratch virtio disk, requiring
   `SOUPOS_INSTALL_COMPLETE` (target chroot `pkg` checks included).
3. Powers off live cleanly and boots the installed scratch disk **alone** under
   fresh OVMF vars (no stale NVRAM boot entries) — requiring hostname, `/dev/vd*`
   root mount, matching UUID in `/etc/fstab`, regular (non-symlink) kernel file,
   and clean `pkg db check` and `pkg check` on target.

Note: `qemu-verify.sh` boots its input `.img` read-write, so QEMU's live rootfs
writes runtime data to that file. Always flash from the pristine `.img.xz`
(saving or decompressing a fresh copy for QEMU tests) rather than flashing an
`.img` that QEMU has already booted.

## Current limits and security notes

- **x86_64 UEFI only**, GRUB EFI with `modesetting` Xorg driver and ext4 root.
  No BIOS/CSM boot path in `soupos-install` yet (BIOS GRUB packaging is separate
  work), no Secure Boot signing, no disk encryption, and no initramfs generation.
- No initramfs means boot-critical storage and filesystem drivers **must be
  built into the kernel (`=y`)**. NVMe/VMD, AHCI/SATA, USB xHCI/storage, and ext4
  are built in; unusual RAID controllers, special USB bridges, or filesystems
  other than ext4 are outside current coverage and may need kernel config or
  initramfs work before booting on other hardware.
- **Driver scope**: Intel Wi-Fi firmware and modules are bundled and auto-load;
  non-Intel Wi-Fi firmware is not bundled yet. Graphics hardware acceleration is
  bundled for Intel `iris` (Gen11/Gen12) and `crocus` (Gen4–Gen9); AMD/NVIDIA GPUs
  currently fall back to `modesetting` + `softpipe` software GL.
- **Test-only account posture**: root password locked, passwordless root shell
  on tty1, reference developer SSH key in `/root/.ssh/authorized_keys`, and no
  `login`/`passwd`/`useradd` stack installed yet. Suitable for isolated testing
  and deliberate stress runs on trusted networks — not production or untrusted
  multi-user use. Replacing this with a real login stack plus prompt-driven
  root password and non-root user creation is part of the planned FreeBSD-style
  installer milestone.
- **Next installer milestone (v0.5.0 direction)**: a modular FreeBSD `bsdinstall`
  text interface in `soupos-installer` wrapping this offline payload engine,
  with a Wi-Fi `netconfig` step (interface selection, SSID list, hidden
  passphrase prompt, connectivity check, and profile written to target), root
  password and non-root user setup once `login-stack` is available, and a
  non-interactive config/`--auto` mode for repeatable multi-machine tests.
