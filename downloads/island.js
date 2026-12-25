import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {gettext as _, ngettext} from 'resource:///org/gnome/shell/extensions/extension.js';
import {DownloadBatch, STATE, fraction} from './batch.js';
import {ReviewCard} from './reviewCard.js';
import {ReviewQueue} from './reviewQueue.js';
import {Row, SLIDE_TIME, setState} from './row.js';

const EAR_SIZE = 14;
// How far the island goes under the top bar. With fractional scaling the edge of the bar
// can end inside a pixel, and touching edges would let the desktop show between them.
const OVERLAP = 1;
const MAX_ROWS = 5;
// The caption stays while the pointer goes from one icon to the next.
const CAPTION_LINGER = 150;
// The least opacity, of 255, that keeps the text readable over any window.
const READABLE_ALPHA = 128;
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

// A panel that slides out from below the top bar while downloads are running or
// deletions wait for an answer.
// The source owns both: it calls setDownloads() and setReviews() with the current lists,
// receives cancellation requests through onCancel(transfer) and answers through
// onAnswer(id, trash, onDone), and opens DriveSync for onOpen(). getIcon() returns the panel
// icon that STYLE.ICON places the island under. appIcon represents DriveSync, and
// iconDirectory has the artwork of the providers.
export class DownloadIsland {
    constructor({
        style, getIcon, appIcon, iconDirectory, onCancel, onAnswer, onOpen, onResize,
    }) {
        this._style = style;
        this._getIcon = getIcon;
        this._onCancel = onCancel;
        this._onAnswer = onAnswer;
        this._batch = new DownloadBatch();
        this._queue = new ReviewQueue();
        this._rows = new Map();
        this._expanded = false;
        this._timer = 0;
        this._captionTimer = 0;
        this._open = false;
        this._host = {
            openIcon: appIcon,
            iconDirectory,
            onOpen,
            caption: text => this._explain(text),
            resize: change => this._resize(change),
        };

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

        this._header = new Row(this._host);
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
        this._details.add_child(this._header);
        this._details.add_child(this._list);
        this._body.add_child(this._pill);
        this._body.add_child(this._details);
        this._card = new ReviewCard(this._host, {
            onAnswer: (id, trash) => this._answer(id, trash),
            onLater: id => this._settle(id),
            onOpen: id => {
                this._settle(id);
                onOpen();
            },
        });
        this._body.add_child(this._card);
        // At the end, so that nothing moves under the pointer when it appears.
        this._caption = new St.Label({
            style_class: 'drivesync-island-caption',
            x_align: Clutter.ActorAlign.CENTER,
            visible: false,
        });
        this._body.add_child(this._caption);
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
        St.ThemeContext.get_for_stage(global.stage)
            .connectObject('changed', () => this._matchPanel(), this);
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

    // The island continues the top bar with its color and transparency. A bar that is too
    // transparent to read on, as with blur extensions, gives way to the menus of the theme.
    _matchPanel() {
        const {dateMenu} = Main.panel.statusArea;
        const panel = Main.panel.get_theme_node();
        const menu = dateMenu?.menu.box.get_theme_node();
        const own = !menu || panel.get_background_color().alpha >= READABLE_ALPHA;
        const background = (own ? panel : menu).get_background_color();
        const foreground = (own ? dateMenu?.get_theme_node() ?? panel : menu).get_foreground_color();
        background.alpha = Math.max(background.alpha, READABLE_ALPHA);
        const color = css(background);
        this._body.style = `background-color: ${color}; color: ${css(foreground)};`;
        this._ears.forEach(ear => ear.setColor(background));
        this._card.setBackground(color);
        const {red, green, blue} = background;
        if (0.299 * red + 0.587 * green + 0.114 * blue > 128)
            this._body.add_style_class_name('drivesync-island-light');
        else
            this._body.remove_style_class_name('drivesync-island-light');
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
        // A question and the file of a failure are never reduced to the pill, and the end of
        // everything is only a sign.
        const small = review === null && (header.state === STATE.DONE ||
            this._style === STYLE.MINIMAL && !this._body.hover && header.state !== STATE.FAILED);
        const details = header !== null && !small;
        const asked = review === null || this._card.asks(review);
        if (this._pill.visible === small && this._details.visible === details &&
            this._card.visible === (review !== null) && asked)
            return;
        this._resize(() => {
            this._pill.visible = small;
            this._details.visible = details;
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
        this._header.render(header);
        this._pillIcon.icon_name = header.icon;
        this._pillStatus.text = header.status ?? '';
        this._pillStatus.visible = this._pillStatus.text !== '';
        setState(this._pill, header.state);
        this._pill.accessible_name = header.title;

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
                row = new Row(this._host);
                this._rows.set(entry.id, row);
                this._list.insert_child_below(row, this._more);
            }
            const {hide, ...buttons} = this._describe(entry).buttons;
            row.render({...this._describe(entry), buttons});
        }
        const hidden = several ? rows.length - listed.length : 0;
        this._more.visible = hidden > 0;
        this._more.text = ngettext('%d more file', '%d more files', hidden).format(hidden);
        return header;
    }

    _describe(entry) {
        const {id, transfer, name, message, upload, cancellable, state, retrying, received, total} = entry;
        const title = name ?? _('File');
        const hide = this._hideAction();
        if (state === STATE.FAILED) {
            return {
                id, icon: ICONS[state], state, title,
                info: [message ?? _('Could not download')], buttons: {hide},
            };
        }
        if (state === STATE.DONE)
            return {id, icon: ICONS[state], state, title, value: 1, info: [], buttons: {}};
        const value = fraction([entry]);
        return {
            id, title, value,
            icon: retrying ? 'view-refresh-symbolic' : upload ? UPLOAD_ICON : ICONS[state],
            state: retrying ? 'retrying' : state,
            status: percent(value),
            info: [
                retrying ? _('Trying again shortly…') : upload ? _('Uploading…') : _('Downloading…'),
                total ? _('%s of %s').format(GLib.format_size(received), GLib.format_size(total)) : '',
            ],
            buttons: {
                ...cancellable ? {
                    cancel: {
                        label: _('Cancel Download'),
                        action: () => {
                            this._batch.giveUp(id);
                            this._onCancel(transfer);
                        },
                    },
                } : {},
                hide,
            },
        };
    }

    // Several files: how many, and the list on demand.
    _summary(rows) {
        const listed = state => rows.filter(row => row.state === state);
        const files = count => ngettext('%d file', '%d files', count).format(count);
        const expanded = this._expanded;
        const buttons = {
            expand: {
                label: expanded ? _('Hide Files') : _('Show Files'),
                action: () => this._setExpanded(!this._expanded),
            },
            hide: this._hideAction(),
        };
        const running = listed(STATE.RUNNING);
        if (running.length > 0) {
            const value = fraction(rows);
            const uploads = rows.some(({upload}) => upload);
            const retrying = running.every(row => row.retrying);
            return {
                icon: retrying || uploads ? 'view-refresh-symbolic' : ICONS[STATE.RUNNING],
                state: retrying ? 'retrying' : STATE.RUNNING,
                title: files(running.length), value, status: percent(value), expanded, buttons,
            };
        }
        const failed = listed(STATE.FAILED).length;
        const state = failed > 0 ? STATE.FAILED : STATE.DONE;
        return {
            icon: ICONS[state], state, title: files(failed || rows.length), expanded, buttons,
        };
    }

    _hideAction() {
        return {
            label: _('Hide'),
            action: () => {
                this._batch.hide();
                this._refresh();
            },
        };
    }

    // Tells what the icon under the pointer does.
    _explain(text) {
        if (this._captionTimer)
            GLib.source_remove(this._captionTimer);
        this._captionTimer = 0;
        if (text !== null) {
            this._resize(() => {
                this._caption.text = text;
                this._caption.visible = true;
            });
            return;
        }
        this._captionTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, CAPTION_LINGER, () => {
            this._captionTimer = 0;
            this._resize(() => {
                this._caption.visible = false;
            });
            return GLib.SOURCE_REMOVE;
        });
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
        St.ThemeContext.get_for_stage(global.stage).disconnectObject(this);
        Main.messageTray.disconnectObject(this);
        this._menu?.disconnectObject(this);
        Main.overview.disconnectObject(this);
        global.display.disconnectObject(this);
        this._clip.destroy();
        this._clip = null;
        // Destroying a button under the pointer asks to remove its caption.
        if (this._captionTimer)
            GLib.source_remove(this._captionTimer);
        this._captionTimer = 0;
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
