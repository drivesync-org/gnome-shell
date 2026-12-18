import GObject from 'gi://GObject';
import St from 'gi://St';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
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
    _init() {
        super._init({title: 'DriveSync', toggleMode: false});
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
    }

    render(snapshot) {
        this._availability = snapshot.availability;
        this.icon_name = snapshot.home.icon;
        this.checked = snapshot.availability === AVAILABILITY.AVAILABLE;
        this.subtitle = snapshot.home.title;
        this.menu.setHeader(snapshot.home.icon, 'DriveSync', snapshot.home.title);
        this._accounts.removeAll();
        for (const account of snapshot.accounts) {
            const item = new PopupMenu.PopupBaseMenuItem({
                reactive: false, can_focus: false, style_class: 'drivesync-account-item',
            });
            item.accessible_name = [account.name, account.title, account.description]
                .filter(Boolean).join('. ');
            item.add_child(statusRow(account, account.name));
            this._accounts.addMenuItem(item);
        }
    }
});

const DriveSyncIndicator = GObject.registerClass(
class DriveSyncIndicator extends PanelMenu.Button {
    _init(provider, directory) {
        super._init(0.5, 'DriveSync');
        this._directory = directory.get_child('icons').get_child('hicolor')
            .get_child('scalable').get_child('status');
        this._statusIcon = new St.Icon({style_class: 'system-status-icon'});
        this.add_child(this._statusIcon);
        this._section = new PopupMenu.PopupMenuSection();
        this.menu.addMenuItem(this._section);
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        this.menu.addAction(_('Open DriveSync'), openDriveSync, 'application-x-executable-symbolic');
        this._dirty = true;
        this.menu.connect('open-state-changed', (_menu, open) => {
            if (open && this._dirty && this._snapshot)
                this._renderCards(this._snapshot);
        });
        this._unsubscribe = provider.subscribe(snapshot => this._render(snapshot));
    }

    _render(snapshot) {
        const cloud = new Gio.FileIcon({
            file: this._directory.get_child(`${snapshot.panelIcon}.svg`),
        });
        this._statusIcon.gicon = cloud;
        this.accessible_name = `DriveSync: ${snapshot.home.title}`;
        this._snapshot = snapshot;
        this._dirty = true;
        if (this.menu.isOpen)
            this._renderCards(snapshot);
        else if (snapshot.availability !== AVAILABILITY.AVAILABLE)
            this._section.removeAll();
    }

    _renderCards(snapshot) {
        this._dirty = false;
        const cloud = this._statusIcon.gicon;
        this._section.removeAll();
        const addCard = (name, status, icon, gicon = null) => {
            const item = new PopupMenu.PopupBaseMenuItem({
                reactive: false, can_focus: false, style_class: 'drivesync-card',
            });
            item.accessible_name = [name, status.title, status.description].filter(Boolean).join('. ');
            const leading = new St.Icon({style_class: 'drivesync-card-icon',
                y_align: Clutter.ActorAlign.CENTER});
            if (gicon)
                leading.gicon = gicon;
            else
                leading.icon_name = icon;
            item.add_child(leading);
            const labels = verticalBox({x_expand: true, style_class: 'drivesync-card-labels'});
            labels.add_child(new St.Label({text: name, style_class: 'drivesync-card-title'}));
            labels.add_child(statusRow(status, status.title));
            item.add_child(labels);
            this._section.addMenuItem(item);
        };
        addCard('DriveSync', snapshot.home, null, cloud);
        if (snapshot.accounts.length)
            this._section.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        for (const account of snapshot.accounts) {
            const google = account.provider === 'Google Drive';
            const providerIcon = google
                ? new Gio.FileIcon({file: this._directory.get_child('google-drive.svg')})
                : null;
            addCard(account.name, account, 'network-server-symbolic', providerIcon);
        }
    }

    destroy() {
        this._unsubscribe?.();
        super.destroy();
    }
});

export default class DriveSyncExtension extends Extension {
    enable() {
        this._provider = new DbusProvider(_);
        this._indicator = new DriveSyncIndicator(this._provider, this.dir);
        Main.panel.addToStatusArea(this.uuid, this._indicator, 0, 'right');
        this._quickIndicator = new QuickSettings.SystemIndicator();
        this._quickMenu = new DriveSyncMenu();
        this._quickIndicator.quickSettingsItems.push(this._quickMenu);
        Main.panel.statusArea.quickSettings.addExternalIndicator(this._quickIndicator);
        this._quickUnsubscribe = this._provider.subscribe(snapshot => this._quickMenu.render(snapshot));
    }

    disable() {
        this._quickUnsubscribe?.();
        this._quickUnsubscribe = null;
        this._quickMenu?.destroy();
        this._quickMenu = null;
        this._quickIndicator?.destroy();
        this._quickIndicator = null;
        this._indicator?.destroy();
        this._indicator = null;
        this._provider?.dispose();
        this._provider = null;
    }
}
