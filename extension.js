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
import {DownloadIsland} from './downloads/island.js';
import {DownloadDemo} from './downloads/demo.js';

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

// Artwork for the provider names published by DriveSync. Others get a generic icon.
const PROVIDER_ICONS = new Map([
    ['Google Drive', 'google-drive.svg'],
    ['Dropbox', 'dropbox.svg'],
]);

function statusIconDirectory(directory) {
    return directory.get_child('icons').get_child('hicolor')
        .get_child('scalable').get_child('status');
}

function cardItem(name, status, iconProperties) {
    const item = new PopupMenu.PopupBaseMenuItem({
        reactive: false, can_focus: false, style_class: 'drivesync-card',
    });
    item.accessible_name = [name, status.title, status.description]
        .filter(Boolean).join('. ');
    item.add_child(new St.Icon({
        ...iconProperties,
        style_class: 'drivesync-card-icon',
        y_align: Clutter.ActorAlign.CENTER,
    }));
    const labels = verticalBox({x_expand: true, style_class: 'drivesync-card-labels'});
    labels.add_child(new St.Label({text: name, style_class: 'drivesync-card-title'}));
    labels.add_child(statusRow(status, status.title));
    item.add_child(labels);
    return item;
}

// Fills a menu with the account cards and the application action. Shared by the
// Quick Settings tile and the separate panel button.
class AccountsMenu {
    constructor(menu, iconDirectory, header = null) {
        this._menu = menu;
        this._iconDirectory = iconDirectory;
        // Account cards are only built while the menu is visible. Connect before
        // adding separators, which hide themselves next to an empty section.
        this._dirty = true;
        menu.connect('open-state-changed', (_menu, open) => {
            if (open && this._dirty && this._snapshot)
                this._renderAccounts();
        });
        if (header) {
            menu.addMenuItem(header);
            this._headerSeparator = new PopupMenu.PopupSeparatorMenuItem();
            menu.addMenuItem(this._headerSeparator);
        }
        this._accounts = new PopupMenu.PopupMenuSection();
        menu.addMenuItem(this._accounts);
        menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        menu.addAction(_('Open DriveSync'), openDriveSync);
    }

    render(snapshot) {
        this._snapshot = snapshot;
        this._dirty = true;
        if (this._menu.isOpen)
            this._renderAccounts();
        else if (snapshot.availability !== AVAILABILITY.AVAILABLE)
            this._accounts.removeAll();
    }

    _renderAccounts() {
        this._dirty = false;
        this._accounts.removeAll();
        // Separators only update themselves when the menu opens.
        if (this._headerSeparator)
            this._headerSeparator.visible = this._snapshot.accounts.length > 0;
        for (const account of this._snapshot.accounts) {
            const providerIcon = PROVIDER_ICONS.get(account.provider);
            const icon = providerIcon
                ? {gicon: new Gio.FileIcon({file: this._iconDirectory.get_child(providerIcon)})}
                : {icon_name: 'network-server-symbolic'};
            this._accounts.addMenuItem(cardItem(account.name, account, icon));
        }
    }
}

const DriveSyncToggle = GObject.registerClass(
class DriveSyncToggle extends QuickSettings.QuickMenuToggle {
    _init(iconDirectory) {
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
        this._accountsMenu = new AccountsMenu(this.menu, iconDirectory);
    }

    render(snapshot) {
        this._availability = snapshot.availability;
        this.icon_name = snapshot.home.icon;
        this.checked = snapshot.availability === AVAILABILITY.AVAILABLE;
        this.subtitle = snapshot.home.title;
        this.menu.setHeader(snapshot.home.icon, 'DriveSync', snapshot.home.title);
        this._accountsMenu.render(snapshot);
    }
});

// Shown inside GNOME's own system indicators, next to network, sound and battery.
const DriveSyncIndicator = GObject.registerClass(
class DriveSyncIndicator extends QuickSettings.SystemIndicator {
    _init(provider, directory) {
        super._init();
        this._iconDirectory = statusIconDirectory(directory);
        this._statusIcon = this._addIndicator();
        this._menuToggle = new DriveSyncToggle(this._iconDirectory);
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

// A top bar button of its own, whose click opens the accounts directly.
const DriveSyncButton = GObject.registerClass(
class DriveSyncButton extends PanelMenu.Button {
    _init(provider, directory) {
        super._init(0.5, 'DriveSync');
        this._iconDirectory = statusIconDirectory(directory);
        this._statusIcon = new St.Icon({style_class: 'system-status-icon'});
        this.add_child(this._statusIcon);
        this._home = new PopupMenu.PopupMenuSection();
        this._accountsMenu = new AccountsMenu(this.menu, this._iconDirectory, this._home);
        this._unsubscribe = provider.subscribe(snapshot => this._render(snapshot));
    }

    _render(snapshot) {
        const gicon = new Gio.FileIcon({
            file: this._iconDirectory.get_child(`${snapshot.panelIcon}.svg`),
        });
        this._statusIcon.gicon = gicon;
        this.accessible_name = `DriveSync: ${snapshot.home.title}`;
        this._home.removeAll();
        this._home.addMenuItem(cardItem('DriveSync', snapshot.home, {gicon}));
        this._accountsMenu.render(snapshot);
    }

    destroy() {
        this._unsubscribe?.();
        this._unsubscribe = null;
        super.destroy();
    }
});

export default class DriveSyncExtension extends Extension {
    enable() {
        this._provider = new DbusProvider(_);
        this._settings = this.getSettings();
        this._settings.connectObject(
            'changed::icon-position', () => this._placeIcon(),
            'changed::download-island', () => this._syncIsland(),
            'changed::island-style', () => this._syncIsland(), this);
        this._placeIcon();
        this._syncIsland();
    }

    // Prototype: DriveSync does not send downloads to the island yet, so only the
    // Devel extension creates it, with simulated ones.
    get _simulated() {
        return this.uuid.startsWith('drivesync-devel@');
    }

    _syncIsland() {
        this._removeIsland();
        if (!this._simulated || !this._settings.get_boolean('download-island'))
            return;
        this._island = new DownloadIsland({
            style: this._settings.get_string('island-style'),
            getIcon: () => this._indicator,
            onCancel: id => this._demo.cancel(id),
        });
        this._demo = new DownloadDemo(downloads => this._island.setDownloads(downloads));
    }

    _removeIsland() {
        this._demo?.dispose();
        this._demo = null;
        this._island?.destroy();
        this._island = null;
    }

    _addDemoActions(menu) {
        menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem(_('Simulate Downloads')));
        for (const [scenario, label] of [
            ['single', _('One File')],
            ['several', _('Several Files')],
            ['failure', _('Failure')],
        ]) {
            menu.addAction(label, () => {
                Main.panel.closeQuickSettings();
                this._demo?.start(scenario);
            });
        }
    }

    _placeIcon() {
        this._indicator?.destroy();
        if (this._settings.get_string('icon-position') === 'panel-button') {
            this._indicator = new DriveSyncButton(this._provider, this.dir);
            Main.panel.addToStatusArea(this.uuid, this._indicator);
        } else {
            this._indicator = new DriveSyncIndicator(this._provider, this.dir);
            Main.panel.statusArea.quickSettings.addExternalIndicator(this._indicator);
        }
        if (this._simulated)
            this._addDemoActions(this._indicator.menu ?? this._indicator.quickSettingsItems[0].menu);
    }

    disable() {
        this._settings?.disconnectObject(this);
        this._settings = null;
        this._removeIsland();
        this._indicator?.destroy();
        this._indicator = null;
        this._provider?.dispose();
        this._provider = null;
    }
}
