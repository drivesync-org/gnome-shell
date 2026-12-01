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
        this._stateItem.label.add_style_class_name('drivesync-activity');
        this.menu.addMenuItem(this._stateItem);
        this._accountItem = new PopupMenu.PopupMenuItem('', {reactive: false});
        this.menu.addMenuItem(this._accountItem);
        this._fileItem = new PopupMenu.PopupMenuItem('', {reactive: false});
        this.menu.addMenuItem(this._fileItem);
        this._progressItem = new PopupMenu.PopupBaseMenuItem({reactive: false});
        const progressBox = new St.BoxLayout({x_expand: true, style_class: 'drivesync-progress-box'});
        // Newer Shell versions expose orientation instead of vertical.
        if ('orientation' in progressBox)
            progressBox.orientation = Clutter.Orientation.VERTICAL;
        else
            progressBox.vertical = true;
        this._progressLabel = new St.Label();
        this._track = new St.Widget({layout_manager: new Clutter.BinLayout(), style_class: 'drivesync-track', clip_to_allocation: true, x_expand: true});
        this._fill = new St.Widget({style_class: 'drivesync-fill', x_align: Clutter.ActorAlign.START, y_expand: true});
        this._track.add_child(this._fill);
        progressBox.add_child(this._progressLabel);
        progressBox.add_child(this._track);
        this._progressItem.add_child(progressBox);
        this.menu.addMenuItem(this._progressItem);
        this._track.connect('notify::width', () => this._updateBar());
        this.menu.connect('open-state-changed', () => this._updateBar());
        this._activeItem = new PopupMenu.PopupMenuItem('', {reactive: false});
        this.menu.addMenuItem(this._activeItem);
        this._attentionItem = new PopupMenu.PopupMenuItem('', {reactive: false});
        this.menu.addMenuItem(this._attentionItem);
        this._unavailableItem = new PopupMenu.PopupMenuItem('', {reactive: false});
        this.menu.addMenuItem(this._unavailableItem);
        this._conflictsItem = new PopupMenu.PopupMenuItem('', {reactive: false});
        this.menu.addMenuItem(this._conflictsItem);
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        this.menu.addAction('Open DriveSync', openDriveSync);

    }

    render(snapshot) {
        this.gicon = stateIcon(this._directory, snapshot.state);
        this.subtitle = snapshot.message;
        const headerIcons = {error: 'dialog-warning-symbolic', synced: 'emblem-ok-symbolic',
            disconnected: 'network-offline-symbolic', paused: 'media-playback-pause-symbolic',
            downloading: 'folder-download-symbolic', uploading: 'document-send-symbolic'};
        this.menu.setHeader(headerIcons[snapshot.state] ?? 'view-refresh-symbolic', 'DriveSync', snapshot.message);
        this._stateItem.visible = Boolean(snapshot.activity);
        this._stateItem.label.text = snapshot.activity ?? '';
        this._accountItem.visible = snapshot.account !== null;
        this._accountItem.label.text = snapshot.account ?? '';
        this._fileItem.visible = Boolean(snapshot.file);
        this._fileItem.label.text = snapshot.file ? `File: ${snapshot.file}` : '';
        this._progressItem.visible = snapshot.quantity !== null || snapshot.progressMode !== 'none';
        this._progressLabel.text = snapshot.quantity ?? 'Collecting information';
        this._progressLabel.visible = this._progressItem.visible;
        this._progressMode = snapshot.progressMode;
        this._percent = snapshot.progress;
        this._updateBar();
        this._activeItem.visible = snapshot.activeAccounts !== null;
        this._activeItem.label.text = `Active accounts: ${snapshot.activeAccounts ?? 0}`;
        this._attentionItem.visible = snapshot.attention > 0;
        this._attentionItem.label.text = `Accounts requiring attention: ${snapshot.attention}`;
        this._unavailableItem.visible = snapshot.unavailable > 0;
        this._unavailableItem.label.text = `Accounts with unavailable confirmation: ${snapshot.unavailable}`;
        this._conflictsItem.visible = snapshot.conflicts > 0;
        this._conflictsItem.label.text = `Conflicts: ${snapshot.conflicts}`;
    }

    _updateBar() {
        const mode = this._progressMode;
        const width = this._track.width;
        const visible = this.menu.isOpen && width > 0 && mode && mode !== 'none';
        this._track.visible = mode === 'determined' || mode === 'indeterminate';
        if (!visible) {
            this._fill.remove_all_transitions();
            this._fill.translation_x = 0;
            this._pulsing = false;
            return;
        }
        if (mode === 'determined') {
            this._fill.remove_all_transitions();
            this._pulsing = false;
            this._fill.translation_x = 0;
            this._fill.width = Math.round(width * this._percent / 100);
        } else if (!this._pulsing || this._pulseWidth !== width) {
            this._fill.remove_all_transitions();
            this._pulsing = true;
            this._pulseWidth = width;
            this._fill.width = Math.max(1, Math.round(width * 0.25));
            this._fill.translation_x = 0;
            this._fill.ease({translation_x: width - this._fill.width,
                duration: 900, mode: Clutter.AnimationMode.EASE_IN_OUT_SINE,
                repeatCount: -1, autoReverse: true});
        }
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
        this._tooltip.text = `${snapshot.message}${snapshot.file ? ` — ${snapshot.file}` : ''}${snapshot.progress !== null && snapshot.state !== STATES.SYNCED ? ` (${snapshot.progress}%)` : ''}`;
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