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
import {DeletionsProvider} from './provider/deletions.js';
import {TransfersProvider} from './provider/transfers.js';
import {AVAILABILITY} from './provider/snapshot.js';
import {DownloadIsland} from './downloads/island.js';
import {DownloadDemo} from './downloads/demo.js';

const APP_ID = 'com.rtosta.DriveSync.desktop';
// Skips the card when the pointer only crosses the icon, and gives it time to
// reach the card.
const HOVER_DELAY_MS = 300;

function openDriveSync() {
    const app = Gio.DesktopAppInfo.new(APP_ID);
    if (app) {
        // Without it, the Shell announces the window instead of bringing it up.
        app.launch([], global.create_app_launch_context(0, -1));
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

function panelIcon(iconDirectory, snapshot) {
    return new Gio.FileIcon({file: iconDirectory.get_child(`${snapshot.panelIcon}.svg`)});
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

// Fills a menu with the account cards and the application action. The menus that
// open from the icon are this same card, headed by the overall status; the Quick
// Settings tile already shows that status in the header of its own menu.
class AccountsMenu {
    constructor(menu, iconDirectory, {showHome = false} = {}) {
        this._menu = menu;
        this._iconDirectory = iconDirectory;
        // Account cards are only built while the menu is visible. Connect before
        // adding separators, which hide themselves next to an empty section.
        this._dirty = true;
        menu.connect('open-state-changed', (_menu, open) => {
            if (open && this._dirty && this._snapshot)
                this._renderAccounts();
        });
        if (showHome) {
            this._home = new PopupMenu.PopupMenuSection();
            menu.addMenuItem(this._home);
            this._homeSeparator = new PopupMenu.PopupSeparatorMenuItem();
            menu.addMenuItem(this._homeSeparator);
        }
        this._accounts = new PopupMenu.PopupMenuSection();
        menu.addMenuItem(this._accounts);
        menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        menu.addAction(_('Open DriveSync'), openDriveSync);
    }

    render(snapshot) {
        this._snapshot = snapshot;
        this._dirty = true;
        if (this._home) {
            const gicon = panelIcon(this._iconDirectory, snapshot);
            this._home.removeAll();
            this._home.addMenuItem(cardItem('DriveSync', snapshot.home, {gicon}));
        }
        if (this._menu.isOpen)
            this._renderAccounts();
        else if (snapshot.availability !== AVAILABILITY.AVAILABLE)
            this._accounts.removeAll();
    }

    _renderAccounts() {
        this._dirty = false;
        this._accounts.removeAll();
        // Separators only update themselves when the menu opens.
        if (this._homeSeparator)
            this._homeSeparator.visible = this._snapshot.accounts.length > 0;
        for (const account of this._snapshot.accounts) {
            const providerIcon = PROVIDER_ICONS.get(account.provider);
            const icon = providerIcon
                ? {gicon: new Gio.FileIcon({file: this._iconDirectory.get_child(providerIcon)})}
                : {icon_name: 'network-server-symbolic'};
            this._accounts.addMenuItem(cardItem(account.name, account, icon));
        }
    }
}

// Opens the card while the pointer rests on the icon among GNOME's indicators or
// on the card itself. It takes no grab, so clicks still reach GNOME's own button.
class HoverCard {
    constructor(indicator, iconDirectory, systemMenu, getInset) {
        this._indicator = indicator;
        this._systemMenu = systemMenu;
        this._getInset = getInset;
        this._timeout = 0;
        this.menu = new PopupMenu.PopupMenu(indicator, 0.5, St.Side.TOP);
        this.menu.actor.add_style_class_name('panel-menu');
        this.menu.actor.track_hover = true;
        this.menu.actor.hide();
        Main.layoutManager.addTopChrome(this.menu.actor);
        this._accountsMenu = new AccountsMenu(this.menu, iconDirectory, {showHome: true});
        indicator.track_hover = true;
        for (const actor of [indicator, this.menu.actor])
            actor.connectObject('notify::hover', () => this._hoverChanged(), this);
        systemMenu.connectObject('open-state-changed', () => this._close(), this);
    }

    render(snapshot) {
        this._accountsMenu.render(snapshot);
    }

    // Follows the download island, which can be open right below the icon.
    arrange() {
        const {scale_factor: scaleFactor} = St.ThemeContext.get_for_stage(global.stage);
        const inset = this._getInset() / scaleFactor;
        this.menu.actor.style = inset > 0 ? `-boxpointer-gap: ${inset}px;` : null;
    }

    _hoverChanged() {
        this._cancelTimeout();
        const wanted = this._indicator.hover || this.menu.actor.hover;
        if (wanted === this.menu.isOpen)
            return;
        this._timeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, HOVER_DELAY_MS, () => {
            this._timeout = 0;
            if (wanted)
                this._open();
            else
                this._close();
            return GLib.SOURCE_REMOVE;
        });
    }

    _open() {
        if (this._systemMenu.isOpen)
            return;
        // Pointing at an action must not take the keyboard from the window in use.
        for (const item of this.menu.box.get_children())
            item.can_focus = false;
        this.arrange();
        this.menu.open();
    }

    _close() {
        this._cancelTimeout();
        this.menu.close();
    }

    _cancelTimeout() {
        if (this._timeout)
            GLib.source_remove(this._timeout);
        this._timeout = 0;
    }

    destroy() {
        this._cancelTimeout();
        this._systemMenu.disconnectObject(this);
        this._indicator.disconnectObject(this);
        this._indicator.track_hover = false;
        this.menu.actor.disconnectObject(this);
        this.menu.destroy();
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
    _init(provider, directory, {systemMenu, showCard, getInset}) {
        super._init();
        this._iconDirectory = statusIconDirectory(directory);
        this._statusIcon = this._addIndicator();
        this._menuToggle = new DriveSyncToggle(this._iconDirectory);
        this.quickSettingsItems.push(this._menuToggle);
        if (showCard)
            this._card = new HoverCard(this, this._iconDirectory, systemMenu, getInset);
        this._unsubscribe = provider.subscribe(snapshot => this._render(snapshot));
    }

    get menus() {
        return [this._menuToggle.menu, ...this._card ? [this._card.menu] : []];
    }

    arrangeCard() {
        this._card?.arrange();
    }

    _render(snapshot) {
        this._card?.render(snapshot);
        this._statusIcon.gicon = panelIcon(this._iconDirectory, snapshot);
        this._statusIcon.accessible_name = `DriveSync: ${snapshot.home.title}`;
        this._menuToggle.render(snapshot);
    }

    destroy() {
        this._unsubscribe?.();
        this._unsubscribe = null;
        this._card?.destroy();
        this._card = null;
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
        this._accountsMenu = new AccountsMenu(this.menu, this._iconDirectory, {showHome: true});
        this._unsubscribe = provider.subscribe(snapshot => this._render(snapshot));
    }

    _render(snapshot) {
        this._statusIcon.gicon = panelIcon(this._iconDirectory, snapshot);
        this.accessible_name = `DriveSync: ${snapshot.home.title}`;
        this._accountsMenu.render(snapshot);
    }

    get menus() {
        return [this.menu];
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
            'changed::hover-summary', () => this._placeIcon(),
            'changed::download-island', () => this._syncIsland(),
            'changed::deletion-prompts', () => this._syncIsland(),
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
        const downloads = this._settings.get_boolean('download-island');
        const deletions = this._settings.get_boolean('deletion-prompts');
        if (!downloads && !deletions)
            return;
        const island = new DownloadIsland({
            style: this._settings.get_string('island-style'),
            getIcon: () => this._indicator,
            // Each source ignores what the other one lists.
            onCancel: transfer => {
                this._transfers?.cancel(transfer);
                this._demo?.cancel(transfer);
            },
            onAnswer: (id, trash, onDone) => {
                if (this._demo?.answer(id))
                    onDone(true);
                else
                    this._deletions?.answer(id, trash, onDone);
            },
            onOpen: openDriveSync,
            onResize: () => this._indicator?.arrangeCard?.(),
        });
        this._island = island;
        let real = [];
        let simulated = [];
        const show = () => island.setDownloads([...real, ...simulated]);
        // What is turned off here stays with the notifications of DriveSync.
        if (downloads) {
            this._transfers = new TransfersProvider({
                automatic: this._settings.get_boolean('island-automatic'),
                onChange: list => {
                    real = list;
                    show();
                },
            });
        }
        let reviews = [];
        let simulatedReviews = [];
        const ask = () => island.setReviews([...reviews, ...simulatedReviews]);
        if (deletions) {
            this._deletions = new DeletionsProvider({
                onChange: list => {
                    reviews = list;
                    ask();
                },
            });
        }
        if (this._isDevel) {
            this._demo = new DownloadDemo(list => {
                simulated = list;
                show();
            }, list => {
                simulatedReviews = list;
                ask();
            });
        }
    }

    _removeIsland() {
        this._transfers?.dispose();
        this._transfers = null;
        this._deletions?.dispose();
        this._deletions = null;
        this._demo?.dispose();
        this._demo = null;
        this._island?.destroy();
        this._island = null;
    }

    _addDemoActions(menu) {
        menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem(_('Simulate')));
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
        menu.addAction(_('Deletion'), () => {
            Main.panel.closeQuickSettings();
            this._demo?.startDeletion();
        });
    }

    _placeIcon() {
        this._indicator?.destroy();
        if (this._settings.get_string('icon-position') === 'panel-button') {
            this._indicator = new DriveSyncButton(this._provider, this.dir);
            Main.panel.addToStatusArea(this.uuid, this._indicator);
        } else {
            const {quickSettings} = Main.panel.statusArea;
            this._indicator = new DriveSyncIndicator(this._provider, this.dir, {
                systemMenu: quickSettings.menu,
                showCard: this._settings.get_boolean('hover-summary'),
                getInset: () => this._island?.heightBelowIcon ?? 0,
            });
            quickSettings.addExternalIndicator(this._indicator);
        }
        if (this._isDevel)
            this._indicator.menus.forEach(menu => this._addDemoActions(menu));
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
