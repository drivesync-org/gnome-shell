import GObject from 'gi://GObject';
import St from 'gi://St';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as QuickSettings from 'resource:///org/gnome/shell/ui/quickSettings.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Extension, gettext as _, ngettext} from 'resource:///org/gnome/shell/extensions/extension.js';
import {DbusProvider} from './provider/dbusProvider.js';
import {TransfersProvider} from './provider/transfers.js';
import {AVAILABILITY} from './provider/snapshot.js';
import {DownloadIsland} from './downloads/island.js';
import {DownloadDemo} from './downloads/demo.js';

const APP_ID = 'com.rtosta.DriveSync.desktop';
// Skips the summary when the pointer only crosses the icon.
const HOVER_DELAY_MS = 300;
const HOVER_MAX_ACCOUNTS = 6;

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

// A read-only summary shown under the icon while the pointer rests on it. It
// never takes pointer events, so clicks still reach GNOME's own button.
class HoverSummary {
    constructor(indicator, systemMenu, getInset) {
        this._indicator = indicator;
        this._getInset = getInset;
        this._systemMenu = systemMenu;
        this._timeout = 0;
        this._box = verticalBox({
            style_class: 'dash-label drivesync-hover', visible: false, reactive: false,
        });
        Main.layoutManager.addTopChrome(this._box);
        indicator.track_hover = true;
        indicator.connectObject('notify::hover', () => this._hoverChanged(), this);
        systemMenu.connectObject('open-state-changed', () => this._hide(), this);
    }

    render(snapshot) {
        this._snapshot = snapshot;
        if (this._box.visible)
            this._show();
    }

    // Follows the download island, which can be open right below the icon.
    arrange() {
        if (this._box.visible)
            this._place();
    }

    _hoverChanged() {
        this._hide();
        if (!this._indicator.hover || this._systemMenu.isOpen)
            return;
        this._timeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, HOVER_DELAY_MS, () => {
            this._timeout = 0;
            this._show();
            return GLib.SOURCE_REMOVE;
        });
    }

    _show() {
        const {home} = this._snapshot;
        // Accounts that need the person come first, so the limit never hides them.
        const needsAttention = account => account.tone === 'warning';
        const accounts = this._snapshot.accounts
            .toSorted((a, b) => needsAttention(b) - needsAttention(a));
        this._box.destroy_all_children();
        this._box.add_child(new St.Label({
            text: 'DriveSync',
            x_align: Clutter.ActorAlign.START,
            style_class: 'drivesync-hover-title',
        }));
        // A single account already tells the whole status.
        if (accounts.length !== 1)
            this._box.add_child(statusRow(home, home.title));
        if (accounts.length > 0)
            this._box.add_child(this._accountList(accounts));
        // Explains only what needs the person; routine states stay short.
        if (home.description && (home.tone === 'warning' || accounts.length === 0)) {
            const description = new St.Label({
                text: home.description, style_class: 'drivesync-hover-description',
            });
            description.clutter_text.line_wrap = true;
            description.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
            this._box.add_child(description);
        }
        this._box.show();
        this._place();
    }

    _accountList(accounts) {
        const list = verticalBox({style_class: 'drivesync-hover-accounts'});
        for (const account of accounts.slice(0, HOVER_MAX_ACCOUNTS)) {
            const row = statusRow(account, account.name);
            row.add_child(new St.Label({
                text: account.title,
                y_align: Clutter.ActorAlign.CENTER,
                style_class: 'drivesync-hover-status',
            }));
            list.add_child(row);
        }
        const hidden = accounts.length - HOVER_MAX_ACCOUNTS;
        if (hidden > 0) {
            list.add_child(new St.Label({
                text: ngettext('%d more account', '%d more accounts', hidden).format(hidden),
                x_align: Clutter.ActorAlign.START,
                style_class: 'drivesync-hover-status',
            }));
        }
        return list;
    }

    _place() {
        const monitor = Main.layoutManager.findMonitorForActor(this._indicator);
        if (!monitor) {
            this._box.hide();
            return;
        }
        const [x, y] = this._indicator.get_transformed_position();
        const [width, height] = this._indicator.get_transformed_size();
        const [boxWidth] = this._box.get_size();
        const gap = Math.round(height / 4);
        const left = x + (width - boxWidth) / 2;
        const rightmost = monitor.x + monitor.width - boxWidth - gap;
        this._box.set_position(
            Math.round(Math.max(monitor.x + gap, Math.min(rightmost, left))),
            Math.round(y + height + this._getInset() + gap));
    }

    _hide() {
        if (this._timeout)
            GLib.source_remove(this._timeout);
        this._timeout = 0;
        this._box.hide();
    }

    destroy() {
        this._hide();
        this._indicator.disconnectObject(this);
        this._indicator.track_hover = false;
        this._systemMenu.disconnectObject(this);
        this._box.destroy();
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
    _init(provider, directory, settings, systemMenu, getInset) {
        super._init();
        this._settings = settings;
        this._systemMenu = systemMenu;
        this._getInset = getInset;
        this._iconDirectory = statusIconDirectory(directory);
        this._statusIcon = this._addIndicator();
        this._menuToggle = new DriveSyncToggle(this._iconDirectory);
        this.quickSettingsItems.push(this._menuToggle);
        this._unsubscribe = provider.subscribe(snapshot => this._render(snapshot));
        settings.connectObject('changed::hover-summary', () => this._syncSummary(), this);
        this._syncSummary();
    }

    arrangeSummary() {
        this._summary?.arrange();
    }

    _syncSummary() {
        this._summary?.destroy();
        this._summary = null;
        if (this._settings.get_boolean('hover-summary')) {
            this._summary = new HoverSummary(this, this._systemMenu, this._getInset);
            this._summary.render(this._snapshot);
        }
    }

    _render(snapshot) {
        this._snapshot = snapshot;
        this._summary?.render(snapshot);
        this._statusIcon.gicon = new Gio.FileIcon({
            file: this._iconDirectory.get_child(`${snapshot.panelIcon}.svg`),
        });
        this._statusIcon.accessible_name = `DriveSync: ${snapshot.home.title}`;
        this._menuToggle.render(snapshot);
    }

    destroy() {
        this._unsubscribe?.();
        this._unsubscribe = null;
        this._settings.disconnectObject(this);
        this._summary?.destroy();
        this._summary = null;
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
            'changed::island-automatic', () => this._syncIsland(),
            'changed::island-style', () => this._syncIsland(), this);
        this._placeIcon();
        this._syncIsland();
    }

    // The Devel extension also offers simulated downloads.
    get _isDevel() {
        return this.uuid.startsWith('drivesync-devel@');
    }

    _syncIsland() {
        this._removeIsland();
        if (!this._settings.get_boolean('download-island'))
            return;
        const island = new DownloadIsland({
            style: this._settings.get_string('island-style'),
            getIcon: () => this._indicator,
            // Each source ignores what the other one lists.
            onCancel: transfer => {
                this._transfers.cancel(transfer);
                this._demo?.cancel(transfer);
            },
            onResize: () => this._indicator?.arrangeSummary?.(),
        });
        this._island = island;
        let real = [];
        let simulated = [];
        const show = () => island.setDownloads([...real, ...simulated]);
        this._transfers = new TransfersProvider({
            automatic: this._settings.get_boolean('island-automatic'),
            onChange: downloads => {
                real = downloads;
                show();
            },
        });
        if (this._isDevel) {
            this._demo = new DownloadDemo(downloads => {
                simulated = downloads;
                show();
            });
        }
    }

    _removeIsland() {
        this._transfers?.dispose();
        this._transfers = null;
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
            const {quickSettings} = Main.panel.statusArea;
            this._indicator = new DriveSyncIndicator(this._provider, this.dir,
                this._settings, quickSettings.menu,
                () => this._island?.heightBelowIcon ?? 0);
            quickSettings.addExternalIndicator(this._indicator);
        }
        if (this._isDevel)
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
