import { MODELS, type ModelId } from '@/types/chat';

/**
 * Talking to the admin API (/admin-api/*, BTP login through the approuter) and the small
 * helpers every admin page uses.
 */

let csrfToken: string | null = null;

/** The approuter protects /admin-api against CSRF: fetch a token before the first change. */
async function getCsrfToken(): Promise<string> {
    if (csrfToken) return csrfToken;
    const res = await fetch('/admin-api/whoami', { credentials: 'same-origin', headers: { 'x-csrf-token': 'fetch' } });
    csrfToken = res.headers.get('x-csrf-token') || '';
    return csrfToken;
}

export type AdminError = Error & { status?: number };

export async function adminFetch<T>(path: string, init?: RequestInit): Promise<T> {
    const method = (init?.method || 'GET').toUpperCase();
    const headers: Record<string, string> = { ...(init?.headers as Record<string, string> || {}) };
    if (method !== 'GET') headers['x-csrf-token'] = await getCsrfToken();
    let res = await fetch(`/admin-api/${path}`, { credentials: 'same-origin', ...init, headers });
    if (res.status === 403 && method !== 'GET' && res.headers.get('x-csrf-token')?.toLowerCase() === 'required') {
        csrfToken = null;
        headers['x-csrf-token'] = await getCsrfToken();
        res = await fetch(`/admin-api/${path}`, { credentials: 'same-origin', ...init, headers });
    }
    // Anything that isn't JSON (e.g. the app's own index.html) means the admin service isn't behind this address.
    if (!(res.headers.get('content-type') || '').includes('application/json')) {
        throw Object.assign(new Error('The admin service is not reachable from this address.'), { status: 0 });
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data?.error || `Request failed (${res.status})`), { status: res.status });
    return data as T;
}

/** JSON body helper for changes. */
export const send = <T,>(path: string, method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', body?: unknown) =>
    adminFetch<T>(path, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });

export const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? v as T[] : []);
export const nf = new Intl.NumberFormat('en');
export const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '–');
const MODEL_LABEL: Record<string, string> = { claude: 'Claude', gpt4o: 'GPT', gemini: 'Gemini', perplexity: 'Perplexity' };
export const modelName = (id: string) => MODELS[id as ModelId]?.name || MODEL_LABEL[id] || id;
export const KIND_LABEL: Record<string, string> = { 'abap-simple': 'ABAP, simple', 'abap-complex': 'ABAP, complex', general: 'General' };
export const when = (s?: string | null) => (s ? new Date(s).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '–');
export const day = (s?: string | null) => (s ? new Date(s).toLocaleDateString([], { dateStyle: 'medium' }) : '–');
/** "3 h ago", "2 days ago". */
export function ago(s?: string | null): string {
    if (!s) return 'never';
    const m = Math.round((Date.now() - new Date(s).getTime()) / 60_000);
    if (m < 1) return 'just now';
    if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60);
    if (h < 24) return `${h} h ago`;
    const d = Math.round(h / 24);
    return d === 1 ? 'yesterday' : `${d} days ago`;
}
/** A limit for display: 0 = unlimited. */
export const limitText = (n: number | null | undefined) => (n === 0 ? 'Unlimited' : n === null || n === undefined ? '–' : String(n));

/** Resolved colour of a theme token (SVG attributes can't use var()). */
export const token = (name: string) => {
    const v = typeof window !== 'undefined' ? getComputedStyle(document.documentElement).getPropertyValue(name).trim() : '';
    return v ? `hsl(${v})` : undefined;
};
// Bar colour per theme, each validated against its surface (lightness band + 3:1 contrast).
export const BAR = { navy: '#CC8F2E', light: '#B8741A', contrast: '#B89A00' } as const;

/** Download rows as a CSV file (Excel opens it directly). */
export function downloadCsv(fileName: string, columns: { label: string; value: (r: never) => unknown }[], rows: unknown[]) {
    const esc = (v: unknown) => {
        const s = v === null || v === undefined ? '' : String(v);
        return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [columns.map(c => esc(c.label)).join(','), ...rows.map(r => columns.map(c => esc(c.value(r as never))).join(','))];
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = fileName; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ── Shapes returned by the API ─────────────────────────────────────────
export interface Limits { maxChats: number; maxMessages: number; source: string; until?: string | null }
export interface Plan { name: string; maxChats: number | null; maxMessages: number | null }
export interface UserRow {
    id: string; username: string; joined: string; verified: boolean;
    status: 'active' | 'blocked' | 'locked' | 'unverified'; blockedNote: string | null; lockedUntil: string | null;
    own: { maxChats: number | null; maxMessages: number | null; plan: string | null; limitsUntil: string | null };
    limits: Limits; chats: number; messages: number; fullestChat: number; atChatLimit: boolean;
    lastActive: string | null; requestsToday: number; tokensToday: number; requests30: number; tokens30: number; promptsTotal: number;
}
export interface UsersAnswer { users: UserRow[]; plans: Plan[]; defaults: { maxChats: number; maxMessages: number } }
export interface UserDetail {
    id: string; username: string;
    perDay: { day: string; requests: number; tokens: number }[];
    models: { modelId: string; requests: number }[];
    checks: { abapAnswers: number; clean: number; fixed: number; issues: number };
    chats: { started: string; lastUsed: string; model: string | null; messages: number }[];
    history: { at: string; action: string; actor: string; details: unknown }[];
}
export interface Setting<T = unknown> { key: string; value: T; saved: boolean; default: T }
export interface SettingsAnswer { settings: Setting[]; models: string[]; effectiveModelNames: Record<string, string>; orchestration: string }
export interface PromptVersion { id: string; name: string; note: string | null; actor: string | null; at: string }
export interface PromptsAnswer { builtIn: Record<string, string>; live: Record<string, string>; versions: PromptVersion[]; models: string[] }
export interface EvalRun { runId: string; modelId: string; total: number; clean: number; fixed: number; issues: number; errors: number; avgLatency: number; createdAt: string }
export interface EvalState { running: { runId: string; label?: string | null; done: number; total: number; model: string | null; finishedAt: string | null } | null; testsetSize: number; runs: EvalRun[] }
export interface TestItem { id: string; category: string; prompt: string }
export interface Highlight { tone: 'info' | 'warning' | 'critical' | 'success'; text: string; link?: string }

export const ACTION_LABEL: Record<string, string> = {
    'user.update': 'Changed limits', 'user.block': 'Blocked', 'user.unblock': 'Unblocked', 'user.signout': 'Signed out',
    'users.block': 'Blocked (bulk)', 'users.unblock': 'Unblocked (bulk)', 'users.limits': 'Changed limits (bulk)', 'users.reset': 'Back to default (bulk)',
    'setting.save': 'Changed a setting', 'setting.reset': 'Reset a setting',
    'prompt.save': 'Saved a prompt draft', 'prompt.publish': 'Published a prompt', 'prompt.builtin': 'Back to the built-in prompt', 'prompt.try': 'Tried a prompt draft',
    'testset.save': 'Edited the test set', 'testset.reset': 'Reset the test set',
};
