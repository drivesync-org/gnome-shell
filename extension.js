import GObject from 'gi://GObject';
import St from 'gi://St';
import Gio from 'gi://Gio';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as QuickSettings from 'resource:///org/gnome/shell/ui/quickSettings.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {DbusProvider} from './provider/dbusProvider.js';
import {STATES} from './provider/presentation.js';

const APP_ID = 'com.rtosta.DriveSync.desktop';
const ICONS = {
    [STATES.SYNCED]: 'drivesync-synced-symbolic',
    [STATES.UPLOADING]: 'drivesync-syncing-symbolic',
    [STATES.DOWNLOADING]: 'drivesync-syncing-symbolic',
    [STATES.SYNCING]: 'drivesync-syncing-symbolic',
    [STATES.PAUSED]: 'drivesync-paused-symbolic',
    [STATES.ERROR]: 'drivesync-error-symbolic',
    [STATES.DISCONNECTED]: 'drivesync-disconnected-symbolic',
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
            title: 'DriveSync',
            subtitle: 'Loading status…',
            gicon: stateIcon(directory, STATES.DISCONNECTED),
            toggleMode: false,
        });
        this._directory = directory;
        this.menu.setHeader('view-refresh-symbolic', 'DriveSync', 'Synchronization status');

        this._stateItem = new PopupMenu.PopupMenuItem('Loading…', {reactive: false});
        this.menu.addMenuItem(this._stateItem);
        this._accountItem = new PopupMenu.PopupMenuItem('', {reactive: false});
        this.menu.addMenuItem(this._accountItem);
        this._fileItem = new PopupMenu.PopupMenuItem('', {reactive: false});
        this.menu.addMenuItem(this._fileItem);
        this._progressItem = new PopupMenu.PopupMenuItem('', {reactive: false});
        this.menu.addMenuItem(this._progressItem);
        this._conflictsItem = new PopupMenu.PopupMenuItem('', {reactive: false});
        this.menu.addMenuItem(this._conflictsItem);
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        this.menu.addAction('Open DriveSync', openDriveSync);

    }

    render(snapshot) {
        this.gicon = stateIcon(this._directory, snapshot.state);
        this.subtitle = snapshot.message;
        this.menu.setHeader('view-refresh-symbolic', 'DriveSync', snapshot.message);
        this._stateItem.label.text = snapshot.activity ?? snapshot.message;
        this._accountItem.visible = snapshot.account !== null;
        this._accountItem.label.text = snapshot.account ?? '';
        this._fileItem.visible = Boolean(snapshot.file);
        this._fileItem.label.text = snapshot.file ? `File: ${snapshot.file}` : '';
        this._progressItem.visible = snapshot.quantity !== null;
        this._progressItem.label.text = snapshot.quantity ?? '';
        this._conflictsItem.visible = snapshot.conflicts > 0 || snapshot.attention > 0;
        this._conflictsItem.label.text = `Conflicts: ${snapshot.conflicts} · Attention: ${snapshot.attention}`;
    }
});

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
        this._tooltip.text = `${snapshot.message}${snapshot.file ? ` — ${snapshot.file}` : ''}${snapshot.progress !== null ? ` (${snapshot.progress}%)` : ''}`;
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