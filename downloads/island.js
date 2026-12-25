import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {BarLevel} from 'resource:///org/gnome/shell/ui/barLevel.js';
import {gettext as _, ngettext} from 'resource:///org/gnome/shell/extensions/extension.js';
import {DownloadBatch, STATE, fraction} from './batch.js';

const SLIDE_TIME = 300;
const PROGRESS_TIME = 200;
const EAR_SIZE = 14;
// How far the island goes under the top bar. With fractional scaling the edge of the bar
// can end inside a pixel, and touching edges would let the desktop show between them.
const OVERLAP = 1;
const MAX_ROWS = 5;

const UPLOAD_ICON = 'send-to-symbolic';
const ICONS = {
    [STATE.RUNNING]: 'folder-download-symbolic',
    [STATE.DONE]: 'object-select-symbolic',
    [STATE.FAILED]: 'dialog-warning-symbolic',
};

// Values of the island-style setting.
export const STYLE = Object.freeze({
    MINIMAL: 'minimal', // icon and percentage, with the details under the pointer
    COMPACT: 'compact', // always shows the details
    ICON: 'icon', // the details, below the DriveSync icon instead of the center
});

function setState(actor, state) {
    for (const key of Object.values(STATE)) {
        if (key === state)
            actor.add_style_pseudo_class(key);
        else
            actor.remove_style_pseudo_class(key);
    }
}

const now = () => GLib.get_monotonic_time() / 1000;

// The concave corner that makes the island look like part of the top bar.
const Ear = GObject.registerClass(
class DriveSyncIslandEar extends St.DrawingArea {
    _init(left) {
        const {scaleFactor} = St.ThemeContext.get_for_stage(global.stage);
        super._init({
            width: EAR_SIZE * scaleFactor,
            height: EAR_SIZE * scaleFactor + OVERLAP,
            y_align: Clutter.ActorAlign.START,
        });
        this._left = left;
        this._color = null;
    }

    setColor(color) {
        this._color = color;
        this.queue_repaint();
    }

    vfunc_repaint() {
        const cr = this.get_context();
        const [width, height] = this.get_surface_size();
        if (this._color) {
            if (!this._left) {
                cr.translate(width, 0);
                cr.scale(-1, 1);
            }
            cr.moveTo(0, 0);
            cr.lineTo(width, 0);
            cr.lineTo(width, height);
            cr.arcNegative(0, height, width, 0, -Math.PI / 2);
            cr.closePath();
            cr.setSourceColor(this._color);
            cr.fill();
        }
        cr.$dispose();
    }
});

// One line of the island: icon, name, percentage, an optional button and a bar.
const Row = GObject.registerClass(
class DriveSyncIslandRow extends St.BoxLayout {
    _init() {
        super._init({
            style_class: 'drivesync-island-row',
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
        });
        const line = new St.BoxLayout({style_class: 'drivesync-island-line', x_expand: true});
        this._icon = new St.Icon({
            style_class: 'drivesync-island-icon',
            y_align: Clutter.ActorAlign.CENTER,
        });
        const labels = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._title = new St.Label({style_class: 'drivesync-island-title'});
        // Keeps the extension of long file names readable.
        this._title.clutter_text.ellipsize = Pango.EllipsizeMode.MIDDLE;
        this._subtitle = new St.Label({style_class: 'drivesync-island-subtitle'});
        labels.add_child(this._title);
        labels.add_child(this._subtitle);
        this._status = new St.Label({
            style_class: 'drivesync-island-status',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._button = new St.Button({
            style_class: 'icon-button flat drivesync-island-button',
            can_focus: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._button.connect('clicked', () => this._action?.());
        this._arrow = new St.Icon({
            style_class: 'drivesync-island-icon',
            icon_name: 'pan-down-symbolic',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._arrow.set_pivot_point(0.5, 0.5);
        this._bar = new BarLevel({style_class: 'drivesync-island-bar', x_expand: true});
        [this._icon, labels, this._status, this._button, this._arrow]
            .forEach(child => line.add_child(child));
        this.add_child(line);
        this.add_child(this._bar);
    }

    // button: {icon, label, action} or null. expanded: null when there is no list.
    render({icon, state, title, subtitle = '', status = '', value = null, button = null, expanded = null}) {
        this._icon.icon_name = icon;
        setState(this, state);
        this._title.text = title;
        this._subtitle.text = subtitle;
        this._subtitle.visible = subtitle !== '';
        this._status.text = status;
        this._status.visible = status !== '';

        this._action = button?.action ?? null;
        this._button.visible = button !== null;
        if (button) {
            this._button.icon_name = button.icon;
            this._button.accessible_name = button.label;
        }

        this._arrow.visible = expanded !== null;
        this._arrow.ease({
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

// A panel that slides out from below the top bar while downloads are running.
// The source owns the downloads: it calls setDownloads() with the current list and
// receives cancellation requests through onCancel(transfer). getIcon() returns the panel
// icon that STYLE.ICON places the island under.
export class DownloadIsland {
    constructor({style, getIcon, onCancel, onResize}) {
        this._style = style;
        this._getIcon = getIcon;
        this._onCancel = onCancel;
        this._batch = new DownloadBatch();
        this._rows = new Map();
        this._expanded = false;
        this._timer = 0;
        this._open = false;

        // The Shell controls the visibility of this actor in full screen, so the
        // island hides and shows its child instead.
        this._clip = new St.Widget({
            layout_manager: new Clutter.BinLayout(),
            clip_to_allocation: true,
        });
        // The corners are drawn for fixed sides; only the content follows the language.
        this._slider = new St.BoxLayout({
            visible: false,
            text_direction: Clutter.TextDirection.LTR,
        });
        this._ears = [new Ear(true), new Ear(false)];
        this._body = new St.BoxLayout({
            style_class: 'drivesync-island',
            orientation: Clutter.Orientation.VERTICAL,
            reactive: true,
            track_hover: true,
            clip_to_allocation: true,
            text_direction: Clutter.get_default_text_direction(),
            accessible_name: _('DriveSync downloads'),
        });
        this._slider.add_child(this._ears[0]);
        this._slider.add_child(this._body);
        this._slider.add_child(this._ears[1]);
        this._clip.add_child(this._slider);

        this._pill = new St.BoxLayout({style_class: 'drivesync-island-pill'});
        this._pillIcon = new St.Icon({
            style_class: 'drivesync-island-icon',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._pillStatus = new St.Label({
            style_class: 'drivesync-island-status',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._pill.add_child(this._pillIcon);
        this._pill.add_child(this._pillStatus);

        this._header = new Row();
        this._headerButton = new St.Button({
            style_class: 'drivesync-island-header',
            child: this._header,
            x_expand: true,
        });
        this._headerButton.connect('clicked', () => {
            this._setExpanded(!this._expanded);
        });
        this._list = new St.BoxLayout({
            style_class: 'drivesync-island-list',
            orientation: Clutter.Orientation.VERTICAL,
            visible: false,
        });
        this._more = new St.Label({style_class: 'drivesync-island-more'});
        this._list.add_child(this._more);
        this._details = new St.BoxLayout({
            style_class: 'drivesync-island-details',
            orientation: Clutter.Orientation.VERTICAL,
        });
        this._details.add_child(this._headerButton);
        this._details.add_child(this._list);
        this._body.add_child(this._pill);
        this._body.add_child(this._details);
        this._pill.visible = style === STYLE.MINIMAL;
        this._details.visible = !this._pill.visible;
        this._body.connect('notify::hover', () => this._refresh());

        Main.layoutManager.addTopChrome(this._clip, {trackFullscreen: true});
        Main.uiGroup.set_child_below_sibling(this._clip, Main.layoutManager.panelBox);

        this._clip.connect('notify::width', () => this._place());
        this._clip.connect('notify::height', () => onResize());
        Main.layoutManager.connectObject('monitors-changed', () => this._place(), this);
        Main.layoutManager.panelBox.connectObject('notify::allocation', () => this._place(), this);
        Main.panel.connectObject('style-changed', () => this._matchPanel(), this);
        // Whatever the Shell opens in the same place comes first.
        const {dateMenu, quickSettings} = Main.panel.statusArea;
        this._menu = (style === STYLE.ICON ? quickSettings : dateMenu)?.menu;
        this._menu?.connectObject('open-state-changed', () => this._sync(), this);
        if (style !== STYLE.ICON)
            Main.messageTray.connectObject('notify::visible', () => this._sync(), this);
        Main.overview.connectObject(
            'showing', () => this._sync(), 'hidden', () => this._sync(), this);
        this._matchPanel();
        this._place();
    }

    setDownloads(downloads) {
        this._batch.update(downloads, now());
        this._refresh();
    }

    // Space taken below the DriveSync icon, for whatever else opens there.
    get heightBelowIcon() {
        return this._style === STYLE.ICON ? this._clip.height : 0;
    }

    _place() {
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor)
            return;
        const {panelBox} = Main.layoutManager;
        const room = monitor.width - this._clip.width;
        let x = room / 2;
        const icon = this._style === STYLE.ICON ? this._getIcon() : null;
        if (icon) {
            const [left] = icon.get_transformed_position();
            const [width] = icon.get_transformed_size();
            x = Math.clamp(left + width / 2 - monitor.x - this._clip.width / 2, 0, room);
        }
        this._clip.set_position(
            monitor.x + Math.round(x), Math.floor(panelBox.y + panelBox.height) - OVERLAP);
    }

    _matchPanel() {
        const background = Main.panel.get_theme_node().get_background_color();
        // Text needs a solid background even when a theme makes the bar transparent.
        background.alpha = 255;
        const reference = Main.panel.statusArea.dateMenu ?? Main.panel;
        const foreground = reference.get_theme_node().get_foreground_color();
        this._body.style =
            `background-color: ${css(background)}; color: ${css(foreground)};`;
        this._ears.forEach(ear => ear.setColor(background));
    }

    _refresh() {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
        const {rows, next} = this._batch.view(now());
        if (next !== null) {
            this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT,
                Math.max(1, Math.ceil(next - now())), () => {
                    this._timer = 0;
                    this._refresh();
                    return GLib.SOURCE_REMOVE;
                });
        }
        this._wanted = rows.length > 0;
        // The last content stays in place while the island slides away.
        if (this._wanted)
            this._render(rows);
        this._sync();
    }

    _render(rows) {
        const several = rows.length > 1;
        if (!several)
            this._setExpanded(false);
        this._headerButton.reactive = several;
        const header = several ? this._summary(rows) : this._describe(rows[0]);
        this._header.render(header);
        this._pillIcon.icon_name = header.icon;
        this._pillStatus.text = header.status ?? '';
        this._pillStatus.visible = this._pillStatus.text !== '';
        setState(this._pill, header.state);

        const listed = several ? rows.slice(0, MAX_ROWS) : [];
        for (const [id, row] of this._rows) {
            if (!listed.some(entry => entry.id === id)) {
                row.destroy();
                this._rows.delete(id);
            }
        }
        for (const entry of listed) {
            let row = this._rows.get(entry.id);
            if (!row) {
                row = new Row();
                this._rows.set(entry.id, row);
                this._list.insert_child_below(row, this._more);
            }
            row.render(this._describe(entry, true));
        }
        const hidden = several ? rows.length - listed.length : 0;
        this._more.visible = hidden > 0;
        this._more.text = ngettext('%d more file', '%d more files', hidden).format(hidden);

        // A failure needs the name of the file, so it is never reduced to the pill.
        const small = this._style === STYLE.MINIMAL && !this._body.hover &&
            header.state !== STATE.FAILED;
        if (this._pill.visible !== small) {
            this._resize(() => {
                this._pill.visible = small;
                this._details.visible = !small;
            });
        }
    }

    // Failures in the list are dismissed together, through the header.
    _describe({transfer, name, upload, cancellable, state, received, total}, listed = false) {
        const icon = upload && state === STATE.RUNNING ? UPLOAD_ICON : ICONS[state];
        const title = name ?? _('File');
        if (state === STATE.FAILED) {
            return {
                icon, state, title, subtitle: _('Could not download'),
                button: listed ? null : this._closeButton(),
            };
        }
        if (state === STATE.DONE)
            return {icon, state, title, status: _('Done'), value: 1};
        const value = fraction([{state, received, total}]);
        return {
            icon, state, title, value,
            // Without a name or a percentage, tells what the row is about.
            subtitle: value === null || name === null
                ? upload ? _('Uploading…') : _('Downloading…')
                : '',
            status: percent(value),
            button: cancellable ? {
                icon: 'window-close-symbolic',
                label: _('Cancel download of %s').format(title),
                action: () => this._onCancel(transfer),
            } : null,
        };
    }

    _summary(rows) {
        const count = state => rows.filter(row => row.state === state).length;
        const uploads = rows.some(({upload}) => upload);
        const expanded = this._expanded;
        const running = count(STATE.RUNNING);
        if (running > 0) {
            const value = fraction(rows);
            return {
                icon: uploads ? 'view-refresh-symbolic' : ICONS[STATE.RUNNING],
                state: STATE.RUNNING, value, expanded, status: percent(value),
                title: (uploads
                    ? ngettext('Synchronizing %d file', 'Synchronizing %d files', running)
                    : ngettext('Downloading %d file', 'Downloading %d files', running))
                    .format(running),
            };
        }
        const failed = count(STATE.FAILED);
        if (failed > 0) {
            return {
                icon: ICONS[STATE.FAILED], state: STATE.FAILED, expanded, button: this._closeButton(),
                title: ngettext('Could not download %d file',
                    'Could not download %d files', failed).format(failed),
            };
        }
        return {
            icon: ICONS[STATE.DONE],
            state: STATE.DONE, value: 1, expanded, status: _('Done'),
            title: (uploads
                ? ngettext('%d file synchronized', '%d files synchronized', rows.length)
                : ngettext('%d file downloaded', '%d files downloaded', rows.length))
                .format(rows.length),
        };
    }

    _closeButton() {
        return {
            icon: 'window-close-symbolic',
            label: _('Close'),
            action: () => {
                this._batch.dismissFailures();
                this._refresh();
            },
        };
    }

    _setExpanded(expanded) {
        if (this._expanded === expanded)
            return;
        this._expanded = expanded;
        this._resize(() => {
            this._list.visible = expanded;
        });
        this._refresh();
    }

    // Animates the island from its current size to the one it has after change().
    _resize(change) {
        const body = this._body;
        const {width, height} = body;
        change();
        body.remove_all_transitions();
        body.set_size(-1, -1);
        if (!this._open)
            return;
        const [, naturalWidth] = body.get_preferred_width(-1);
        const [, naturalHeight] = body.get_preferred_height(naturalWidth);
        body.set_size(width, height);
        body.ease({
            width: naturalWidth,
            height: naturalHeight,
            duration: SLIDE_TIME,
            mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
            onComplete: () => body.set_size(-1, -1),
        });
    }

    // Slides the island in or out according to what else occupies its place.
    _sync() {
        const banner = this._style !== STYLE.ICON && Main.messageTray.visible;
        const open = this._wanted && !banner && !this._menu?.isOpen && !Main.overview.visible;
        if (this._open === open)
            return;
        this._open = open;
        const slider = this._slider;
        const [, height] = slider.get_preferred_height(-1);
        if (open && !slider.visible) {
            this._place();
            slider.translation_y = -height;
            slider.show();
        }
        slider.ease({
            translation_y: open ? 0 : -height,
            duration: SLIDE_TIME,
            mode: open
                ? Clutter.AnimationMode.EASE_OUT_CUBIC
                : Clutter.AnimationMode.EASE_IN_CUBIC,
            onComplete: () => {
                slider.visible = open;
            },
        });
    }

    destroy() {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
        Main.layoutManager.disconnectObject(this);
        Main.layoutManager.panelBox.disconnectObject(this);
        Main.panel.disconnectObject(this);
        Main.messageTray.disconnectObject(this);
        this._menu?.disconnectObject(this);
        Main.overview.disconnectObject(this);
        this._clip.destroy();
    }
}

function percent(value) {
    return value === null ? '' : `${Math.floor(value * 100)}%`;
}

function css({red, green, blue, alpha}) {
    return `rgba(${red}, ${green}, ${blue}, ${alpha / 255})`;
}
