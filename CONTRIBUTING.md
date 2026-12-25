# Contributing to DriveSync GNOME Shell

Thank you for contributing. This project is an **experimental GNOME Shell extension** until its interface has been validated.

## Before you start

1. Search existing issues and pull requests.
2. Open an issue for major behavior or API changes before implementing them.
3. Prefer small, focused pull requests that can be tested in a real GNOME Shell session.
4. Do not add direct database access or make the indicator depend on DriveSync engine internals.

## Local development

Follow the [installation steps](README.md#other-distributions).

After changing code, reinstall and reload it in a new GNOME session if required. Test live synchronization, owner loss, restart and privacy changes and verify that disabling the extension removes the icon and tile without errors.

Useful diagnostics:

```bash
gnome-shell --version
gnome-extensions info drivesync@drivesync-org.github.io
journalctl --user -b | grep -iE 'gnome-shell|drivesync'
```

## Code boundaries

- `extension.js`: layout of the system indicator, separate panel button and menus, lifecycle.
- `prefs.js` and `schemas/`: extension preferences. Run `make schemas` after changing the schema.
- `provider/dbusProvider.js`: read-only session bus subscription to the status cards.
- `provider/snapshot.js`: snapshot validation and local unavailable/incompatible fallbacks.
- `provider/icons.js`: artwork of the providers and of DriveSync.
- `provider/surface.js`: follows a list published by DriveSync and declares that it is shown
  here, which silences the notifications about it.
- `provider/transfers.js`: the file transfers and their cancellation.
- `provider/deletions.js`: the deletions that wait for the user and their answers.
- `downloads/transferList.js`: which published transfers the panel follows, without Shell dependencies.
- `downloads/batch.js`: which downloads are displayed and for how long, without Shell dependencies.
- `downloads/reviewQueue.js`: which deletion is asked next and whether it can be answered
  here, without Shell dependencies.
- `downloads/row.js`: one subject of the panel, with its icons and basic information.
- `downloads/reviewCard.js`: the question about a set of deletions.
- `downloads/island.js`: panel below the top bar with the downloads and the deletions.
- `downloads/demo.js`: simulated downloads and deletions, offered only by the Devel extension.
- `stylesheet.css`: menu and download panel styling.

DriveSync publishes the Home cards (texts, translations, icons and tone). Render them
unchanged; never classify synchronization states, map states to icons or compose
status messages in the extension.

Do not open network connections or read DriveSync local data from the D-Bus provider. Avoid polling when a signal or callback can be used.

## Pull requests

- Use English for commit messages and code comments.
- Describe motivation, scope, GNOME Shell version, Linux distribution, tests performed, and known limitations.
- Include screenshots for visual/layout changes where possible.
- Test installation, enabling, all states, disabling, and removal.
- Never include tokens, private file paths, email addresses or other user data in diagnostics.

## Release priorities

1. Correct operation and GNOME Extensions compatibility.
2. Validation of user-facing layout and accessibility.
3. Reproducible source and distro packages (RPM, DEB and Arch), incrementally.

Branch CI and SemVer tag release packaging cover Fedora 44, 45 and Rawhide.
