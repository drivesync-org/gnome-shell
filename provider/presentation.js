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

const checks = new Set(['sync.check-local', 'sync.check-remote', 'sync.analyze', 'sync.verify', 'sync.read-information']);
const live = a => a && (a.state === 'running' ||
    (a.state === 'waiting' && a.current_step?.state === 'running'));
const problem = a => a.state === 'attention' || a.attention?.conflicts > 0 ||
    a.attention?.failures > 0 || a.attention?.intervention === true;

// Resolve display only; never promote an unconfirmed Engine view to synchronized.
export function disconnected() {
    return {state: STATES.DISCONNECTED, message: 'DriveSync not connected',
        activity: null, account: null, file: null, progress: null, quantity: null,
        conflicts: 0, attention: 0, unavailable: 0, activeAccounts: null, progressMode: 'none'};
}

export function present(raw) {
    const accounts = Array.isArray(raw.accounts) ? raw.accounts : [];
    const candidates = [raw.featured, ...accounts.flatMap(a =>
        [a.featured, ...(Array.isArray(a.actions) ? a.actions : [])])].filter(live);
    const operation = candidates.find(a => Object.hasOwn(actions, a.kind) && !checks.has(a.kind));
    const checking = candidates.find(a => checks.has(a.kind));
    const attention = accounts.filter(problem).length;
    const unavailable = accounts.filter(a => a.state === 'unavailable' && !problem(a)).length;
    let summary = raw.state;
    let action = null;
    if (['initializing', 'stopped', 'unconfigured'].includes(summary)) {
        // Preserve explicit lifecycle summaries.
    } else if (attention || raw.conflict_count > 0 || summary === 'attention') {
        summary = 'attention';
    } else if (operation || summary === 'syncing') {
        summary = 'syncing';
        action = operation ?? null;
    } else if (summary === 'synced') {
        // Only the Engine can confirm global convergence.
    } else if (checking || summary === 'checking' ||
        accounts.some(a => a.convergence === 'checking') || raw.working_accounts > 0) {
        summary = 'checking';
    } else if (summary === 'waiting' || raw.waiting_accounts > 0 ||
        accounts.some(a => a.convergence === 'pending' || a.actions?.some(x => x.state === 'waiting'))) {
        summary = 'waiting';
    } else if (summary === 'unavailable' && accounts.length > 0) {
        summary = 'unverified';
    }
    let [state, message] = Object.hasOwn(summaries, summary)
        ? summaries[summary] : ['paused', 'Status unavailable'];
    if (action?.kind === 'sync.download') {
        state = STATES.DOWNLOADING;
        message = 'Downloading file';
    } else if (action?.kind === 'sync.upload') {
        state = STATES.UPLOADING;
        message = 'Uploading file';
    }
    const owner = action && accounts.find(a => a.featured?.id === action.id ||
        a.actions?.some(item => item.id === action.id));
    const shared = raw.details_shared === true;
    let quantity = null;
    let percent = null;
    let progressMode = ['initializing', 'checking', 'syncing'].includes(summary) ? 'indeterminate' : 'none';
    const step = action?.current_step;
    const p = step?.state === 'running' && step.kind === 'step.transfer' ? step.progress : null;
    if (p && ['sync.download', 'sync.upload'].includes(action.kind) &&
        ['bytes', 'bytes-received', 'bytes-submitted', 'bytes-submitted-this-attempt', 'bytes-written'].includes(p.unit) &&
        ['partial', 'determined'].includes(p.kind) && Number.isFinite(p.completed) && p.completed >= 0) {
        const format = n => n >= 1e9 ? (n / 1e9).toFixed(1) + ' GB' :
            n >= 1e6 ? (n / 1e6).toFixed(1) + ' MB' :
            n >= 1e3 ? (n / 1e3).toFixed(1) + ' kB' : n + ' B';
        const determined = p.kind === 'determined' && Number.isFinite(p.total) &&
            p.total > 0 && p.completed <= p.total;
        quantity = format(p.completed);
        if (determined) {
            percent = Math.floor(p.completed / p.total * 100);
            quantity += ' / ' + format(p.total) + ' · ' + percent + '%';
            progressMode = 'determined';
        }
        if (Number.isFinite(p.bytes_per_second) && p.bytes_per_second > 0)
            quantity += ' · ' + format(p.bytes_per_second) + '/s';
    }
    if (summary === 'synced') {
        percent = 100;
        progressMode = 'determined';
        quantity = 'Synchronization confirmed';
    }
    const subtitles = {attention: 'Synchronization problems require attention',
        checking: 'Analyzing local and remote files', initializing: 'Preparing synchronization',
        waiting: 'Waiting for synchronization', unverified: 'Synchronization not yet confirmed'};
    return {state, message, account: shared && owner?.label ? owner.label : null,
        file: shared && typeof action?.file_name === 'string' ? action.file_name : null,
        progress: percent, quantity, progressMode,
        activity: action && message !== 'Downloading file' && message !== 'Uploading file'
            ? actions[action.kind] : subtitles[summary] ?? null,
        activeAccounts: raw.active_accounts ?? null, conflicts: raw.conflict_count ?? 0,
        attention, unavailable};
}
