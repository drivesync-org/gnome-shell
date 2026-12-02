// Functional health and effective activity are independent presentation dimensions.
export const STATES = Object.freeze({
    SYNCED: 'synced', SYNCING: 'syncing', PENDING: 'pending',
    ERROR: 'error', DISCONNECTED: 'disconnected', UNKNOWN: 'unknown',
});
const mutations = new Set(['sync.download', 'sync.upload', 'sync.create-folder',
    'sync.move', 'sync.rename', 'sync.trash', 'sync.project-shortcut']);
const effective = a => mutations.has(a?.kind) && a.state === 'running';
const labels = {
    synced: ['Everything is in order', 'Synchronization is working normally.'],
    pending: ['Intervention required', 'There are issues that need to be resolved.'],
    error: ['Attention required', 'Synchronization could not be confirmed.'],
    disconnected: ['DriveSync unavailable', 'Open DriveSync to connect.'],
    unknown: ['Health unavailable', 'DriveSync does not provide synchronization health.'],
};
// The producer owns health classification. Missing or unknown values are not failures.
function health(value) {
    switch (value) {
    case 'healthy': return STATES.SYNCED;
    case 'pending': return STATES.PENDING;
    case 'needs-attention': return STATES.ERROR;
    default: return STATES.UNKNOWN;
    }
}
export function disconnected() {
    return {state: STATES.DISCONNECTED, health: STATES.DISCONNECTED,
        message: labels.disconnected[0], description: labels.disconnected[1],
        syncing: false, accounts: []};
}
export function present(raw) {
    const source = Array.isArray(raw.accounts) ? raw.accounts : [];
    const accounts = source.map((a, i) => ({
        id: a.id,
        label: raw.details_shared === true && typeof a.label === 'string' && a.label.trim()
            ? a.label : `Account ${i + 1}`,
        health: health(a.health),
    }));
    const syncing = [raw.featured, ...source.flatMap(a =>
        [a.featured, ...(Array.isArray(a.actions) ? a.actions : [])])].some(effective);
    const status = health(raw.health);
    const [message, description] = labels[status];
    // Unconfirmed health stays visible even while effective operations run.
    return {health: status, state: status === STATES.SYNCED && syncing ? STATES.SYNCING : status,
        message, description, syncing, accounts};
}
