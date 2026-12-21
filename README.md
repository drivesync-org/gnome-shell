# DriveSync GNOME Shell

Optional, read-only DriveSync status in GNOME Quick Settings and the top bar.
The production Flatpak synchronizes normally without this extension. Closing its
window keeps status available while the background process runs. Quitting it
clears accounts and shows **DriveSync unavailable**; restarting reconnects automatically.

The top bar icon is the icon of DriveSync's global Home card. It sits inside GNOME's own
system indicators, next to network, Bluetooth, sound and battery, and is not a separate button.
Clicking the indicators opens Quick Settings, where the DriveSync tile shows the global state.
Its submenu lists provider icons, account names and status titles, followed by an
**Open DriveSync** action. The tile uses GNOME's native
accent color when a compatible DriveSync presentation is available; clicking it
or its arrow opens details without pausing or resuming synchronization.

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

The GNOME **Extensions** application can also enable it. Status and generic
account names work without sharing details. In DriveSync → Preferences → Desktop
Integration, **Share Synchronization Details** enables display names. That option
also makes file names and native root paths available to other session applications;
this indicator displays only the published cards, never file names or transfer percentages.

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

Synchronization texts arrive already translated in DriveSync's language. This
extension translates only its own messages (unavailable or incompatible DriveSync and
the menu action); Brazilian Portuguese (`pt_BR`) is selected automatically from the
desktop language and other languages use the English source messages. Install gettext to build from source, then run `make translations`
and include `locale/` when installing or updating the extension.

Edit `po/pt_BR.po` and run `make test` to validate translations. Update the template
with `xgettext --language=JavaScript --from-code=UTF-8 --keyword=_ -o po/drivesync-gnome-shell.pot extension.js provider/snapshot.js`.

## State and D-Bus contract

The provider watches `com.rtosta.DriveSync.Desktop`, object
`/com/rtosta/DriveSync/Desktop`, interface `com.rtosta.DriveSync.Indicator1`,
**ApiVersion = 0**. Calls are asynchronous and never activate DriveSync. Revisions
are scoped to each bus owner; owner loss clears previous snapshots. Unsupported
API versions remain unavailable. No account database or synchronization file is read.
See the [producer contract](https://github.com/drivesync-org/drivesync/blob/main/docs/DESKTOP_INTEGRATION.md).

The indicator and Quick Settings menu render only the `home_card` and `account_cards`
dictionaries of the `Presentation` property. The global status title, account
names, themed icon names and tone are displayed without rewriting them; descriptions are retained as accessible text; account status titles are visible in the Quick Settings submenu. DriveSync publishes this property only when the cards change. The panel uses the supplied cloud icon for the Home status. The extension never classifies states, maps states to
icons or composes status messages, so DriveSync presentation changes need no extension
update. A presentation without valid cards, or another `ApiVersion`, shows **Incompatible
DriveSync version** and no accounts until the bus owner changes.

## Build and release

`make test` runs snapshot validation, isolated D-Bus lifecycle, translation and release identity tests.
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

To prepare and publish in one step from a clean `main`, run
`make publish-tag 0.1.4-alpha` with the desired version. It fetches tags,
updates the release files, runs `make test`, commits the version, creates
an annotated tag and pushes the branch and tag atomically to `origin`.
After a push failure, retry the same command.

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

For a side-by-side development installation, run `make publish-devel` or
press F5 in VS Code with the “Install DriveSync Devel” launch configuration.
The extension is installed in the current user's GNOME extensions directory
with its own UUID. Enable “DriveSync GNOME Shell (Devel)” in Extensions. On
Wayland, log out and back in after installing or updating so GNOME Shell loads
the new code.
