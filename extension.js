import GObject from 'gi://GObject';
import St from 'gi://St';
import Gio from 'gi://Gio';
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as QuickSettings from 'resource:///org/gnome/shell/ui/quickSettings.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Extension, gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import {DbusProvider} from './provider/dbusProvider.js';
import {STATES, disconnected, stateLabel} from './provider/presentation.js';

const APP_ID = 'com.rtosta.DriveSync.desktop';
const ICONS = {
    [STATES.SYNCED]: 'drivesync-synced-symbolic',
    [STATES.SYNCING]: 'drivesync-syncing-symbolic',
    [STATES.CHECKING]: 'drivesync-syncing-symbolic',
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
    Main.notify('DriveSync', _('Application not found: %s').format(APP_ID));
}

// Keep the menu and hover popup on the same presentation path.
function verticalBox(properties = {}) {
    const box = new St.BoxLayout(properties);
    if ('orientation' in box)
        box.orientation = Clutter.Orientation.VERTICAL;
    else
        box.vertical = true;
    return box;
}

function createHealthCard() {
    const box = verticalBox({x_expand: true, style_class: 'drivesync-health-card'});
    const icon = new St.Icon({icon_size: 32, x_align: Clutter.ActorAlign.CENTER});
    const title = new St.Label({style_class: 'drivesync-health-title', x_align: Clutter.ActorAlign.CENTER});
    const description = new St.Label({x_align: Clutter.ActorAlign.CENTER});
    description.clutter_text.line_wrap = true;
    box.add_child(icon);
    box.add_child(title);
    box.add_child(description);
    return {box, icon, title, description};
}

function renderHealthCard(card, snapshot) {
    card.icon.icon_name = healthIcon(snapshot.state);
    card.title.text = snapshot.message;
    card.description.text = snapshot.description;
}

const DriveSyncMenu = GObject.registerClass(
class DriveSyncMenu extends QuickSettings.QuickMenuToggle {
    _init(directory) {
        super._init({
            title: 'DriveSync', subtitle: _('Loading status…'),
            gicon: stateIcon(directory, STATES.DISCONNECTED), toggleMode: false,
        });
        this._directory = directory;
        this.menu.setHeader('view-refresh-symbolic', 'DriveSync', _('Synchronization status'));
        const card = new PopupMenu.PopupBaseMenuItem({reactive: false});
        this._healthCard = createHealthCard();
        card.add_child(this._healthCard.box);
        this.menu.addMenuItem(card);
        this._activity = new PopupMenu.PopupMenuItem(_('Synchronizing changes…'), {reactive: false});
        this.menu.addMenuItem(this._activity);
        this._accounts = new PopupMenu.PopupMenuSection();
        this.menu.addMenuItem(this._accounts);
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        this.menu.addAction(_('Open DriveSync'), openDriveSync);
    }

    render(snapshot) {
        this.gicon = stateIcon(this._directory, snapshot.state);
        this.subtitle = snapshot.state === STATES.SYNCING ? _('Synchronizing') : snapshot.message;
        renderHealthCard(this._healthCard, snapshot);
        this._activity.visible = snapshot.syncing;
        const key = JSON.stringify(snapshot.accounts);
        if (key !== this._accountKey) {
            this._accountKey = key;
            this._accounts.removeAll();
            for (const account of snapshot.accounts) {
                const row = new PopupMenu.PopupMenuItem(account.label, {reactive: false});
                row.add_child(new St.Icon({icon_name: healthIcon(account.health),
                    style_class: 'popup-menu-icon', accessible_name: stateLabel(account.health, _)}));
                this._accounts.addMenuItem(row);
            }
        }
    }
});

function healthIcon(health) {
    if (health === STATES.SYNCED)
        return 'object-select-symbolic';
    if (health === STATES.CHECKING || health === STATES.SYNCING)
        return 'view-refresh-symbolic';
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

        // The hover popup is presentation only and never intercepts pointer events.
        this._tooltip = verticalBox({
            style_class: 'dash-label drivesync-hover-popup',
            visible: false, reactive: false,
        });
        const heading = new St.BoxLayout({style_class: 'drivesync-hover-heading'});
        heading.add_child(new St.Icon({icon_name: 'view-refresh-symbolic', icon_size: 32,
            y_align: Clutter.ActorAlign.CENTER}));
        const headings = verticalBox({x_expand: true});
        headings.add_child(new St.Label({text: 'DriveSync', style_class: 'drivesync-health-title'}));
        headings.add_child(new St.Label({text: _('Synchronization status')}));
        heading.add_child(headings);
        this._tooltip.add_child(heading);
        this._hoverHealthCard = createHealthCard();
        this._tooltip.add_child(this._hoverHealthCard.box);
        this._hoverActivity = new St.Label({text: _('Synchronizing changes…'),
            x_align: Clutter.ActorAlign.CENTER, visible: false});
        this._tooltip.add_child(this._hoverActivity);
        renderHealthCard(this._hoverHealthCard, disconnected(_));
        Main.uiGroup.add_child(this._tooltip);
        this._enterId = this._statusIcon.connect('enter-event', () => this._showTooltip());
        this._leaveId = this._statusIcon.connect('leave-event', () => this._tooltip.hide());
        this._unsubscribe = provider.subscribe(snapshot => this._render(snapshot));
    }

    _showTooltip() {
        const [x, y] = this._statusIcon.get_transformed_position();
        const [width, height] = this._statusIcon.get_transformed_size();
        const monitor = Main.layoutManager.findMonitorForActor(this._statusIcon);
        const [, popupWidth] = this._tooltip.get_preferred_width(-1);
        const [, popupHeight] = this._tooltip.get_preferred_height(popupWidth);
        const left = monitor?.x ?? 0;
        const top = monitor?.y ?? 0;
        const right = monitor ? monitor.x + monitor.width : global.stage.width;
        const bottom = monitor ? monitor.y + monitor.height : global.stage.height;
        const popupX = Math.max(left, Math.min(right - popupWidth, x + (width - popupWidth) / 2));
        const popupY = Math.max(top, Math.min(bottom - popupHeight, y + height + 8));
        this._tooltip.set_position(Math.round(popupX), Math.round(popupY));
        this._tooltip.show();
    }

    _render(snapshot) {
        this._statusIcon.gicon = stateIcon(this._directory, snapshot.state);
        this._statusIcon.accessible_name = `DriveSync: ${snapshot.message}`;
        renderHealthCard(this._hoverHealthCard, snapshot);
        this._hoverActivity.visible = snapshot.syncing;
        if (this._tooltip.visible)
            this._showTooltip();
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