import Gio from 'gi://Gio';

// Artwork for the provider names published by DriveSync. Others get a generic icon.
const PROVIDER_ICONS = new Map([
    ['Google Drive', 'google-drive.svg'],
    ['Dropbox', 'dropbox.svg'],
]);

export function statusIconDirectory(directory) {
    return directory.get_child('icons').get_child('hicolor')
        .get_child('scalable').get_child('status');
}

export function providerIcon(directory, provider) {
    const file = PROVIDER_ICONS.get(provider);
    return file
        ? new Gio.FileIcon({file: directory.get_child(file)})
        : new Gio.ThemedIcon({name: 'network-server-symbolic'});
}

// The icon of the installed application, or the cloud of this extension without it.
export function applicationIcon(directory) {
    const app = Gio.DesktopAppInfo?.new?.('com.rtosta.DriveSync.desktop');
    return app?.get_icon() ??
        new Gio.FileIcon({file: directory.get_child('drivesync-synced-symbolic.svg')});
}
