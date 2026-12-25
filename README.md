# DriveSync for GNOME Shell

See whether your files are synchronized without opening
[DriveSync](https://drivesync-org.github.io/).

This optional extension adds DriveSync to the GNOME top bar and Quick Settings menu.

<img src="docs/screenshot.png" alt="DriveSync in the GNOME Quick Settings menu, showing a Google Drive and a Dropbox account, both synchronized" width="450">

## What it does

- Shows a cloud icon in the top bar with the current synchronization status.
- Lists your accounts and the status of each one in Quick Settings.
- Shows the progress of your downloads in a small panel below the top bar, where you can also
  stop them.
- Asks there before files go to the trash, so you can answer without opening DriveSync.
- Opens DriveSync from the same menu.

<img src="docs/download.png" alt="A small panel below the clock with the name of a file, its progress at 41% and the icons to stop the download or hide the panel" width="500">

You can turn off each of these extras in the [settings](#settings).

DriveSync keeps synchronizing your files with or without the extension.

## Requirements

- GNOME 50 or 51
- DriveSync installed as a Flatpak

## Install

### Fedora 44 and 45

```sh
sudo dnf copr enable rafatosta/drivesync
sudo dnf install gnome-shell-extension-drivesync
```

Then [turn on the extension](#turn-on-the-extension).

### Other distributions

There are no packages for other distributions yet, but you can install the extension
manually on any of them with GNOME 50 or 51. Install `git` and `gettext` first, then run:

```sh
git clone https://github.com/drivesync-org/gnome-shell.git
cd gnome-shell
gnome-extensions pack --force --podir=po --extra-source=provider --extra-source=downloads --extra-source=icons
gnome-extensions install --force drivesync@drivesync-org.github.io.shell-extension.zip
```

Then [turn on the extension](#turn-on-the-extension).

## Turn on the extension

1. Log out and log back in.
2. Open the **Extensions** app and turn on **DriveSync GNOME Shell**, or run:

   ```sh
   gnome-extensions enable drivesync@drivesync-org.github.io
   ```

The menu may show generic names such as "Account 1". To see your account names, open
DriveSync and turn on **Share Synchronization Details** under
**Preferences → Desktop Integration**. This also lets other apps in your session see
file names and local folder paths.

## Settings

Open the **Extensions** app and choose the settings of **DriveSync GNOME Shell**:

<img src="docs/preferences.png" alt="Extension settings: icon position, accounts on hover, download progress, deletions, the three panel styles and automatic synchronization" width="500">

- **Icon Position:** where the DriveSync icon appears. See [below](#choose-where-the-icon-appears).
- **Show Accounts on Hover:** shows your accounts when you point at the icon.
- **Download Progress:** shows the panel while a file is being downloaded.
- **Deletions Waiting for You:** asks about deletions in the same panel.
- **Minimal**, **Compact** and **Next to the Icon:** the [styles of the panel](#download-progress).
- **Include Automatic Synchronization:** also shows the files that DriveSync sends and receives
  by itself.

## Choose where the icon appears

- **With the System Icons** (default): point at the icon to see your accounts. Clicking
  opens Quick Settings, where DriveSync has its own tile.
- **Separate in the Top Bar**: clicking opens the same menu with your accounts.

<img src="docs/icon-separate.png" alt="DriveSync as a separate top bar button, with its menu showing a Google Drive and a Dropbox account, both synchronized" width="400">

## Download progress

Needs DriveSync 0.1.4 or later.

When a file you open takes more than a moment to download, a small panel slides out of the top bar
and leaves by itself when it finishes. It gives way to notifications, the calendar and
full-screen windows. In the extension's settings you can turn it off or pick a style:

- **Minimal** (default): only the percentage. Point at it to see the file.

  <img src="docs/downloads-minimal.gif" alt="A small tab below the clock showing the download percentage, which grows to show the file name when the pointer is over it" width="600">

- **Compact:** always shows the file and its progress. With several downloads, click
  the title to see the list and cancel any of them.

  <img src="docs/downloads-compact.gif" alt="A panel below the clock with the overall progress of three downloads, opened into a list where one of them is cancelled" width="600">

- **Next to the Icon:** the same as Compact, below the DriveSync icon. In any style, a
  failed download stays until you close it, as shown here.

  <img src="docs/downloads-icon.gif" alt="A panel below the DriveSync icon showing a download that fails and is then closed" width="600">

The panel uses icons. Point at one to see what it does, and click the title for the basic
information and a shortcut to DriveSync:

- **■** stops the download. What was already downloaded is kept, so opening the file again
  continues from there.
- **×** only hides the panel: the download goes on, and the panel comes back if it fails.

The panel follows the color and the transparency of your top bar.

The files that appear with **Include Automatic Synchronization** cannot be cancelled there.

File names only appear while **Share Synchronization Details** is on in DriveSync's settings.

## Deletions

Needs DriveSync 0.1.4 or later.

When DriveSync needs your confirmation before moving files to the trash, the question appears
in the same panel, below the top bar:

<img src="docs/deletions.png" alt="A panel below the clock with the Google Drive logo and a small trash can, the names of three deleted items and the icons to keep them, move them to the trash and decide later" width="400">

The icon on the left shows which trash the files would go to: the provider's or this
computer's. The others are:

- **Arrow:** keeps the files and brings them back where they were deleted.
- **Trash can:** moves them to that trash. You can still restore them from there.
- **×:** leaves the decision for later. Nothing is deleted until you answer.

You can only answer there when all the file names fit in the panel, up to five, and
**Share Synchronization Details** is on in DriveSync's settings. Otherwise, the panel takes
you to DriveSync to review them. You can turn the questions off in the extension's settings.

## Notifications

While the panel shows a download or a deletion, DriveSync does not also send a notification
about it. Conflicts and other problems still arrive as notifications, and so does everything
else when the extension is off. To get them all again, turn off **Avoid Repeated
Notifications** in DriveSync's preferences.

## Update

- **Fedora:** run `sudo dnf upgrade`.
- **Manual installation:** run `git pull` in the `gnome-shell` folder, then repeat the
  `pack` and `install` commands.

Log out and log back in to finish.

## Remove

- **Fedora:** run `sudo dnf remove gnome-shell-extension-drivesync`.
- **Manual installation:** run `gnome-extensions uninstall drivesync@drivesync-org.github.io`.

DriveSync and your files are not affected.

## Something not working?

- **The extension does not appear:** log out and log back in, and check that
  `gnome-shell --version` shows 50 or 51.
- **It shows "DriveSync unavailable":** open DriveSync.
- **It shows "Incompatible DriveSync version":** update both DriveSync and the extension.

If the problem continues, [open an issue](https://github.com/drivesync-org/gnome-shell/issues).

## License

[GPL-3.0 or later](LICENSE)
