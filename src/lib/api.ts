/**
 * API layer — all calls to the CAP backend.
 *
 * Auth flow:
 *   1. login / verifyOTP  → { accessToken, refreshToken, expiresIn }
 *   2. accessToken stored in memory (not localStorage — XSS safe)
 *   3. refreshToken stored in localStorage (survives page reload)
 *   4. On 401, automatically refresh once then retry
 *   5. logout / 401 on refresh → clear everything
 */

import type { UploadResult, ChatSearchResult, StreamStep } from '@/types/chat';

const BASE_URL = '';

// ── In-memory access token (never persisted) ──────────────────────────────────
let _accessToken: string | null = null;
let _accessTokenExpiresAt: number = 0;  // epoch ms

export function setAccessToken(token: string, expiresIn: number) {
    _accessToken = token;
    // Subtract 30 s buffer so we refresh before actual expiry
    _accessTokenExpiresAt = Date.now() + (expiresIn - 30) * 1000;
}

export function clearAccessToken() {
    _accessToken = null;
    _accessTokenExpiresAt = 0;
}

export function isAccessTokenValid(): boolean {
    return !!_accessToken && Date.now() < _accessTokenExpiresAt;
}

/**
 * Decode the userId ('sub' claim) out of the current access token.
 * This is a plain base64 decode for display/attribution purposes only —
 * it is NOT a signature check, and must never be trusted for authorization
 * (the backend independently re-verifies the token on every request).
 */
export function getUserId(): string | null {
    if (!_accessToken) return null;
    try {
        const payloadB64 = _accessToken.split('.')[1];
        const payload = JSON.parse(atob(payloadB64.replace(/-/g, '+').replace(/_/g, '/')));
        return payload.sub || null;
    } catch {
        return null;
    }
}

// ── Refresh token (localStorage) ──────────────────────────────────────────────
const REFRESH_KEY  = 'refreshToken';
const USERNAME_KEY = 'username';

export function getRefreshToken(): string | null      { return localStorage.getItem(REFRESH_KEY); }
export function setRefreshToken(t: string)            { localStorage.setItem(REFRESH_KEY, t); }
export function clearRefreshToken()                   { localStorage.removeItem(REFRESH_KEY); }
export function getStoredUsername(): string | null    { return localStorage.getItem(USERNAME_KEY); }
export function setStoredUsername(u: string)          { localStorage.setItem(USERNAME_KEY, u); }
export function clearStoredUsername()                 { localStorage.removeItem(USERNAME_KEY); }

export function isLoggedIn(): boolean {
    return isAccessTokenValid() || !!getRefreshToken();
}

function clearAllAuth() {
    clearAccessToken();
    clearRefreshToken();
    clearStoredUsername();
}

// ── Token refresh ─────────────────────────────────────────────────────────────
let _refreshPromise: Promise<void> | null = null;

async function doRefresh(): Promise<void> {
    const rt = getRefreshToken();
    if (!rt) throw new Error('No refresh token — please log in again.');

    const res = await fetch(`${BASE_URL}/odata/v4/ai/refreshToken`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ refreshToken: rt })
    });

    if (!res.ok) {
        clearAllAuth();
        window.location.replace('/login');
        throw new Error('Session expired. Please log in again.');
    }

    const data = await res.json();
    const { accessToken, refreshToken, expiresIn } = data.value ?? data;
    setAccessToken(accessToken, expiresIn);
    setRefreshToken(refreshToken);
}

async function ensureValidToken(): Promise<void> {
    if (isAccessTokenValid()) return;
    // Deduplicate concurrent refresh calls
    if (!_refreshPromise) {
        _refreshPromise = doRefresh().finally(() => { _refreshPromise = null; });
    }
    await _refreshPromise;
}

// ── Core fetch wrapper ────────────────────────────────────────────────────────
function getAuthHeaders(): Record<string, string> {
    return _accessToken ? { 'x-custom-auth': _accessToken } : {};
}

function extractErrorMessage(data: any, fallback: string): string {
    return (
        (typeof data?.error === 'string' ? data.error : undefined) ||   // Express routes: { error: "message" }
        data?.error?.message ||
        data?.error?.innererror?.message ||
        data?.message ||
        fallback
    );
}

/**
 * Authenticated fetch with automatic token refresh on 401.
 * Pass `skipAuth: true` for public endpoints (login, register, refresh).
 */
async function apiFetch(
    input: string,
    init: RequestInit = {},
    options: { skipAuth?: boolean; isRetry?: boolean } = {}
): Promise<any> {
    if (!options.skipAuth) {
        await ensureValidToken();
        init.headers = { ...init.headers, ...getAuthHeaders() };
    }

    let res: Response;
    try {
        res = await fetch(`${BASE_URL}${input}`, init);
    } catch {
        throw new Error('Network error — please check your connection.');
    }

    // Auto-retry once on 401 (token may have just expired between ensureValid and fetch)
    if (res.status === 401 && !options.skipAuth && !options.isRetry) {
        _accessToken = null; // force refresh
        try {
            await ensureValidToken();
            init.headers = { ...init.headers, ...getAuthHeaders() };
            res = await fetch(`${BASE_URL}${input}`, init);
        } catch {
            clearAllAuth();
            window.location.replace('/login');
            throw new Error('Session expired.');
        }
    }

    if (res.status === 204 || res.headers.get('content-length') === '0') return null;

    const text = await res.text();
    let data: any;
    try { data = JSON.parse(text); } catch { data = {}; }

    if (!res.ok) throw new Error(extractErrorMessage(data, `Request failed (${res.status})`));
    return data;
}

// ── Auth endpoints ────────────────────────────────────────────────────────────
type AuthPayload = Record<string, string>;

async function callAuthAction(action: string, payload: AuthPayload) {
    const data = await apiFetch(`/odata/v4/ai/${action}`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify(payload)
    }, { skipAuth: true });
    return data?.value ?? data;
}

export const authRegister  = (payload: AuthPayload) => callAuthAction('register', payload);
export const authVerifyOTP = (payload: AuthPayload) => callAuthAction('verifyOTP', payload);
export const authLogin     = (payload: AuthPayload) => callAuthAction('login', payload);

export const authForgotPassword = (payload: AuthPayload) => callAuthAction('forgotPassword', payload);
export const authResetPassword  = (payload: AuthPayload) => callAuthAction('resetPassword', payload);

export const authLogout = async () => {
    const rt = getRefreshToken();
    if (rt) {
        try {
            await callAuthAction('logout', { refreshToken: rt });
        } catch { /* best-effort */ }
    }
    clearAllAuth();
};

// ── Sessions ──────────────────────────────────────────────────────────────────
export const fetchSessions = async () => {
    const data = await apiFetch('/odata/v4/ai/getChatSessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
    });
    return data?.value || [];
};

export const fetchSessionMessages = async (sessionId: string) => {
    const data = await apiFetch('/odata/v4/ai/getChatMessages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId })
    });
    const messages = data?.value || [];
    return messages.sort((a: any, b: any) => {
        const diff = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
        if (diff !== 0) return diff;
        if (a.role === 'user' && b.role === 'assistant') return -1;
        if (a.role === 'assistant' && b.role === 'user') return 1;
        return 0;
    });
};

export const createSession = async (
    title: string, selectedModel: string,
    initialMessages: any[], functionalspec?: string | null
) => {
    const data = await apiFetch('/odata/v4/ai/createSession', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            title: title.slice(0, 100),
            selectedModel,
            messages: initialMessages.map(m => ({
                role:    m.role,
                content: m.content,
                modelId: m.modelId || selectedModel
            })),
            functionalspec: functionalspec ?? null
        })
    });
    return data?.value ?? data;
};

export const deleteSession = async (sessionId: string) => {
    await apiFetch('/odata/v4/ai/deleteSession', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId })
    });
};

export const renameSession = async (sessionId: string, title: string) => {
    await apiFetch('/odata/v4/ai/renameSession', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, title: title.slice(0, 100) })
    });
};

// ── Ratings ───────────────────────────────────────────────────────────────────
export const submitRating = async (
    userId: string, modelId: string, category: string, rating: number, messageId?: string
) => {
    await apiFetch('/odata/v4/ai/submitRating', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ userId, modelId, category, rating, ...(messageId ? { messageId } : {}) })
    });
};

// ── Document upload ───────────────────────────────────────────────────────────
const UPLOAD_TIMEOUT_MS = 12 * 60_000;   // 100 MB workbooks with lakhs of rows: upload + server-side parsing

function uploadErrorMessage(status: number, serverMessage?: string): string {
    if (serverMessage) return serverMessage;
    if (status === 413) return 'File is too large.';
    if (status === 429) return 'Too many uploads. Please wait a moment and try again.';
    return `Upload failed (${status}).`;
}

/**
 * Upload a PDF / DOCX / XLSX / CSV and get back its extracted text plus any
 * sensitive values found. Refreshes an expired token once, times out after 90 s
 * and can be cancelled with `signal` (e.g. when the user removes the file).
 */
export const uploadDocument = async (file: File, signal?: AbortSignal): Promise<UploadResult> => {
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    signal?.addEventListener('abort', onAbort);
    const timer = setTimeout(() => controller.abort(), UPLOAD_TIMEOUT_MS);

    const send = async (): Promise<Response> => {
        await ensureValidToken();
        const formData = new FormData();
        formData.append('file', file);
        return fetch(`${BASE_URL}/odata/uploadDoc`, {
            method:  'POST',
            headers: getAuthHeaders(),
            body:    formData,
            signal:  controller.signal
        });
    };

    try {
        let res = await send();
        if (res.status === 401) {          // token expired between ensureValidToken() and the request
            _accessToken = null;
            res = await send();
        }

        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(uploadErrorMessage(res.status, data?.error));
        return data as UploadResult;
    } catch (err: unknown) {
        if (signal?.aborted) throw err;    // caller cancelled — let it handle quietly
        if (err instanceof DOMException && err.name === 'AbortError') {
            throw new Error('The upload timed out. Please try again with a smaller file.');
        }
        if (err instanceof TypeError) throw new Error('Network error during upload.');
        throw err;
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
    }
};

// ── Authenticated file download (dataset exports) ─────────────────────────────
/** Paths the assistant may link to for downloads. Anything else is opened as a normal link. */
export const isDownloadPath = (href?: string): href is string =>
    typeof href === 'string' && /^\/odata\/datasets\/files\/[0-9a-f-]{36}$/i.test(href);

function fileNameFromDisposition(header: string | null): string | null {
    if (!header) return null;
    const star = /filename\*=UTF-8''([^;]+)/i.exec(header);
    if (star) { try { return decodeURIComponent(star[1]); } catch { /* fall through */ } }
    const plain = /filename="?([^";]+)"?/i.exec(header);
    return plain ? plain[1] : null;
}

/**
 * Download a server-generated file. The auth token lives in memory (not a cookie),
 * so a plain <a href> would arrive unauthenticated — fetch it, then save the blob.
 */
export const downloadFile = async (path: string, fallbackName = 'download.xlsx'): Promise<void> => {
    if (!isDownloadPath(path)) throw new Error('Invalid download link.');
    const send = async () => {
        await ensureValidToken();
        return fetch(`${BASE_URL}${path}`, { headers: getAuthHeaders() });
    };
    let res = await send();
    if (res.status === 401) { _accessToken = null; res = await send(); }
    if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(extractErrorMessage(data, `Download failed (${res.status}).`));
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileNameFromDisposition(res.headers.get('content-disposition')) || fallbackName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
};

// ── SSE streaming ─────────────────────────────────────────────────────────────
/** 'reset' = discard the partial answer shown so far (the server retries / switches provider). */
type StreamStatus  = 'thinking' | 'chunk' | 'reset' | 'step' | 'done' | 'error';
/** `step` is set for status 'step' (live progress: tool calls, checks). */
type StreamCallback = (status: StreamStatus, content?: string, step?: StreamStep) => void;

// The server sends a heartbeat every 15 s, so 90 s of silence means the stream is dead.
const STREAM_IDLE_TIMEOUT_MS = 90_000;
const CONNECTION_LOST_MESSAGE = 'The connection was interrupted before the response finished. Please try again.';

/** POST to a streaming endpoint, refreshing the access token once if it was rejected. */
async function openStream(path: string, body: Record<string, unknown>, signal: AbortSignal): Promise<Response> {
    const attempt = async () => {
        await ensureValidToken();
        return fetch(`${BASE_URL}${path}`, {
            method:  'POST',
            headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
            body:    JSON.stringify(body),
            signal
        });
    };

    let res = await attempt();
    if (res.status === 401) {
        _accessToken = null;               // force a refresh, then retry once
        res = await attempt();
        if (res.status === 401) {
            clearAllAuth();
            window.location.replace('/login');
            throw new Error('Session expired. Please log in again.');
        }
    }
    return res;
}

/**
 * Reads a server-sent-event stream and reports it through `onUpdate`.
 * Guarantees the caller gets exactly one terminal event ('done' or 'error') —
 * including when the request is rejected (401/429/400…), the network drops, or
 * the server goes silent — so a loading spinner can never get stuck.
 */
async function consumeSSE(
    path: string,
    body: Record<string, unknown>,
    onUpdate: StreamCallback
): Promise<void> {
    let finished = false;
    const emit: StreamCallback = (status, content, step) => {
        if (finished) return;
        if (status === 'done' || status === 'error') finished = true;
        onUpdate(status, content, step);
    };

    const controller = new AbortController();
    let idleTimedOut = false;
    let idleTimer: ReturnType<typeof setTimeout> | undefined;
    const resetIdleTimer = () => {
        clearTimeout(idleTimer);
        idleTimer = setTimeout(() => { idleTimedOut = true; controller.abort(); }, STREAM_IDLE_TIMEOUT_MS);
    };

    try {
        resetIdleTimer();
        const response = await openStream(path, body, controller.signal);

        if (!response.ok) {
            const data = await response.json().catch(() => ({}));
            emit('error', extractErrorMessage(data, `Request failed (${response.status}).`));
            return;
        }
        if (!response.body) {
            emit('error', 'Streaming not supported in this browser.');
            return;
        }

        const reader  = response.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer    = '';

        try {
            while (true) {
                const { value, done } = await reader.read();
                if (done) break;
                resetIdleTimer();

                buffer += decoder.decode(value, { stream: true });

                // Process complete SSE events (delimited by \n\n)
                const events = buffer.split('\n\n');
                buffer = events.pop() ?? '';   // keep incomplete tail in buffer

                for (const event of events) {
                    for (const line of event.split('\n')) {
                        if (line.startsWith(': ')) continue;       // heartbeat comment
                        if (!line.startsWith('data: ')) continue;
                        try {
                            const data = JSON.parse(line.slice(6));
                            if      (data.status === 'thinking') emit('thinking');
                            else if (data.status === 'chunk')    emit('chunk', data.content);
                            else if (data.status === 'reset')    emit('reset');
                            else if (data.status === 'step' && data.step?.id) emit('step', undefined, data.step as StreamStep);
                            else if (data.status === 'done')     emit('done');
                            else if (data.status === 'error')    emit('error', data.message);
                        } catch { /* malformed JSON — skip */ }
                    }
                }
            }
        } finally {
            reader.releaseLock();
        }

        // The stream closed without a terminal event (proxy timeout, dropped connection…).
        emit('error', CONNECTION_LOST_MESSAGE);
    } catch (err: unknown) {
        const isAbort = err instanceof DOMException && err.name === 'AbortError';
        if (idleTimedOut) emit('error', 'The server stopped responding. Please try again.');
        else if (isAbort || err instanceof TypeError) emit('error', CONNECTION_LOST_MESSAGE);
        else emit('error', (err instanceof Error && err.message) || CONNECTION_LOST_MESSAGE);
    } finally {
        clearTimeout(idleTimer);
    }
}

export interface StreamChatOptions {
    /** Re-answer the last user message (the old answer is replaced). */
    regenerate?:    boolean;
    /** Replace this user message (and everything after it) with `prompt`. */
    editMessageId?: string;
    /** Let the AI search the web for this message. */
    webSearch?:     boolean;
}

export const streamChatMessage = (
    sessionId: string, modelId: string, prompt: string,
    category: string, extractedText: string | null,
    onUpdate: StreamCallback,
    options: StreamChatOptions = {}
) => consumeSSE('/odata/streamChatMessage', { sessionId, modelId, prompt, category, extractedText, ...options }, onUpdate);

export const streamComparison = (
    modelId: string, prompt: string, category: string,
    extractedText: string | null, onUpdate: StreamCallback,
    connectionId?: string | null,
    options: { webSearch?: boolean } = {}
) => consumeSSE('/odata/streamComparison', { modelId, prompt, category, extractedText, connectionId, ...options }, onUpdate);

// ── Chat search ───────────────────────────────────────────────────────────────
/** Search titles and message text of the user's chats (server-side, max 50 hits). */
export const searchChats = async (query: string): Promise<ChatSearchResult[]> => {
    const data = await apiFetch('/odata/v4/ai/searchChats', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query })
    });
    return data?.value || [];
};

// ── SAP connection ────────────────────────────────────────────────────────────

/** Active destination names for the "Connect to SAP System" dropdown. */
export const fetchDestinations = async (): Promise<Array<{ ID: string; name: string; description?: string }>> => {
    const data = await apiFetch('/odata/v4/ai/getDestinations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
    });
    return data?.value || [];
};

/** Initial connect. sessionId may be a real DB UUID or a client-generated tempId. */
export const establishConnection = async (sessionId: string, credentials: {
    destinationName: string; user: string; password: string; client: string; language: string;
}) => {
    const data = await apiFetch('/odata/v4/ai/establishConnection', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ sessionId, ...credentials })
    });
    return data?.value ?? data;
};

/**
 * Move the bridge connection from a temporary pre-session ID to the real DB
 * session UUID. Call immediately after createSession() succeeds.
 */
export const remapConnection = async (tempId: string, newSessionId: string): Promise<string> => {
    const data = await apiFetch('/odata/v4/ai/remapConnection', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ tempId, newSessionId })
    });
    return data?.value ?? data ?? '';
};

/**
 * Ping the SAP connection health for a session.
 * Returns { connected: boolean, message: string }.
 */
export const checkConnection = async (sessionId: string): Promise<{ connected: boolean; message: string }> => {
    const data = await apiFetch('/odata/v4/ai/checkConnection', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ sessionId })
    });
    return data?.value ?? data ?? { connected: false, message: 'Unknown error' };
};
// ── SAP features (read-only; only for the connection opened by this user) ─────
export interface SapObjectHit {
    name: string;
    type: string;
    uri: string;
    packageName: string | null;
    description: string | null;
}

export interface SapDump {
    id: string;
    author: string | null;
    error: string;
    categories: string[];
    summary: string;
}

/** Objects on the connected system whose name starts with `q` (for @-mentions). */
export const searchSapObjects = async (connection: string, q: string): Promise<SapObjectHit[]> => {
    const data = await apiFetch(`/odata/sap/objects?connection=${encodeURIComponent(connection)}&q=${encodeURIComponent(q)}`);
    return data?.value || [];
};

/** Recent short dumps (ST22) on the connected system. */
export const fetchSapDumps = async (connection: string): Promise<SapDump[]> => {
    const data = await apiFetch(`/odata/sap/dumps?connection=${encodeURIComponent(connection)}`);
    return data?.value || [];
};

// ── Arena (comparison choices) ────────────────────────────────────────────────
export interface LeaderboardRow { model: string; wins: number; losses: number; games: number; winRate: number }
export interface Leaderboard { total: number; categories: Record<string, LeaderboardRow[]> }

/** Record which answer was kept on the comparison screen. Best-effort. */
export const recordVote = async (vote: { category: string; winner: string; loser: string; blind: boolean; promptChars: number }) => {
    await apiFetch('/odata/arena/vote', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(vote),
    });
};

export const fetchLeaderboard = async (): Promise<Leaderboard> => apiFetch('/odata/arena/leaderboard');

// ── What the admin portal applies to this user ────────────────────────────────
export interface AppStatus {
    banner: { text: string; tone: 'info' | 'warning' | 'success' } | null;
    maintenance: { on: boolean; message: string } | null;
    disabledModels: string[];
    /** 0 = unlimited */
    limits: { maxChats: number; maxMessages: number; chatsUsed: number; until: string | null };
    /** Slash command → text, only for commands an admin edited */
    commands: Record<string, string>;
}
export const fetchAppStatus = async (): Promise<AppStatus> => apiFetch('/odata/app/status');

// ── Snippet library ───────────────────────────────────────────────────────────
export interface Snippet {
    ID: string;
    title: string;
    objectName: string | null;
    objectType: string;
    source: string;
    note: string | null;
    shared: boolean;
    ownerName: string | null;
    createdAt?: string;
    mine: boolean;
}

export const fetchSnippets = async (scope: 'mine' | 'team', q = ''): Promise<Snippet[]> => {
    const data = await apiFetch(`/odata/snippets?scope=${scope}&q=${encodeURIComponent(q)}`);
    return data?.value || [];
};

export const saveSnippet = async (s: { title: string; objectName?: string; objectType?: string; source: string; note?: string; shared: boolean }): Promise<Snippet> =>
    apiFetch('/odata/snippets', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(s) });

export const deleteSnippet = async (id: string) => {
    await apiFetch(`/odata/snippets/${encodeURIComponent(id)}`, { method: 'DELETE' });
};

// ── Spec to code ──────────────────────────────────────────────────────────────
export interface PlannedObject { name: string; type: string; purpose: string }

export const planObjects = async (spec: string): Promise<PlannedObject[]> => {
    const data = await apiFetch('/odata/plan', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ spec }),
    });
    return data?.objects || [];
};
