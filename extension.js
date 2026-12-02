import GObject from 'gi://GObject';
import St from 'gi://St';
import Gio from 'gi://Gio';
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as QuickSettings from 'resource:///org/gnome/shell/ui/quickSettings.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {DbusProvider} from './provider/dbusProvider.js';
import {STATES} from './provider/presentation.js';

const APP_ID = 'com.rtosta.DriveSync.desktop';
const ICONS = {
    [STATES.SYNCED]: 'drivesync-synced-symbolic',
    [STATES.SYNCING]: 'drivesync-syncing-symbolic',
    [STATES.PENDING]: 'drivesync-error-symbolic',
    [STATES.ERROR]: 'drivesync-error-symbolic',
    [STATES.DISCONNECTED]: 'drivesync-disconnected-symbolic',
    [STATES.UNKNOWN]: 'drivesync-paused-symbolic',
};

function stateIcon(directory, state) {
    const name = ICONS[state];
    if (!name)
        return new Gio.ThemedIcon({name: 'dialog-question-symbolic'});
    return new Gio.FileIcon({file: directory.get_child('icons').get_child('hicolor').get_child('scalable').get_child('status').get_child(`${name}.svg`)});
}

function openDriveSync() {
    const app = Gio.DesktopAppInfo.new(APP_ID);
    if (app) {
        app.launch([], null);
        return;
    }
    Main.notify('DriveSync', `Application not found: ${APP_ID}`);
}

const DriveSyncMenu = GObject.registerClass(
class DriveSyncMenu extends QuickSettings.QuickMenuToggle {
    _init(directory) {
        super._init({
            title: 'DriveSync', subtitle: 'Loading status…',
            gicon: stateIcon(directory, STATES.DISCONNECTED), toggleMode: false,
        });
        this._directory = directory;
        this.menu.setHeader('view-refresh-symbolic', 'DriveSync', 'Synchronization status');
        const card = new PopupMenu.PopupBaseMenuItem({reactive: false});
        const box = new St.BoxLayout({x_expand: true, style_class: 'drivesync-health-card'});
        if ('orientation' in box)
            box.orientation = Clutter.Orientation.VERTICAL;
        else
            box.vertical = true;
        this._healthIcon = new St.Icon({icon_size: 32, x_align: Clutter.ActorAlign.CENTER});
        this._healthTitle = new St.Label({style_class: 'drivesync-health-title', x_align: Clutter.ActorAlign.CENTER});
        this._description = new St.Label({x_align: Clutter.ActorAlign.CENTER});
        this._description.clutter_text.line_wrap = true;
        box.add_child(this._healthIcon);
        box.add_child(this._healthTitle);
        box.add_child(this._description);
        card.add_child(box);
        this.menu.addMenuItem(card);
        this._activity = new PopupMenu.PopupMenuItem('Synchronizing changes…', {reactive: false});
        this.menu.addMenuItem(this._activity);
        this._accounts = new PopupMenu.PopupMenuSection();
        this.menu.addMenuItem(this._accounts);
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        this.menu.addAction('Open DriveSync', openDriveSync);
    }

    render(snapshot) {
        this.gicon = stateIcon(this._directory, snapshot.state);
        this.subtitle = snapshot.state === STATES.SYNCING ? 'Synchronizing' : snapshot.message;
        this._healthIcon.icon_name = healthIcon(snapshot.health);
        this._healthTitle.text = snapshot.message;
        this._description.text = snapshot.description;
        this._activity.visible = snapshot.syncing;
        const key = JSON.stringify(snapshot.accounts);
        if (key !== this._accountKey) {
            this._accountKey = key;
            this._accounts.removeAll();
            for (const account of snapshot.accounts) {
                const row = new PopupMenu.PopupMenuItem(account.label, {reactive: false});
                row.add_child(new St.Icon({icon_name: healthIcon(account.health),
                    style_class: 'popup-menu-icon', accessible_name: account.health}));
                this._accounts.addMenuItem(row);
            }
        }
    }
});

function healthIcon(health) {
    if (health === STATES.SYNCED)
        return 'object-select-symbolic';
    if (health === STATES.UNKNOWN)
        return 'dialog-question-symbolic';
    if (health === STATES.DISCONNECTED)
        return 'network-offline-symbolic';
    return 'dialog-warning-symbolic';
}

const DriveSyncIndicator = GObject.registerClass(
class DriveSyncIndicator extends QuickSettings.SystemIndicator {
    _init(provider, directory) {
        super._init();
        this._statusIcon = this._addIndicator();
        this._directory = directory;
        this._statusIcon.gicon = stateIcon(directory, STATES.DISCONNECTED);
        this._statusIcon.accessible_name = 'DriveSync';
        this._menuItem = new DriveSyncMenu(directory);
        this.quickSettingsItems.push(this._menuItem);

        // The hover label is presentation only.
        this._tooltip = new St.Label({style_class: 'dash-label', visible: false});
        Main.uiGroup.add_child(this._tooltip);
        this._enterId = this._statusIcon.connect('enter-event', () => this._showTooltip());
        this._leaveId = this._statusIcon.connect('leave-event', () => this._tooltip.hide());
        this._unsubscribe = provider.subscribe(snapshot => this._render(snapshot));
    }

    _showTooltip() {
        const [x, y] = this._statusIcon.get_transformed_position();
        const [width, height] = this._statusIcon.get_transformed_size();
        this._tooltip.set_position(Math.max(0, Math.round(x + width / 2 - 100)), Math.round(y + height + 8));
        this._tooltip.show();
    }

    _render(snapshot) {
        this._statusIcon.gicon = stateIcon(this._directory, snapshot.state);
        this._statusIcon.accessible_name = `DriveSync: ${snapshot.message}`;
        this._tooltip.text = snapshot.state === STATES.SYNCING ? 'Synchronizing' : snapshot.message;
        this._menuItem.render(snapshot);
    }

    destroy() {
        this._unsubscribe?.();
        this._statusIcon.disconnect(this._enterId);
        this._statusIcon.disconnect(this._leaveId);
        this._tooltip.destroy();
        this.quickSettingsItems.forEach(item => item.destroy());
        super.destroy();
    }
});

export default class DriveSyncExtension extends Extension {
    enable() {
        this._provider = new DbusProvider();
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