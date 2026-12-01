// Pure presentation mapping. Never infer convergence or aggregate progress.
export const STATES = Object.freeze({
    SYNCED: 'synced', UPLOADING: 'uploading', DOWNLOADING: 'downloading',
    SYNCING: 'syncing', PAUSED: 'paused', ERROR: 'error',
    DISCONNECTED: 'disconnected',
});

const summaries = {
    unconfigured: ['paused', 'Not configured'],
    initializing: ['syncing', 'Initializing'],
    syncing: ['syncing', 'Synchronizing'],
    checking: ['syncing', 'Checking for changes'],
    waiting: ['paused', 'Waiting'],
    attention: ['error', 'Attention required'],
    synced: ['synced', 'Synchronized'],
    unverified: ['paused', 'Synchronization not confirmed'],
    stopped: ['paused', 'Stopped'],
    unavailable: ['error', 'Synchronization unavailable'],
};
const actions = {
    'sync.prepare': 'Preparing synchronization',
    'sync.check-local': 'Checking local files',
    'sync.check-remote': 'Checking remote files',
    'sync.analyze': 'Analyzing changes',
    'sync.download': 'Downloading',
    'sync.upload': 'Uploading',
    'sync.create-folder': 'Creating folder',
    'sync.move': 'Moving item',
    'sync.rename': 'Renaming item',
    'sync.trash': 'Moving item to trash',
    'sync.project-shortcut': 'Creating shortcut',
    'sync.update-information': 'Updating information',
    'sync.verify': 'Verifying synchronization',
    'sync.recover': 'Recovering operation',
    'sync.record-conflict': 'Recording conflict',
    'sync.read-information': 'Reading information',
};

export function disconnected() {
    return {state: STATES.DISCONNECTED, message: 'DriveSync not connected',
        account: null, file: null, progress: null, quantity: null,
        activity: null, conflicts: 0, attention: 0, activeAccounts: null, progressMode: 'none'};
}

export function present(raw) {
    const [state, message] = Object.hasOwn(summaries, raw.state)
        ? summaries[raw.state] : ['paused', 'Status unavailable'];
    const action = raw.featured;
    const accounts = Array.isArray(raw.accounts) ? raw.accounts : [];
    const owner = action && accounts.find(a => a.featured?.id === action.id ||
        a.actions?.some(item => item.id === action.id));
    const shared = raw.details_shared === true;
    const account = shared && owner?.label ? owner.label :
        null;
    const p = action?.current_step?.progress;
    const progress = p ?? action?.progress;
    let quantity = null;
    let percent = null;
    if (progress && ['partial', 'determined'].includes(progress.kind) &&
        Number.isFinite(progress.completed) && progress.completed >= 0 &&
        typeof progress.unit === 'string') {
        const total = progress.total;
        const determined = progress.kind === 'determined' &&
            Number.isFinite(total) && total > 0 && progress.completed <= total;
        const unit = progress.unit.replaceAll('-', ' ');
        quantity = determined ? `${progress.completed} / ${total} ${unit}`
            : `${progress.completed} ${unit}`;
        if (determined)
            percent = Math.floor(progress.completed / total * 100);
    }
    return {state, message, account,
        file: shared && typeof action?.file_name === 'string' ? action.file_name : null,
        progress: percent, quantity,
        activity: action && Object.hasOwn(actions, action.kind)
            ? actions[action.kind] + (action.state === 'waiting' ? ' (waiting)' : '') : null,
        activeAccounts: raw.active_accounts ?? null,
        progressMode: percent !== null ? 'determined' : action?.state === 'running' &&
            ['partial', 'indeterminate', 'determined'].includes(progress?.kind) ? 'indeterminate' : 'none',
        conflicts: raw.conflict_count ?? 0, attention: raw.attention_accounts ?? 0};
}
