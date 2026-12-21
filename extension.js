import GObject from 'gi://GObject';
import St from 'gi://St';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as QuickSettings from 'resource:///org/gnome/shell/ui/quickSettings.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Extension, gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import {DbusProvider} from './provider/dbusProvider.js';
import {AVAILABILITY} from './provider/snapshot.js';

const APP_ID = 'com.rtosta.DriveSync.desktop';

function openDriveSync() {
    const app = Gio.DesktopAppInfo.new(APP_ID);
    if (app) {
        app.launch([], null);
        return;
    }
    Main.notify('DriveSync', _('Application not found: %s').format(APP_ID));
}

function verticalBox(properties = {}) {
    const box = new St.BoxLayout(properties);
    if ('orientation' in box)
        box.orientation = Clutter.Orientation.VERTICAL;
    else
        box.vertical = true;
    return box;
}

// A compact status row displays only the name and the producer's icon.
// The full published status remains available to assistive technology.
function statusRow(status, name) {
    const row = new St.BoxLayout({
        x_expand: true,
        style_class: 'drivesync-status-row',
        accessible_name: [name, status.title, status.description]
            .filter(Boolean).filter((value, i, all) => all.indexOf(value) === i).join('. '),
    });
    row.add_child(new St.Icon({
        icon_name: status.icon,
        style_class: `drivesync-status-icon drivesync-tone-${status.tone}`,
        y_align: Clutter.ActorAlign.CENTER,
    }));
    row.add_child(new St.Label({
        text: name,
        x_expand: true,
        x_align: Clutter.ActorAlign.START,
        y_align: Clutter.ActorAlign.CENTER,
        style_class: 'drivesync-status-name',
    }));
    return row;
}

const DriveSyncMenu = GObject.registerClass(
class DriveSyncMenu extends QuickSettings.QuickMenuToggle {
    _init(iconDirectory) {
        super._init({title: 'DriveSync', toggleMode: false});
        this._iconDirectory = iconDirectory;
        this._availability = AVAILABILITY.UNAVAILABLE;
        this.connect('clicked', () => {
            if (this._availability === AVAILABILITY.UNAVAILABLE) {
                Gio.DBus.session.call('org.freedesktop.DBus', '/org/freedesktop/DBus',
                    'org.freedesktop.DBus', 'StartServiceByName',
                    new GLib.Variant('(su)', ['com.rtosta.DriveSync', 0]),
                    null, Gio.DBusCallFlags.NONE, -1, null, (connection, result) => {
                        try {
                            connection.call_finish(result);
                        } catch {
                            openDriveSync();
                        }
                    });
            } else {
                this.menu.open();
            }
        });
        this._accounts = new PopupMenu.PopupMenuSection();
        this.menu.addMenuItem(this._accounts);
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        this.menu.addAction(_('Open DriveSync'), openDriveSync);
        // Account cards are only built while the menu is visible.
        this._dirty = true;
        this.menu.connect('open-state-changed', (_menu, open) => {
            if (open && this._dirty && this._snapshot)
                this._renderAccounts();
        });
    }

    render(snapshot) {
        this._snapshot = snapshot;
        this._availability = snapshot.availability;
        this.icon_name = snapshot.home.icon;
        this.checked = snapshot.availability === AVAILABILITY.AVAILABLE;
        this.subtitle = snapshot.home.title;
        this.menu.setHeader(snapshot.home.icon, 'DriveSync', snapshot.home.title);
        this._dirty = true;
        if (this.menu.isOpen)
            this._renderAccounts();
        else if (snapshot.availability !== AVAILABILITY.AVAILABLE)
            this._accounts.removeAll();
    }

    _renderAccounts() {
        this._dirty = false;
        this._accounts.removeAll();
        for (const account of this._snapshot.accounts) {
            const item = new PopupMenu.PopupBaseMenuItem({
                reactive: false, can_focus: false, style_class: 'drivesync-card',
            });
            item.accessible_name = [account.name, account.title, account.description]
                .filter(Boolean).join('. ');
            const leading = new St.Icon({
                style_class: 'drivesync-card-icon',
                y_align: Clutter.ActorAlign.CENTER,
            });
            if (account.provider === 'Google Drive')
                leading.gicon = new Gio.FileIcon({file: this._iconDirectory.get_child('google-drive.svg')});
            else
                leading.icon_name = 'network-server-symbolic';
            item.add_child(leading);
            const labels = verticalBox({x_expand: true, style_class: 'drivesync-card-labels'});
            labels.add_child(new St.Label({text: account.name, style_class: 'drivesync-card-title'}));
            labels.add_child(statusRow(account, account.title));
            item.add_child(labels);
            this._accounts.addMenuItem(item);
        }
    }
});

// Shown inside GNOME's own system indicators, next to network, sound and battery.
const DriveSyncIndicator = GObject.registerClass(
class DriveSyncIndicator extends QuickSettings.SystemIndicator {
    _init(provider, directory) {
        super._init();
        this._iconDirectory = directory.get_child('icons').get_child('hicolor')
            .get_child('scalable').get_child('status');
        this._statusIcon = this._addIndicator();
        this._menuToggle = new DriveSyncMenu(this._iconDirectory);
        this.quickSettingsItems.push(this._menuToggle);
        this._unsubscribe = provider.subscribe(snapshot => this._render(snapshot));
    }

    _render(snapshot) {
        this._statusIcon.gicon = new Gio.FileIcon({
            file: this._iconDirectory.get_child(`${snapshot.panelIcon}.svg`),
        });
        this._statusIcon.accessible_name = `DriveSync: ${snapshot.home.title}`;
        this._menuToggle.render(snapshot);
    }

    destroy() {
        this._unsubscribe?.();
        this._unsubscribe = null;
        this.quickSettingsItems.forEach(item => item.destroy());
        this.quickSettingsItems = [];
        super.destroy();
    }
});

export default class DriveSyncExtension extends Extension {
    enable() {
        this._provider = new DbusProvider(_);
        this._indicator = new DriveSyncIndicator(this._provider, this.dir);
        Main.panel.statusArea.quickSettings.addExternalIndicator(this._indicator);
    }

    disable() {
        this._indicator?.destroy();
        this._indicator = null;
        this._provider?.dispose();
        this._provider = null;
    }
}
