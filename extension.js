import GObject from 'gi://GObject';
import St from 'gi://St';
import Gio from 'gi://Gio';
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as QuickSettings from 'resource:///org/gnome/shell/ui/quickSettings.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Extension, gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import {DbusProvider} from './provider/dbusProvider.js';
import {unavailable} from './provider/snapshot.js';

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

function label(text, styleClass) {
    const actor = new St.Label({text, x_expand: true, style_class: styleClass});
    actor.clutter_text.line_wrap = true;
    return actor;
}

// Every view renders published cards unchanged. Views differ only in layout
// and in how many of the published fields they show.
function cardRow(status, title, subtitles, iconSize) {
    const row = new St.BoxLayout({x_expand: true, style_class: 'drivesync-card-row'});
    row.add_child(new St.Icon({icon_name: status.icon, icon_size: iconSize,
        y_align: Clutter.ActorAlign.START, style_class: `drivesync-tone-${status.tone}`}));
    const text = verticalBox({x_expand: true});
    text.add_child(label(title, 'drivesync-card-title'));
    for (const subtitle of subtitles.filter(Boolean))
        text.add_child(label(subtitle, 'drivesync-card-subtitle'));
    row.add_child(text);
    return row;
}

const homeRow = (home, iconSize) => cardRow(home, home.title, [home.description], iconSize);

function accountRow(account, iconSize) {
    return cardRow(account, account.name,
        [account.title, account.description, account.provider], iconSize);
}

const DriveSyncMenu = GObject.registerClass(
class DriveSyncMenu extends QuickSettings.QuickMenuToggle {
    _init() {
        super._init({title: 'DriveSync', toggleMode: false});
        const home = new PopupMenu.PopupBaseMenuItem({reactive: false});
        this._home = verticalBox({x_expand: true, style_class: 'drivesync-home-card'});
        home.add_child(this._home);
        this.menu.addMenuItem(home);
        this._accounts = new PopupMenu.PopupMenuSection();
        this.menu.addMenuItem(this._accounts);
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        this.menu.addAction(_('Open DriveSync'), openDriveSync);
    }

    render(snapshot) {
        this.icon_name = snapshot.home.icon;
        this.subtitle = snapshot.home.title;
        this.menu.setHeader(snapshot.home.icon, 'DriveSync', snapshot.home.title);
        this._home.destroy_all_children();
        this._home.add_child(homeRow(snapshot.home, 32));
        this._accounts.removeAll();
        for (const account of snapshot.accounts) {
            const item = new PopupMenu.PopupBaseMenuItem({reactive: false});
            item.add_child(accountRow(account, 24));
            this._accounts.addMenuItem(item);
        }
    }
});

const DriveSyncIndicator = GObject.registerClass(
class DriveSyncIndicator extends QuickSettings.SystemIndicator {
    _init(provider, directory) {
        super._init();
        this._statusIcon = this._addIndicator();
        this._iconDirectory = directory.get_child('icons').get_child('hicolor')
            .get_child('scalable').get_child('status');
        this._menuItem = new DriveSyncMenu();
        this.quickSettingsItems.push(this._menuItem);

        // Panel status icons are not reactive: hover is tracked on the indicator box.
        this.reactive = true;
        this.track_hover = true;
        // The hover popup is passive and never intercepts pointer events.
        this._popup = verticalBox({style_class: 'dash-label drivesync-hover-popup',
            visible: false, reactive: false});
        Main.uiGroup.add_child(this._popup);
        this._quickSettings = Main.panel.statusArea.quickSettings;
        this._hoverId = this.connect('notify::hover', () => this._syncPopup());
        this._menuId = this._quickSettings.menu.connect('open-state-changed',
            () => this._syncPopup());
        this._render(unavailable(_));
        this._unsubscribe = provider.subscribe(snapshot => this._render(snapshot));
    }

    _syncPopup() {
        if (!this.hover || this._quickSettings.menu.isOpen || !this.is_mapped()) {
            this._popup.hide();
            return;
        }
        const [x, y] = this.get_transformed_position();
        const [width, height] = this.get_transformed_size();
        const monitor = Main.layoutManager.findMonitorForActor(this);
        const [, popupWidth] = this._popup.get_preferred_width(-1);
        const [, popupHeight] = this._popup.get_preferred_height(popupWidth);
        const left = monitor?.x ?? 0;
        const top = monitor?.y ?? 0;
        const right = monitor ? monitor.x + monitor.width : global.stage.width;
        const bottom = monitor ? monitor.y + monitor.height : global.stage.height;
        const popupX = Math.max(left, Math.min(right - popupWidth, x + (width - popupWidth) / 2));
        const popupY = Math.max(top, Math.min(bottom - popupHeight, y + height + 8));
        this._popup.set_position(Math.round(popupX), Math.round(popupY));
        Main.uiGroup.set_child_above_sibling(this._popup, null);
        this._popup.show();
    }

    _render(snapshot) {
        this._statusIcon.gicon = new Gio.FileIcon({
            file: this._iconDirectory.get_child(`${snapshot.panelIcon}.svg`),
        });
        this._statusIcon.accessible_name = `DriveSync: ${snapshot.home.title}`;
        this._popup.destroy_all_children();
        this._popup.add_child(homeRow(snapshot.home, 24));
        for (const account of snapshot.accounts)
            this._popup.add_child(accountRow(account, 16));
        this._menuItem.render(snapshot);
        if (this._popup.visible)
            this._syncPopup();
    }

    destroy() {
        this._unsubscribe?.();
        this.disconnect(this._hoverId);
        this._quickSettings.menu.disconnect(this._menuId);
        this._popup.destroy();
        this.quickSettingsItems.forEach(item => item.destroy());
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
