# DriveSync GNOME Shell

Optional, read-only DriveSync status in GNOME Quick Settings and the top bar.
The production Flatpak synchronizes normally without this extension. Closing its
window keeps status available while the background process runs. Quitting it
clears accounts and shows **DriveSync unavailable**; restarting reconnects automatically.

## Compatibility and installation

| Fedora target | GNOME Shell | Package |
| --- | --- | --- |
| 44 | 50 | `gnome-shell-extension-drivesync` (noarch) |
| 45 | 51 | `gnome-shell-extension-drivesync` (noarch) |
| Rawhide | 50–51 only | Experimental; newer Shell versions need validation |

Metadata accepts Shell 50 and 51. A successful package build does not establish
live Shell compatibility on each release. KDE/Dolphin is outside this Alpha.
Use the production `com.rtosta.DriveSync` Flatpak; the Devel bus is deliberately ignored.

```sh
sudo dnf copr enable rafatosta/drivesync
sudo dnf install gnome-shell-extension-drivesync
```

Packages become available after the first successful tagged COPR build. Alternatively,
download the matching RPM and checksum from [GitHub Releases](https://github.com/drivesync-org/gnome-shell/releases).
GitHub RPMs are unsigned; COPR supplies repository signing. Never disable signature
checking globally. Avoid installing simultaneous user-local and system copies.

Log out and back in after the first install or an update on Wayland. Then:

```sh
gnome-extensions enable drivesync@drivesync-org.github.io
gnome-extensions info drivesync@drivesync-org.github.io
```

The GNOME **Extensions** application can also enable it. Basic health and generic
account labels work without sharing details. In DriveSync → Preferences → Desktop
Integration, **Share Synchronization Details** enables display names. That option
also makes file names and native root paths available to other session applications;
this indicator never displays file names or transfer percentages.

Update with `sudo dnf upgrade`. Disable with `gnome-extensions disable drivesync@drivesync-org.github.io`.
Remove with `sudo dnf remove gnome-shell-extension-drivesync`, then log out/in.
These operations leave DriveSync and synchronized files intact.

## Install from source (per user)

```sh
git clone https://github.com/drivesync-org/gnome-shell.git
cd gnome-shell
UUID=drivesync@drivesync-org.github.io
TARGET="$HOME/.local/share/gnome-shell/extensions/$UUID"
mkdir -p "$TARGET"
make translations
cp -r extension.js metadata.json stylesheet.css provider icons locale "$TARGET/"
```

Log out/in and enable as above. To update, disable, `git pull --ff-only`, copy the
files again and start a new login session. Remove this copy with `gnome-extensions
uninstall drivesync@drivesync-org.github.io` before switching to the RPM.

## Translations

Brazilian Portuguese (`pt_BR`) is selected automatically from the desktop language.
Other languages use the English source messages. Account names shared by DriveSync
are preserved. Install gettext to build from source, then run `make translations`
and include `locale/` when installing or updating the extension.

Edit `po/pt_BR.po` and run `make test` to validate translations. Update the template
with `xgettext --language=JavaScript --from-code=UTF-8 --keyword=_ -o po/drivesync-gnome-shell.pot extension.js provider/presentation.js`.

## State and D-Bus contract

The provider watches `com.rtosta.DriveSync.Desktop`, object
`/com/rtosta/DriveSync/Desktop`, interface `com.rtosta.DriveSync.Desktop1`,
**ApiVersion = 0**. Calls are asynchronous and never activate DriveSync. Revisions
are scoped to each bus owner; owner loss clears previous snapshots. Unsupported
API versions remain unavailable. No account database or synchronization file is read.
See the [producer contract](https://github.com/drivesync-org/drivesync/blob/main/docs/DESKTOP_INTEGRATION.md).

Health comes from the producer: `healthy`, `checking`, `pending`, `needs-attention`.
Missing/unknown health stays unavailable. Checking is neutral. Running downloads,
uploads, folder creation, moves, renames, trash and shortcut projection show
**Synchronizing**; verification and waiting do not. Pending intervention and
attention take precedence over activity. Account icons show functional health.

## Build and release

`make test` runs presentation, isolated D-Bus lifecycle and release identity tests.
`make rpm FEDORA=44`, `make rpm FEDORA=45`, or `make rpm FEDORA=rawhide`
uses Podman and target Fedora dependencies. Artifacts, including the SRPM, appear
in `dist/fedora-<target>/`. Stage new files before local builds; archives include
tracked working-tree edits. All three CI targets must pass.

`VERSION` is authoritative SemVer. Prepare a future release from a clean `main`:

```sh
python3 scripts/release/prepare-release.py 0.1.0-alpha.2
```

Like DriveSync's release preparation tool, this command leaves editable files for
review without staging, committing, tagging or pushing. It updates `VERSION`,
`metadata.json`'s `version-name`, increments GNOME's integer `version`, updates the
RPM spec version and resets its `Release` to `1%{?dist}`. It rejects existing local
tags and versions that do not increase SemVer precedence, and restores release
files if preparation fails. Review the diff and follow the commands it prints to
validate, commit and publish the tag. Fetch remote tags before preparing if needed.

Tags use `v<VERSION>`, for example `v0.1.0-alpha.2`. RPM prereleases use `~`
(`0.1.0~alpha.2`), so stable versions upgrade correctly. Build metadata uses `+`;
it does not change version precedence and cannot alone identify a newer release.

The tag workflow validates the exact version, builds/tests all targets, submits
one SRPM to `rafatosta/drivesync` for all three x86_64 chroots, waits for COPR,
then creates a GitHub Release with RPMs, SRPMs and SHA256 checksums. SemVer
prereleases are marked prerelease and never latest. Failed builds prevent publishing.
An already completed COPR upload is not rolled back if a later release step fails.

Repository administrators must create the GitHub environment `copr`, add
`COPR_LOGIN` and `COPR_TOKEN` from a COPR API token authorized for that project,
and allow intended release tags. `GITHUB_TOKEN` needs contents write only in the
publish job. No credentials are stored in Git. Creating these files does not
publish anything; no tag or release is required for ordinary branch CI.

## Validation and troubleshooting

With the production Flatpak, check initial absence, startup, routine checking,
transfers, privacy changes, closing the window, quitting, restart, then extension
disable/re-enable. Quitting must clear labels; absence must not launch DriveSync.
Disabling/removing this extension must not interrupt synchronization.

```sh
gnome-shell --version
gnome-extensions info drivesync@drivesync-org.github.io
journalctl --user -b --grep='drivesync|DriveSync'
```

Check the UUID, Shell version and new login session if undiscovered. `make live-test` observes the installed production Flatpak: start the observer,
quit DriveSync normally, then start it within 60 seconds. It requires connection,
cleared account details on owner loss and reconnection, without printing labels.
Live GNOME Shell rendering needs a desktop session and is separate from the isolated tests.
See [CONTRIBUTING.md](CONTRIBUTING.md).
