// Validates Indicator1 presentations. DriveSync owns every status text, translation,
// icon and precedence rule; this module only checks shapes and supplies the
// local fallbacks used when DriveSync is absent or incompatible.
export const AVAILABILITY = Object.freeze({
    AVAILABLE: 'available', UNAVAILABLE: 'unavailable', INCOMPATIBLE: 'incompatible',
});
const TONES = new Set(['neutral', 'success', 'warning']);
const ICON = /^[A-Za-z0-9_.-]+$/;
const identity = text => text;
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => typeof value === 'string' && value.trim() !== '' ? value : null;

function card(raw) {
    if (!isObject(raw))
        return null;
    const title = text(raw.title);
    const icon = typeof raw.icon === 'string' && ICON.test(raw.icon) ? raw.icon : null;
    if (!title || typeof raw.description !== 'string' || !icon)
        return null;
    // Unknown tones are a visual hint only, never a reason to reject the card.
    return {title, description: raw.description, icon,
        tone: TONES.has(raw.tone) ? raw.tone : 'neutral'};
}

function accountCard(raw) {
    const status = card(raw);
    const id = text(raw?.id);
    const name = text(raw?.name);
    if (!status || !id || !name)
        return null;
    return {id, name, provider: text(raw.provider_name), ...status};
}

// Returns null when the producer does not publish complete cards.
export function parse(raw) {
    if (!isObject(raw) || !Array.isArray(raw.account_cards))
        return null;
    const home = card(raw.home_card);
    const accounts = raw.account_cards.map(accountCard);
    const panelIcon = typeof raw.panel_icon === 'string' && ICON.test(raw.panel_icon) ? raw.panel_icon : null;
    if (!home || !panelIcon || accounts.includes(null))
        return null;
    return {availability: AVAILABILITY.AVAILABLE, home, accounts, panelIcon};
}

function fallback(availability, title, description, icon) {
    return {availability, home: {title, description, icon, tone: 'neutral'},
        panelIcon: 'drivesync-disconnected-symbolic', accounts: []};
}

export function unavailable(_ = identity) {
    return fallback(AVAILABILITY.UNAVAILABLE, _('DriveSync unavailable'),
        _('Open DriveSync to connect.'), 'network-offline-symbolic');
}

export function incompatible(_ = identity) {
    return fallback(AVAILABILITY.INCOMPATIBLE, _('Incompatible DriveSync version'),
        _('Update DriveSync and this extension to compatible versions.'),
        'dialog-question-symbolic');
}
