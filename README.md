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

Start DriveSync, open Quick Settings and observe changes during synchronization. Quit DriveSync and verify that details clear; restart it and verify that the indicator reconnects. Toggle Share Synchronization Details in DriveSync preferences and verify that account names are replaced with generic account labels when sharing is disabled.

## Update

From your existing local checkout:

```bash
git remote set-url origin https://github.com/drivesync-org/gnome-shell.git
git pull --ff-only
UUID=drivesync@drivesync-org.github.io
TARGET="$HOME/.local/share/gnome-shell/extensions/$UUID"
gnome-extensions disable "$UUID" || true
mkdir -p "$TARGET"
cp -r extension.js metadata.json stylesheet.css provider icons "$TARGET/"
```

Log out and back in before enabling the extension again, so GNOME Shell loads the updated JavaScript modules:

```bash
gnome-extensions enable drivesync@drivesync-org.github.io
```

### Migration from the former UUID

Only users of the old development installation need this one-time step:

```bash
gnome-extensions disable drivesync-indicator@rtosta.com || true
gnome-extensions uninstall drivesync-indicator@rtosta.com
```

Then follow the installation instructions above (or the update procedure if you already have a checkout).

## Disable or remove

**Disable only** (keeps files):

```bash
gnome-extensions disable drivesync@drivesync-org.github.io
```

**Remove** the user-local installation:

```bash
gnome-extensions disable drivesync@drivesync-org.github.io || true
gnome-extensions uninstall drivesync@drivesync-org.github.io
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

The consumer uses `com.rtosta.DriveSync.Desktop1` on the session bus and requires `ApiVersion = 1`. See the [DriveSync application repository](https://github.com/rafatosta/drivesync) for the producer implementation.

## Distribution

Installation from source is currently supported. Automated packaging and publishing are not implemented. The reserved Fedora RPM package name is `gnome-shell-extension-drivesync`.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Please report your GNOME Shell version, distribution, steps to reproduce, expected/actual behavior, and logs without credentials or private file paths. Keep changes small and verifiable.

## Current limitations

- GNOME Shell versions 48–51 are declared in the metadata; runtime compatibility has not been fully verified.
- Missing or unknown Desktop1 `health` values are displayed as unavailable. Recognized values are `healthy`, `checking`, `pending`, and `needs-attention`. Checking is neutral; active transfers show Synchronizing without hiding concrete problems.
- GNOME Extensions publication and distribution packages are not yet available.
