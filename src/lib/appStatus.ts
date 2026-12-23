import { useEffect, useSyncExternalStore } from 'react';
import { fetchAppStatus, type AppStatus } from './api';

/**
 * What the admin portal currently applies to this user: announcement, maintenance mode,
 * switched-off models, personal limits and edited slash commands. Refreshed every minute,
 * when the tab gets focus, and after the user's chat list changes.
 */
let status: AppStatus | null = null;
const listeners = new Set<() => void>();
let inflight: Promise<void> | null = null;

export function refreshAppStatus(): Promise<void> {
    if (inflight) return inflight;
    inflight = fetchAppStatus()
        .then(s => { status = s; listeners.forEach(l => l()); })
        .catch(() => { /* older backend or signed out: keep the defaults */ })
        .finally(() => { inflight = null; });
    return inflight;
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/** Current status (null until loaded). Starts polling while any component uses it. */
export function useAppStatus(): AppStatus | null {
    const s = useSyncExternalStore(subscribe, () => status, () => status);
    useEffect(() => {
        refreshAppStatus();
        const t = setInterval(refreshAppStatus, 60_000);
        const onFocus = () => refreshAppStatus();
        window.addEventListener('focus', onFocus);
        return () => { clearInterval(t); window.removeEventListener('focus', onFocus); };
    }, []);
    return s;
}

export const isModelOff = (s: AppStatus | null, modelId: string) => !!s?.disabledModels?.includes(modelId);

/** The slash-command text, as edited in the admin portal if it was. */
export const commandTemplate = (s: AppStatus | null, cmd: string, fallback: string) => s?.commands?.[cmd] ?? fallback;

/** For tests. */
export function _setAppStatus(s: AppStatus | null) { status = s; listeners.forEach(l => l()); }
