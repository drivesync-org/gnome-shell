import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';
import {ExtensionPreferences, gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export default class DriveSyncPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const group = new Adw.PreferencesGroup({title: _('Icon Position')});
        const choices = [
            ['system-indicators', _('With the System Icons'),
                _('Clicking opens Quick Settings, where DriveSync has its own tile')],
            ['panel-button', _('Separate in the Top Bar'),
                _('Clicking opens a menu with your accounts')],
        ];
        const checks = new Map();
        let first = null;
        for (const [value, title, subtitle] of choices) {
            const check = new Gtk.CheckButton({valign: Gtk.Align.CENTER, group: first});
            first ??= check;
            check.connect('toggled', () => {
                if (check.active && settings.get_string('icon-position') !== value)
                    settings.set_string('icon-position', value);
            });
            const row = new Adw.ActionRow({title, subtitle, activatable_widget: check});
            row.add_prefix(check);
            group.add(row);
            checks.set(value, check);
        }
        const sync = () => {
            checks.get(settings.get_string('icon-position')).active = true;
        };
        sync();
        const changed = settings.connect('changed::icon-position', sync);
        window.connect('close-request', () => {
            settings.disconnect(changed);
            return false;
        });

        const page = new Adw.PreferencesPage();
        page.add(group);
        window.add(page);
    }
}
