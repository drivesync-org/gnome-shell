import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {BarLevel} from 'resource:///org/gnome/shell/ui/barLevel.js';
import {gettext as _, ngettext} from 'resource:///org/gnome/shell/extensions/extension.js';
import {DownloadBatch, STATE, fraction} from './batch.js';
import {ReviewQueue, isAnswerable} from './reviewQueue.js';

const SLIDE_TIME = 300;
const PROGRESS_TIME = 200;
const EAR_SIZE = 14;
// How far the island goes under the top bar. With fractional scaling the edge of the bar
// can end inside a pixel, and touching edges would let the desktop show between them.
const OVERLAP = 1;
const MAX_ROWS = 5;
// A click meant for whatever was in this place must not answer a question that has
// just appeared.
const ANSWER_AFTER = 1000;
const APP_ID = 'com.rtosta.DriveSync';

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

// One line of the island: icon, name, percentage, an optional button and a bar. What
// stops a download is always written: next to the name in a list, below the bar otherwise.
const Row = GObject.registerClass(
class DriveSyncIslandRow extends St.BoxLayout {
    _init({listed = false} = {}) {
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
        this._subtitle.clutter_text.line_wrap = true;
        this._subtitle.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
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
        this._cancel = new St.Button({
            style_class: 'button drivesync-island-cancel',
            label: listed ? _('Cancel') : _('Cancel Download'),
            can_focus: true,
            visible: false,
            x_expand: !listed,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._cancel.connect('clicked', () => this._onCancel?.());
        this._arrow = new St.Icon({
            style_class: 'drivesync-island-icon',
            icon_name: 'pan-down-symbolic',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._arrow.set_pivot_point(0.5, 0.5);
        this._bar = new BarLevel({style_class: 'drivesync-island-bar', x_expand: true});
        [this._icon, labels, this._status, this._arrow, this._button]
            .forEach(child => line.add_child(child));
        this.add_child(line);
        this.add_child(this._bar);
        (listed ? line : this).add_child(this._cancel);
    }

    get cancelVisible() {
        return this._cancel.visible;
    }

    set cancelVisible(visible) {
        this._cancel.visible = visible;
    }

    // For a title that is a sentence instead of the name of a file.
    wrapTitle() {
        this._title.clutter_text.line_wrap = true;
        this._title.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
    }

    // button: {icon, label, action} or null. cancel: {label, action} or null.
    // expanded: null when there is no list.
    render({
        icon, state, title, subtitle = '', status = '', value = null, button = null,
        cancel = null, expanded = null,
    }) {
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
        this._onCancel = cancel?.action ?? null;
        this._cancel.accessible_name = cancel?.label ?? '';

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

// Asks about one set of deletions. Nothing is answered by closing it or by waiting.
const ReviewCard = GObject.registerClass(
class DriveSyncIslandReview extends St.BoxLayout {
    _init({onAnswer, onLater, onOpen}) {
        super._init({
            style_class: 'drivesync-island-details drivesync-island-review',
            orientation: Clutter.Orientation.VERTICAL,
        });
        this._onAnswer = onAnswer;
        this._onLater = onLater;
        this._onOpen = onOpen;
        this._timer = 0;
        this._answers = [];
        this.review = null;
        this.connect('destroy', () => this._stopTimer());
    }

    // The same question can gain or lose its names while it is on screen.
    asks(review) {
        return JSON.stringify(this.review) === JSON.stringify(review);
    }

    render(review) {
        this.review = review;
        this._answers = [];
        this.destroy_all_children();
        const {id, count, items, remote, provider, account} = review;
        const header = new Row();
        header.render({
            icon: 'user-trash-symbolic',
            title: remote
                ? ngettext('Move %d item to the %s trash?', 'Move %d items to the %s trash?', count)
                    .format(count, provider)
                : ngettext('Move %d item to the trash of this computer?',
                    'Move %d items to the trash of this computer?', count).format(count),
            subtitle: [
                remote ? _('Deleted on this computer') : _('Deleted in %s').format(provider),
                account,
            ].filter(Boolean).join(' · '),
            button: {
                icon: 'window-close-symbolic',
                label: _('Decide later'),
                action: () => this._onLater(id),
            },
        });
        header.wrapTitle();
        this.add_child(header);

        const buttons = new St.BoxLayout({
            style_class: 'drivesync-island-buttons', x_expand: true,
        });
        if (isAnswerable(review)) {
            for (const {name, folder} of items)
                this.add_child(itemLine(name, folder));
            buttons.add_child(this._button(ngettext('Keep', 'Keep All', count),
                () => this._onAnswer(id, false)));
            buttons.add_child(this._button(_('Move to Trash'),
                () => this._onAnswer(id, true), 'drivesync-island-destructive'));
        } else {
            buttons.add_child(this._button(_('Review in DriveSync'), () => this._onOpen(id)));
        }
        this.add_child(buttons);
        this.arm();
    }

    _button(label, action, style = '') {
        const button = new St.Button({
            style_class: `button drivesync-island-answer ${style}`,
            label, can_focus: true, x_expand: true,
        });
        button.connect('clicked', action);
        this._answers.push(button);
        return button;
    }

    // Accepts answers only after the question was on screen for a moment.
    arm() {
        this.disarm();
        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ANSWER_AFTER, () => {
            this._timer = 0;
            this._setReactive(true);
            return GLib.SOURCE_REMOVE;
        });
    }

    disarm() {
        this._stopTimer();
        this._setReactive(false);
    }

    _setReactive(reactive) {
        for (const button of this._answers) {
            button.reactive = reactive;
            button.opacity = reactive ? 255 : 128;
        }
    }

    _stopTimer() {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
    }
});

function itemLine(name, folder) {
    const line = new St.BoxLayout({style_class: 'drivesync-island-item'});
    line.add_child(new St.Icon({
        style_class: 'drivesync-island-icon',
        icon_name: folder ? 'folder-symbolic' : 'text-x-generic-symbolic',
        y_align: Clutter.ActorAlign.CENTER,
    }));
    const label = new St.Label({
        text: name, x_expand: true, y_align: Clutter.ActorAlign.CENTER,
    });
    label.clutter_text.ellipsize = Pango.EllipsizeMode.MIDDLE;
    line.add_child(label);
    return line;
}

// A panel that slides out from below the top bar while downloads are running or
// deletions wait for an answer.
// The source owns both: it calls setDownloads() and setReviews() with the current lists,
// receives cancellation requests through onCancel(transfer) and answers through
// onAnswer(id, trash, onDone), and opens DriveSync for onOpen(). getIcon() returns the panel
// icon that STYLE.ICON places the island under.
export class DownloadIsland {
    constructor({style, getIcon, onCancel, onAnswer, onOpen, onResize}) {
        this._style = style;
        this._getIcon = getIcon;
        this._onCancel = onCancel;
        this._onAnswer = onAnswer;
        this._batch = new DownloadBatch();
        this._queue = new ReviewQueue();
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
            accessible_name: 'DriveSync',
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
        this._card = new ReviewCard({
            onAnswer: (id, trash) => this._answer(id, trash),
            onLater: id => this._settle(id),
            onOpen: id => {
                this._settle(id);
                onOpen();
            },
        });
        this._body.add_child(this._card);
        this._pill.visible = false;
        this._details.visible = false;
        this._card.visible = false;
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
        global.display.connectObject('notify::focus-window', () => this._refresh(), this);
        this._matchPanel();
        this._place();
    }

    setDownloads(downloads) {
        this._batch.update(downloads, now());
        this._refresh();
    }

    setReviews(reviews) {
        this._queue.update(reviews);
        this._refresh();
    }

    _answer(id, trash) {
        this._settle(id);
        this._onAnswer(id, trash, accepted => {
            if (accepted || !this._clip)
                return;
            this._queue.restore(id);
            this._refresh();
        });
    }

    _settle(id) {
        this._card.disarm();
        this._queue.settle(id);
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
        // The DriveSync window asks by itself about the same deletions.
        const review = isDriveSync(global.display.focus_window) ? null : this._queue.current;
        this._wanted = rows.length > 0 || review !== null;
        // The last content stays in place while the island slides away.
        if (this._wanted)
            this._render(rows, review);
        this._sync();
    }

    _render(rows, review) {
        const header = rows.length > 0 ? this._renderDownloads(rows) : null;
        // A question and the file of a failure are never reduced to the pill.
        const small = this._style === STYLE.MINIMAL && !this._body.hover &&
            review === null && header.state !== STATE.FAILED;
        const details = header !== null && !small;
        // Shown on demand, so that a click meant for hiding the island cannot reach it.
        const cancel = details && (header.cancel ?? null) !== null &&
            (this._body.hover || this._expanded);
        const asked = review === null || this._card.asks(review);
        if (this._pill.visible === small && this._details.visible === details &&
            this._header.cancelVisible === cancel &&
            this._card.visible === (review !== null) && asked)
            return;
        this._resize(() => {
            this._pill.visible = small;
            this._details.visible = details;
            this._header.cancelVisible = cancel;
            this._card.visible = review !== null;
            if (!asked)
                this._card.render(review);
            else if (review !== null)
                this._card.arm();
        });
    }

    // Returns what the first line shows.
    _renderDownloads(rows) {
        const several = rows.length > 1;
        if (this._several !== several) {
            this._several = several;
            this._setExpanded(false);
        }
        const header = several ? this._summary(rows) : this._describe(rows[0]);
        header.button ??= header.state === STATE.RUNNING ? this._hideButton(_('Hide')) : null;
        this._headerButton.reactive = several || (header.cancel ?? null) !== null;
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
                row = new Row({listed: true});
                this._rows.set(entry.id, row);
                this._list.insert_child_below(row, this._more);
            }
            const described = this._describe(entry);
            row.render({...described, button: null});
            row.cancelVisible = (described.cancel ?? null) !== null;
        }
        const hidden = several ? rows.length - listed.length : 0;
        this._more.visible = hidden > 0;
        this._more.text = ngettext('%d more file', '%d more files', hidden).format(hidden);
        return header;
    }

    _describe(entry) {
        const {id, transfer, name, message, upload, cancellable, state, retrying, received, total} = entry;
        const icon = retrying ? 'view-refresh-symbolic'
            : upload && state === STATE.RUNNING ? UPLOAD_ICON : ICONS[state];
        const title = name ?? _('File');
        if (state === STATE.FAILED) {
            return {
                icon, state, title, subtitle: message ?? _('Could not download'),
                button: this._hideButton(_('Close')),
            };
        }
        if (state === STATE.DONE)
            return {icon, state, title, status: _('Done'), value: 1};
        const value = fraction([{state, received, total}]);
        return {
            icon, state, title, value,
            // Without a name or a percentage, tells what the row is about.
            subtitle: retrying ? _('Trying again shortly…') : value === null || name === null
                ? upload ? _('Uploading…') : _('Downloading…')
                : '',
            status: percent(value),
            cancel: cancellable ? {
                label: _('Cancel download of %s').format(title),
                action: () => {
                    this._batch.giveUp(id);
                    this._onCancel(transfer);
                },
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
                icon: ICONS[STATE.FAILED], state: STATE.FAILED, expanded,
                button: this._hideButton(_('Close')),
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

    _hideButton(label) {
        return {
            icon: 'window-close-symbolic',
            label,
            action: () => {
                this._batch.hide();
                this._refresh();
            },
        };
    }

    _setExpanded(expanded) {
        if (this._expanded === expanded)
            return;
        this._expanded = expanded;
        this._resize(() => {
            this._list.visible = expanded && this._several;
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
        if (open && this._card.visible)
            this._card.arm();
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
        global.display.disconnectObject(this);
        this._clip.destroy();
        this._clip = null;
    }
}

function isDriveSync(window) {
    return window?.get_sandboxed_app_id() === APP_ID ||
        (window?.get_gtk_application_id()?.startsWith(APP_ID) ?? false);
}

function percent(value) {
    return value === null ? '' : `${Math.floor(value * 100)}%`;
}

function css({red, green, blue, alpha}) {
    return `rgba(${red}, ${green}, ${blue}, ${alpha / 255})`;
}
