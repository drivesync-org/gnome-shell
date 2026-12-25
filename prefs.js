import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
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

        const summaryGroup = new Adw.PreferencesGroup({title: _('Top Bar')});
        const summary = new Adw.SwitchRow({
            title: _('Show Summary on Hover'),
            subtitle: _('Rest the pointer on the icon to see the status of your accounts. Available when the icon is with the system icons'),
        });
        settings.bind('hover-summary', summary, 'active', Gio.SettingsBindFlags.DEFAULT);
        summaryGroup.add(summary);

        const sync = () => {
            const position = settings.get_string('icon-position');
            checks.get(position).active = true;
            summary.sensitive = position === 'system-indicators';
        };
        sync();
        const changed = settings.connect('changed::icon-position', sync);
        window.connect('close-request', () => {
            settings.disconnect(changed);
            return false;
        });

        const page = new Adw.PreferencesPage();
        page.add(group);
        page.add(summaryGroup);
        window.add(page);
    }
}
