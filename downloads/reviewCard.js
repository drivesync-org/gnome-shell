import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';
import {gettext as _, ngettext} from 'resource:///org/gnome/shell/extensions/extension.js';
import {providerIcon} from '../provider/icons.js';
import {isAnswerable} from './reviewQueue.js';
import {Row} from './row.js';

// A click meant for whatever was in this place must not answer a question that has
// just appeared.
const ANSWER_AFTER = 1000;
const ANSWERS = ['keep', 'trash'];

// Where the items would go: the provider or this computer, with a small trash can.
const TrashPlace = GObject.registerClass(
class DriveSyncTrashPlace extends St.Widget {
    _init() {
        super._init({
            style_class: 'drivesync-island-place',
            layout_manager: new Clutter.BinLayout(),
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._place = new St.Icon({
            style_class: 'drivesync-island-place-icon',
            x_align: Clutter.ActorAlign.START,
            y_align: Clutter.ActorAlign.START,
            x_expand: true,
            y_expand: true,
        });
        this._badge = new St.Icon({
            style_class: 'drivesync-island-place-trash',
            icon_name: 'user-trash-symbolic',
            x_align: Clutter.ActorAlign.END,
            y_align: Clutter.ActorAlign.END,
            x_expand: true,
            y_expand: true,
        });
        this.add_child(this._place);
        this.add_child(this._badge);
    }

    // The badge covers part of the place, with the color of the island.
    setBackground(color) {
        this._badge.style = `background-color: ${color};`;
    }

    render(directory, remote, provider) {
        if (remote)
            this._place.gicon = providerIcon(directory, provider);
        else
            this._place.icon_name = 'computer-symbolic';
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

// Asks about one set of deletions. Nothing is answered by closing it or by waiting.
// host is the one of its Row, with iconDirectory for the provider artwork.
export const ReviewCard = GObject.registerClass(
class DriveSyncIslandReview extends St.BoxLayout {
    _init(host, {onAnswer, onLater, onOpen}) {
        super._init({
            style_class: 'drivesync-island-details drivesync-island-review',
            orientation: Clutter.Orientation.VERTICAL,
        });
        this._directory = host.iconDirectory;
        this._onAnswer = onAnswer;
        this._onLater = onLater;
        this._onOpen = onOpen;
        this._timer = 0;
        this.review = null;
        this._place = new TrashPlace();
        this._row = new Row(host, {leading: this._place});
        this._items = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL});
        this.add_child(this._row);
        this.add_child(this._items);
        this.connect('destroy', () => this._stopTimer());
    }

    setBackground(color) {
        this._place.setBackground(color);
    }

    // The same question can gain or lose its names while it is on screen.
    asks(review) {
        return JSON.stringify(this.review) === JSON.stringify(review);
    }

    render(review) {
        this.review = review;
        const {id, count, items, remote, provider, account} = review;
        const answerable = isAnswerable(review);
        // A folder takes its content along, so it is never shown as just a name.
        const single = answerable && count === 1 && !items[0].folder;
        this._place.render(this._directory, remote, provider);
        this._row.render({
            id,
            title: single ? items[0].name : ngettext('%d item', '%d items', count).format(count),
            info: [
                remote ? _('Deleted on this computer') : _('Deleted in %s').format(provider),
                account,
            ],
            buttons: {
                ...answerable ? {
                    keep: {
                        label: ngettext('Keep', 'Keep All', count),
                        action: () => this._onAnswer(id, false),
                    },
                    trash: {
                        label: remote
                            ? _('Move to the %s trash').format(provider)
                            : _('Move to the trash of this computer'),
                        action: () => this._onAnswer(id, true),
                    },
                } : {
                    open: {label: _('Review in DriveSync'), action: () => this._onOpen(id)},
                },
                hide: {label: _('Decide later'), action: () => this._onLater(id)},
            },
        });
        this._items.destroy_all_children();
        if (answerable && !single)
            items.forEach(({name, folder}) => this._items.add_child(itemLine(name, folder)));
        this._items.visible = answerable && !single;
        this.arm();
    }

    // Accepts answers only after the question was on screen for a moment.
    arm() {
        this.disarm();
        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ANSWER_AFTER, () => {
            this._timer = 0;
            this._row.setArmed(ANSWERS, true);
            return GLib.SOURCE_REMOVE;
        });
    }

    disarm() {
        this._stopTimer();
        this._row.setArmed(ANSWERS, false);
    }

    _stopTimer() {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
    }
});
