import GObject from 'gi://GObject';
import St from 'gi://St';
import Gio from 'gi://Gio';
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as QuickSettings from 'resource:///org/gnome/shell/ui/quickSettings.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Extension, gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import {DbusProvider} from './provider/dbusProvider.js';
import {AVAILABILITY, unavailable} from './provider/snapshot.js';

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
        // Keep this read-only: clicking the tile opens its details, not a sync control.
        this.connect('clicked', () => this.menu.open());
        this._accounts = new PopupMenu.PopupMenuSection();
        this.menu.addMenuItem(this._accounts);
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        this.menu.addAction(_('Open DriveSync'), openDriveSync);
    }

    render(snapshot) {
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
        const margin = 8;
        const left = (monitor?.x ?? 0) + margin;
        const top = (monitor?.y ?? 0) + margin;
        const right = (monitor ? monitor.x + monitor.width : global.stage.width) - margin;
        const bottom = (monitor ? monitor.y + monitor.height : global.stage.height) - margin;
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
        for (const account of snapshot.accounts)
            this._popup.add_child(statusRow(account, account.name));
        // Without accounts, retain a useful visible status instead of an empty popup.
        if (snapshot.accounts.length === 0)
            this._popup.add_child(statusRow(snapshot.home, snapshot.home.title));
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
