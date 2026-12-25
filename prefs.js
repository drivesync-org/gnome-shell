import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';
import {ExtensionPreferences, gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

// Adds one radio row per value of an enumerated setting.
function addChoices(group, window, settings, key, choices) {
    const checks = new Map();
    const rows = [];
    let first = null;
    for (const [value, title, subtitle] of choices) {
        const check = new Gtk.CheckButton({valign: Gtk.Align.CENTER, group: first});
        first ??= check;
        check.connect('toggled', () => {
            if (check.active && settings.get_string(key) !== value)
                settings.set_string(key, value);
        });
        const row = new Adw.ActionRow({title, subtitle, activatable_widget: check});
        row.add_prefix(check);
        group.add(row);
        rows.push(row);
        checks.set(value, check);
    }
    const sync = () => {
        checks.get(settings.get_string(key)).active = true;
    };
    sync();
    const changed = settings.connect(`changed::${key}`, sync);
    window.connect('close-request', () => {
        settings.disconnect(changed);
        return false;
    });
    return rows;
}

export default class DriveSyncPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const position = new Adw.PreferencesGroup({title: _('Icon Position')});
        addChoices(position, window, settings, 'icon-position', [
            ['system-indicators', _('With the System Icons'),
                _('Clicking opens Quick Settings, where DriveSync has its own tile')],
            ['panel-button', _('Separate in the Top Bar'),
                _('Clicking opens a menu with your accounts')],
        ]);

        const summaryGroup = new Adw.PreferencesGroup({title: _('Top Bar')});
        const summary = new Adw.SwitchRow({
            title: _('Show Accounts on Hover'),
            subtitle: _('Rest the pointer on the icon to see the status of your accounts. Available when the icon is with the system icons'),
        });
        settings.bind('hover-summary', summary, 'active', Gio.SettingsBindFlags.DEFAULT);
        summaryGroup.add(summary);
        const syncSummary = () => {
            summary.sensitive = settings.get_string('icon-position') === 'system-indicators';
        };
        syncSummary();
        const changed = settings.connect('changed::icon-position', syncSummary);
        window.connect('close-request', () => {
            settings.disconnect(changed);
            return false;
        });

        const downloads = new Adw.PreferencesGroup({
            title: _('Panel Below the Top Bar'),
            description: _('DriveSync does not send a notification for what appears here'),
        });
        const island = new Adw.SwitchRow({
            title: _('Download Progress'),
            subtitle: _('A small panel appears while a file is being downloaded'),
        });
        settings.bind('download-island', island, 'active', Gio.SettingsBindFlags.DEFAULT);
        downloads.add(island);
        const deletions = new Adw.SwitchRow({
            title: _('Deletions Waiting for You'),
            subtitle: _('Keep the files or move them to the trash without opening DriveSync. File names only appear while DriveSync shares synchronization details'),
        });
        settings.bind('deletion-prompts', deletions, 'active', Gio.SettingsBindFlags.DEFAULT);
        downloads.add(deletions);
        const styles = addChoices(downloads, window, settings, 'island-style', [
            ['minimal', _('Minimal'),
                _('Only the percentage; point at it to see the file and cancel')],
            ['compact', _('Compact'),
                _('Always shows the file and its progress; point at it to cancel')],
            ['icon', _('Next to the Icon'),
                _('The same as Compact, below the DriveSync icon')],
        ]);
        const automatic = new Adw.SwitchRow({
            title: _('Include Automatic Synchronization'),
            subtitle: _('Also shows files that DriveSync sends and receives by itself. When off, only files you open appear'),
        });
        settings.bind('island-automatic', automatic, 'active', Gio.SettingsBindFlags.DEFAULT);
        downloads.add(automatic);
        settings.bind('download-island', automatic, 'sensitive', Gio.SettingsBindFlags.GET);
        // Both use the same panel.
        const syncStyles = () => {
            const shown = island.active || deletions.active;
            styles.forEach(row => (row.sensitive = shown));
        };
        syncStyles();
        island.connect('notify::active', syncStyles);
        deletions.connect('notify::active', syncStyles);

        const page = new Adw.PreferencesPage();
        page.add(position);
        page.add(summaryGroup);
        page.add(downloads);
        window.add(page);
    }
}
