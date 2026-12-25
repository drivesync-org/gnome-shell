import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';
import {BarLevel} from 'resource:///org/gnome/shell/ui/barLevel.js';
import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

export const SLIDE_TIME = 300;
const PROGRESS_TIME = 200;

// Every action of the island, in the order in which a row shows them. They keep their
// place, so nothing moves under the pointer.
const BUTTONS = {
    open: {},
    keep: {icon_name: 'edit-undo-symbolic'},
    trash: {icon_name: 'user-trash-symbolic', style: 'drivesync-island-destructive'},
    cancel: {icon_name: 'media-playback-stop-symbolic'},
    expand: {icon_name: 'pan-down-symbolic'},
    hide: {icon_name: 'window-close-symbolic'},
};

const STATE_CLASSES = ['running', 'retrying', 'done', 'failed'];

export function setState(actor, state) {
    for (const key of STATE_CLASSES) {
        if (key === state)
            actor.add_style_pseudo_class(key);
        else
            actor.remove_style_pseudo_class(key);
    }
}

function textLabel(style) {
    const label = new St.Label({style_class: style, x_expand: true});
    label.clutter_text.line_wrap = true;
    label.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
    return label;
}

// One subject of the island: an icon, its name and the icons of what can be done about it.
// The name opens the basic information. host has:
//   caption(text): tells what the icon under the pointer does, or null for none.
//   resize(change): animates the island to its size after change().
//   openIcon and onOpen: the icon of DriveSync and what opens it.
export const Row = GObject.registerClass(
class DriveSyncIslandRow extends St.BoxLayout {
    _init(host, {leading = null} = {}) {
        super._init({
            style_class: 'drivesync-island-row',
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
        });
        this._host = host;
        const line = new St.BoxLayout({style_class: 'drivesync-island-line', x_expand: true});
        this._icon = leading ?? new St.Icon({
            style_class: 'drivesync-island-icon',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._title = new St.Label({x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        // Keeps the extension of long file names readable.
        this._title.clutter_text.ellipsize = Pango.EllipsizeMode.MIDDLE;
        this._titleButton = new St.Button({
            style_class: 'drivesync-island-title',
            child: this._title,
            can_focus: true,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._titleButton.connect('clicked', () => this._onTitle());
        this._status = new St.Label({
            style_class: 'drivesync-island-status',
            y_align: Clutter.ActorAlign.CENTER,
        });
        [this._icon, this._titleButton, this._status].forEach(child => line.add_child(child));

        this._actions = {};
        this._buttons = {};
        for (const [key, {icon_name: name, style = ''}] of Object.entries(BUTTONS)) {
            this._buttons[key] = this._button(
                name ? {icon_name: name} : {gicon: host.openIcon}, style, key);
            line.add_child(this._buttons[key]);
        }
        this._buttons.expand.child.set_pivot_point(0.5, 0.5);
        this.add_child(line);

        this._bar = new BarLevel({style_class: 'drivesync-island-bar', x_expand: true});
        this.add_child(this._bar);

        this._info = new St.BoxLayout({
            style_class: 'drivesync-island-info', x_expand: true, visible: false,
        });
        this._infoText = textLabel('');
        this._infoText.y_align = Clutter.ActorAlign.CENTER;
        this._info.add_child(this._infoText);
        this._actions.app = {label: _('Open DriveSync'), action: host.onOpen};
        this._appButton = this._button({gicon: host.openIcon}, '', 'app');
        this._appButton.accessible_name = this._actions.app.label;
        this._info.add_child(this._appButton);
        this.add_child(this._info);
    }

    _button(icon, style, key) {
        const button = new St.Button({
            style_class: `icon-button flat drivesync-island-button ${style}`,
            child: new St.Icon(icon),
            can_focus: true,
            track_hover: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        button.connect('clicked', () => this._actions[key]?.action());
        const caption = active => {
            // The text goes away with the button that it explains.
            if (active)
                this._explained = key;
            else if (this._explained !== key)
                return;
            else
                this._explained = null;
            this._host.caption(active ? this._actions[key]?.label ?? null : null);
        };
        button.connect('notify::hover', () => caption(button.hover));
        button.connect('key-focus-in', () => caption(true));
        button.connect('key-focus-out', () => caption(false));
        button.connect('notify::mapped', () => {
            if (!button.mapped)
                caption(false);
        });
        return button;
    }

    _onTitle() {
        if (this._actions.expand)
            this._actions.expand.action();
        else if (this._infoText.text !== '')
            this._host.resize(() => {
                this._info.visible = !this._info.visible;
            });
    }

    // Lets these buttons answer, or shows them without answering yet.
    setArmed(keys, armed) {
        for (const key of keys) {
            this._buttons[key].reactive = armed;
            this._buttons[key].can_focus = armed;
            this._buttons[key].opacity = armed ? 255 : 128;
        }
    }

    // buttons: {key of BUTTONS: {label, action}}. info: lines of text.
    // expanded: whether the list that the expand button controls is open.
    render({
        id = null, icon, state, title, status = '', value = null, info = [], buttons = {},
        expanded = false,
    }) {
        if (this._id !== id || buttons.expand)
            this._info.visible = false;
        this._id = id;
        if (icon)
            this._icon.icon_name = icon;
        setState(this, state);
        this._title.text = title;
        this._titleButton.accessible_name = [title, status, ...info].filter(Boolean).join('. ');
        this._status.text = status;
        this._status.visible = status !== '';
        this._infoText.text = info.filter(Boolean).join('\n');

        this._actions = {app: this._actions.app, ...buttons};
        for (const [key, button] of Object.entries(this._buttons)) {
            button.visible = key in buttons;
            button.accessible_name = buttons[key]?.label ?? '';
        }
        this._buttons.expand.child.ease({
            rotation_angle_z: expanded ? 180 : 0,
            duration: SLIDE_TIME,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });

        this._bar.visible = value !== null;
        if (value !== null) {
            // A reused row can start over; only forward motion is animated.
            if (value < this._bar.value)
                this._bar.value = value;
            else
                this._bar.ease_property('value', value, {
                    duration: PROGRESS_TIME,
                    mode: Clutter.AnimationMode.LINEAR,
                });
        }
    }
});
