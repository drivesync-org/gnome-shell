# DriveSync GNOME Shell

Experimental GNOME Shell extension that places a **DriveSync status icon alongside the native Quick Settings indicators**.

> Experimental live integration with DriveSync Desktop1 on the session bus. No simulated fallback.

## Features

- Native GNOME Quick Settings `SystemIndicator`.
- Global functional health, effective synchronization activity and per-account health indicators.
- Compact Quick Settings menu without file names or transfer progress.
- **Open DriveSync** action using the desktop application ID `com.rtosta.DriveSync.desktop`.

## Requirements

- GNOME Shell 48, 49, 50, or 51, as declared in `metadata.json` (**not yet runtime-verified**).
- The `gnome-extensions` CLI for the commands below.
- DriveSync production version exposing Desktop1; when stopped, the indicator shows disconnected.

## Install from source (per user)

```bash
git clone https://github.com/drivesync-org/gnome-shell.git
cd gnome-shell
UUID=drivesync@drivesync-org.github.io
TARGET="$HOME/.local/share/gnome-shell/extensions/$UUID"
mkdir -p "$TARGET"
cp -r extension.js metadata.json stylesheet.css provider icons "$TARGET/"
```

**First install:** Log out and log back in (especially on Wayland) to allow GNOME Shell to discover the new extension. Then enable it:

```bash
gnome-extensions enable drivesync@drivesync-org.github.io
gnome-extensions info drivesync@drivesync-org.github.io
```

You can also enable it using the GNOME **Extensions** app. The indicator should appear in the same system grouping as the built-in Quick Settings indicators.

## Test the live UI

Start DriveSync, open Quick Settings and observe changes during synchronization. Quit DriveSync and verify that details clear; restart it and verify that the indicator reconnects. Toggle Share Synchronization Details and check that names disappear immediately when disabled.

## Update

If migrating from the former UUID, disable and uninstall the old user-local extension first:

```bash
gnome-extensions disable drivesync-indicator@rtosta.com || true
gnome-extensions uninstall drivesync-indicator@rtosta.com
```

Then follow the first-install instructions above and log out and back in. For an existing Git checkout, update its remote with `git remote set-url origin https://github.com/drivesync-org/gnome-shell.git`.

From your local checkout, pull the latest version and reinstall its files:

```bash
git pull --ff-only
UUID=drivesync@drivesync-org.github.io
TARGET="$HOME/.local/share/gnome-shell/extensions/$UUID"
gnome-extensions disable "$UUID" || true
mkdir -p "$TARGET"
cp -r extension.js metadata.json stylesheet.css provider icons "$TARGET/"
gnome-extensions enable "$UUID"
```

Log out/in if the Shell does not reload the updated code on your GNOME session.

## Disable or remove

**Disable only** (keeps files):

```bash
gnome-extensions disable drivesync@drivesync-org.github.io
```

**Remove** the user-local installation:

```bash
gnome-extensions disable drivesync@drivesync-org.github.io || true
rm -rf "$HOME/.local/share/gnome-shell/extensions/drivesync@drivesync-org.github.io"
```

Log out and back in if the icon persists. These commands **do not uninstall DriveSync** or change its data.

## Troubleshooting

```bash
gnome-shell --version
gnome-extensions list
gnome-extensions info drivesync@drivesync-org.github.io
journalctl --user -b | grep -iE 'gnome-shell|drivesync'
```

If the extension does not appear, confirm the exact UUID directory, the installed paths (`extension.js`, `metadata.json`, `provider/dbusProvider.js`, `provider/presentation.js`, `icons/`), Shell version, and try a new login session.

## Architecture and adapter contract

`extension.js` renders the UI. `provider/dbusProvider.js` watches the production bus name, reads Desktop1 asynchronously without activation and consumes complete snapshots from PropertiesChanged. Revisions are scoped to each unique owner. `provider/presentation.js` renders producer-supplied health independently of effective mutations. It never derives or aggregates health or convergence.

See the [canonical contract](https://github.com/rafatosta/drivesync/blob/main/docs/DESKTOP_INTEGRATION.md).

## Development and release policy

The GNOME Extensions release ZIP is the primary distribution target. Debian, RPM and Arch packaging will be added and validated independently. The Fedora RPM package name is `gnome-shell-extension-drivesync`; RPM packaging is not yet implemented. Pull requests should validate the extension; pushes to `main` may create development artifacts; version tags will produce releases once CI workflows are ready. **No automated packaging or publishing pipeline is claimed in v0.1.**

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Please report your GNOME Shell version, distribution, steps to reproduce, expected/actual behavior, and logs without credentials or private file paths. Keep changes small and verifiable.

## Current limitations

- GNOME Shell runtime tests are pending; compatibility with declared versions is not yet guaranteed.
- The indicator expects an additive Desktop1 string field `health` at snapshot and account level: `healthy`, `pending`, or `needs-attention`. Until DriveSync supplies it, health is shown as unavailable; unknown values are handled identically. This consumer-side contract is provisional.
- The hover tooltip and visuals need accessibility and layout testing.
- Custom DriveSync symbolic icons are bundled; actual Shell rendering and theme recoloring still require runtime testing.
- Live Shell integration, packaging and GNOME Extensions publication still require validation.

