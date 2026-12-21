import { useCallback, useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Building2, Play, RefreshCw } from 'lucide-react';
import { MODELS, type ModelId } from '@/types/chat';
import { useAppearance } from '@/lib/appearance';

/**
 * Admin dashboard. Reached at /admin, which the approuter protects with XSUAA:
 * only users with the "AI Chat Admin" role collection get data from /admin-api/*.
 * It does not use the app's own login.
 */

interface ModelStats {
    modelId: string; requests: number; tokens: number; estCost: number | null; avgLatencyMs: number; errors: number;
    abapAnswers: number; cleanFirstTry: number; fixed: number; issuesRemained: number; compiledOnSap: number;
    avgRating: number | null; ratings: number;
}
interface Overview {
    days: number;
    totals: Omit<ModelStats, 'modelId' | 'avgRating' | 'ratings'> & { activeUsers: number; registeredUsers: number };
    perModel: ModelStats[];
    perDay: { day: string; requests: number; tokens: number; users: number }[];
    topUsers: { user: string; requests: number; tokens: number }[];
    problems: { at: string; modelId: string; category: string; outcome: string; attempts: number; user: string }[];
    leaderboard: Record<string, { model: string; wins: number; games: number; winRate: number }[]>;
    settings: { dailyTokenQuota: number | null; pricesConfigured: boolean };
}
interface EvalRun { runId: string; modelId: string; total: number; clean: number; fixed: number; issues: number; errors: number; avgLatency: number; createdAt: string }
interface EvalState { running: { runId: string; done: number; total: number; model: string | null; finishedAt: string | null } | null; testsetSize: number; runs: EvalRun[] }

// Bar colour per theme, each validated against its surface (lightness band + 3:1 contrast).
const BAR = { navy: '#CC8F2E', light: '#B8741A', contrast: '#B89A00' } as const;
const nf = new Intl.NumberFormat('en');
/** Resolved colour of a theme token (SVG attributes can't use var()). */
const token = (name: string) => {
    const v = typeof window !== 'undefined' ? getComputedStyle(document.documentElement).getPropertyValue(name).trim() : '';
    return v ? `hsl(${v})` : undefined;
};
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '–');
const modelName = (id: string) => MODELS[id as ModelId]?.name || id;
const when = (s: string) => new Date(s).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

let csrfToken: string | null = null;

/** The approuter protects /admin-api against CSRF: fetch a token before the first change. */
async function getCsrfToken(): Promise<string> {
    if (csrfToken) return csrfToken;
    const res = await fetch('/admin-api/whoami', { credentials: 'same-origin', headers: { 'x-csrf-token': 'fetch' } });
    csrfToken = res.headers.get('x-csrf-token') || '';
    return csrfToken;
}

async function adminFetch<T>(path: string, init?: RequestInit): Promise<T> {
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

const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? v as T[] : []);

/** Fill in anything missing so a partial or unexpected answer can't crash the page. */
function normaliseOverview(o: Partial<Overview> | null | undefined): Overview | null {
    if (!o || typeof o !== 'object' || !o.totals) return null;
    return {
        days: o.days ?? 30,
        totals: o.totals,
        perModel: arr(o.perModel),
        perDay: arr(o.perDay),
        topUsers: arr(o.topUsers),
        problems: arr(o.problems),
        leaderboard: o.leaderboard && typeof o.leaderboard === 'object' ? o.leaderboard : {},
        settings: o.settings ?? { dailyTokenQuota: null, pricesConfigured: false },
    };
}
function normaliseEval(e: Partial<EvalState> | null | undefined): EvalState {
    return { running: e?.running ?? null, testsetSize: e?.testsetSize ?? 0, runs: arr(e?.runs) };
}

const Stat = ({ label, value, note }: { label: string; value: string; note?: string }) => (
    <div className="py-3">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">{value}</p>
        {note && <p className="text-xs text-muted-foreground mt-0.5">{note}</p>}
    </div>
);

export default function Admin() {
    const [days, setDays] = useState(30);
    const [data, setData] = useState<Overview | null>(null);
    const [evalState, setEvalState] = useState<EvalState | null>(null);
    const [error, setError] = useState<{ status?: number; message: string } | null>(null);
    const [starting, setStarting] = useState(false);
    const { resolved } = useAppearance();   // re-render on theme change so token() re-reads

    const load = useCallback(async () => {
        setError(null);
        try {
            const [o, e] = await Promise.all([adminFetch<Overview>(`overview?days=${days}`), adminFetch<EvalState>('eval')]);
            const overview = normaliseOverview(o);
            if (!overview) throw Object.assign(new Error('The admin service sent an unexpected answer.'), { status: 0 });
            setData(overview); setEvalState(normaliseEval(e));
            try { localStorage.setItem('isAdmin', '1'); } catch { /* ignore */ }
        } catch (err) {
            const e = err as Error & { status?: number };
            setError({ status: e.status, message: e.message });
        }
    }, [days]);

    useEffect(() => { load(); }, [load]);

    // Poll while a test-set run is in progress.
    useEffect(() => {
        if (!evalState?.running || evalState.running.finishedAt) return;
        const t = setInterval(() => adminFetch<EvalState>('eval').then(x => setEvalState(normaliseEval(x))).catch(() => {}), 10_000);
        return () => clearInterval(t);
    }, [evalState]);

    const runTestset = async () => {
        setStarting(true);
        try { await adminFetch('eval/run', { method: 'POST' }); setEvalState(normaliseEval(await adminFetch<EvalState>('eval'))); }
        catch (err) { setError({ message: (err as Error).message }); }
        finally { setStarting(false); }
    };

    const t = data?.totals;
    const running = evalState?.running && !evalState.running.finishedAt ? evalState.running : null;
    const latestRunId = evalState?.runs?.[0]?.runId;
    const latest = (evalState?.runs || []).filter(r => r.runId === latestRunId);

    return (
        <div className="min-h-screen bg-background text-foreground">
            <header className="flex items-center justify-between border-b border-border bg-card px-6 h-14">
                <div className="flex items-center gap-2">
                    <Building2 className="w-5 h-5 text-primary" />
                    <h1 className="text-base font-semibold">Enterprise AI Hub admin</h1>
                </div>
                <div className="flex items-center gap-2">
                    <label className="text-xs text-muted-foreground" htmlFor="days">Period</label>
                    <select id="days" value={days} onChange={e => setDays(Number(e.target.value))}
                        className="rounded-md border border-input bg-background px-2 py-1 text-sm">
                        <option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option>
                    </select>
                    <button onClick={load} className="rounded-md border border-border p-1.5 text-muted-foreground hover:text-foreground" aria-label="Reload">
                        <RefreshCw className="w-4 h-4" />
                    </button>
                    <a href="/" className="text-sm text-muted-foreground hover:text-foreground ml-2">Back to the chat</a>
                </div>
            </header>

            <main className="mx-auto max-w-6xl px-6 py-6 space-y-10">
                {error && (
                    <div className="rounded-md border border-fail/40 bg-fail/10 p-4 text-sm">
                        <p className="text-foreground">{error.message}</p>
                        {error.status === 403 && <p className="mt-1 text-muted-foreground">Ask a BTP administrator to assign you the role collection "AI Chat Admin".</p>}
                        {(error.status === 0 || error.status === 503) && (
                            <p className="mt-1 text-muted-foreground">
                                The admin page needs a BTP login, so it only works through the deployed app (the approuter).
                                It can't show data when the frontend runs on its own, for example in Business Application Studio.
                            </p>
                        )}
                    </div>
                )}
                {!data && !error && <p className="text-sm text-muted-foreground">Loading…</p>}

                {data && t && (
                    <>
                        <section aria-labelledby="usage">
                            <h2 id="usage" className="text-lg font-semibold">Usage</h2>
                            <div className="grid grid-cols-2 md:grid-cols-5 gap-x-8 border-b border-border">
                                <Stat label="Answers" value={nf.format(t.requests)} note={`${t.activeUsers} of ${t.registeredUsers} users active`} />
                                <Stat label="Tokens (estimated)" value={nf.format(t.tokens)} note={t.estCost !== null ? `about ${t.estCost} in configured prices` : 'set PRICE_PER_1M_TOKENS for cost'} />
                                <Stat label="ABAP clean on first try" value={pct(t.cleanFirstTry, t.abapAnswers)} note={`${t.cleanFirstTry} of ${t.abapAnswers} ABAP answers`} />
                                <Stat label="Fixed by a fix pass" value={pct(t.fixed, t.abapAnswers)} note={`${t.issuesRemained} still had issues`} />
                                <Stat label="Average answer time" value={`${(t.avgLatencyMs / 1000).toFixed(1)} s`} note={`${t.errors} failed`} />
                            </div>
                            <div className="mt-6 h-56" role="img" aria-label={`Answers per day over the last ${data.days} days`}>
                                <ResponsiveContainer width="100%" height="100%">
                                    <BarChart data={data.perDay} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                                        <CartesianGrid vertical={false} stroke={token('--border')} />
                                        <XAxis dataKey="day" tickFormatter={d => d.slice(5)} tick={{ fill: token('--muted-foreground'), fontSize: 11 }} axisLine={false} tickLine={false} />
                                        <YAxis allowDecimals={false} width={36} tick={{ fill: token('--muted-foreground'), fontSize: 11 }} axisLine={false} tickLine={false} />
                                        <Tooltip cursor={{ fill: token('--muted') }}
                                            contentStyle={{ background: 'hsl(var(--popover))', border: '1px solid hsl(var(--border))', borderRadius: 6, fontSize: 12 }}
                                            labelStyle={{ color: 'hsl(var(--foreground))' }} itemStyle={{ color: 'hsl(var(--foreground))' }}
                                            formatter={(v: number, _n, p) => [`${nf.format(v)} answers, ${p.payload.users} users, ${nf.format(p.payload.tokens)} tokens`, '']} />
                                        <Bar dataKey="requests" fill={BAR[resolved]} radius={[4, 4, 0, 0]} maxBarSize={28} />
                                    </BarChart>
                                </ResponsiveContainer>
                            </div>
                        </section>

                        <section aria-labelledby="models">
                            <h2 id="models" className="text-lg font-semibold mb-3">Models</h2>
                            <div className="overflow-x-auto">
                                <table className="w-full text-sm">
                                    <thead className="text-xs text-muted-foreground text-left">
                                        <tr className="border-b border-border">
                                            <th className="font-normal py-2">Model</th><th className="font-normal text-right">Answers</th>
                                            <th className="font-normal text-right">Clean first try</th><th className="font-normal text-right">Fixed</th>
                                            <th className="font-normal text-right">Issues left</th><th className="font-normal text-right">Compiled on SAP</th>
                                            <th className="font-normal text-right">Avg time</th><th className="font-normal text-right">Rating</th>
                                            <th className="font-normal text-right">Kept in comparison</th><th className="font-normal text-right">Tokens</th>
                                        </tr>
                                    </thead>
                                    <tbody className="tabular-nums">
                                        {data.perModel.map(m => {
                                            const lb = data.leaderboard.all?.find(r => r.model === m.modelId);
                                            return (
                                                <tr key={m.modelId} className="border-b border-border/60">
                                                    <td className="py-2">{modelName(m.modelId)}</td>
                                                    <td className="text-right">{nf.format(m.requests)}</td>
                                                    <td className="text-right">{pct(m.cleanFirstTry, m.abapAnswers)}</td>
                                                    <td className="text-right">{pct(m.fixed, m.abapAnswers)}</td>
                                                    <td className="text-right">{m.issuesRemained}</td>
                                                    <td className="text-right">{m.compiledOnSap}</td>
                                                    <td className="text-right">{(m.avgLatencyMs / 1000).toFixed(1)} s</td>
                                                    <td className="text-right">{m.avgRating !== null ? `${m.avgRating} (${m.ratings})` : '–'}</td>
                                                    <td className="text-right">{lb ? `${Math.round(lb.winRate * 100)}% of ${lb.games}` : '–'}</td>
                                                    <td className="text-right">{nf.format(m.tokens)}</td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </section>

                        <section aria-labelledby="testset">
                            <div className="flex items-center justify-between gap-3 mb-3">
                                <div>
                                    <h2 id="testset" className="text-lg font-semibold">Test set</h2>
                                    <p className="text-xs text-muted-foreground">
                                        {evalState?.testsetSize} fixed ABAP requests run against each model, checked like real answers (without an SAP connection).
                                    </p>
                                </div>
                                <button onClick={runTestset} disabled={!!running || starting}
                                    className="flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground disabled:opacity-50">
                                    <Play className="w-3.5 h-3.5" /> {running ? `Running ${running.done} of ${running.total}` : starting ? 'Starting…' : 'Run test set now'}
                                </button>
                            </div>
                            {latest.length === 0 ? (
                                <p className="text-sm text-muted-foreground">No runs yet. A run takes a few minutes per model and uses model tokens.</p>
                            ) : (
                                <table className="w-full text-sm">
                                    <thead className="text-xs text-muted-foreground text-left">
                                        <tr className="border-b border-border">
                                            <th className="font-normal py-2">Model (run of {when(latest[0].createdAt)})</th>
                                            <th className="font-normal text-right">Clean first try</th><th className="font-normal text-right">Fixed</th>
                                            <th className="font-normal text-right">Issues left</th><th className="font-normal text-right">Errors</th><th className="font-normal text-right">Avg time</th>
                                        </tr>
                                    </thead>
                                    <tbody className="tabular-nums">
                                        {latest.map(r => (
                                            <tr key={r.modelId} className="border-b border-border/60">
                                                <td className="py-2">{modelName(r.modelId)}</td>
                                                <td className="text-right">{r.clean} of {r.total}</td><td className="text-right">{r.fixed}</td>
                                                <td className="text-right">{r.issues}</td><td className="text-right">{r.errors}</td>
                                                <td className="text-right">{(r.avgLatency / 1000).toFixed(1)} s</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}
                        </section>

                        <div className="grid md:grid-cols-2 gap-10">
                            <section aria-labelledby="users">
                                <h2 id="users" className="text-lg font-semibold mb-3">Top users</h2>
                                {data.topUsers.length === 0 ? <p className="text-sm text-muted-foreground">No usage in this period.</p> : (
                                    <table className="w-full text-sm tabular-nums">
                                        <tbody>
                                            {data.topUsers.map(u => (
                                                <tr key={u.user} className="border-b border-border/60">
                                                    <td className="py-2 truncate max-w-[16rem]">{u.user}</td>
                                                    <td className="text-right text-muted-foreground">{u.requests} answers</td>
                                                    <td className="text-right">{nf.format(u.tokens)} tokens</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                )}
                            </section>
                            <section aria-labelledby="problems">
                                <h2 id="problems" className="text-lg font-semibold mb-3">Recent problems</h2>
                                {data.problems.length === 0 ? <p className="text-sm text-muted-foreground">No failed answers or remaining issues in this period.</p> : (
                                    <ul className="text-sm divide-y divide-border/60">
                                        {data.problems.map((p, i) => (
                                            <li key={i} className="py-2 flex justify-between gap-3">
                                                <span><span className={p.outcome === 'error' ? 'text-fail' : 'text-foreground'}>{p.outcome === 'error' ? 'Failed' : 'Issues left'}</span>
                                                    <span className="text-muted-foreground"> {modelName(p.modelId)}, {p.category}, {p.attempts} attempt{p.attempts === 1 ? '' : 's'}</span></span>
                                                <span className="text-xs text-muted-foreground shrink-0">{when(p.at)}</span>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </section>
                        </div>

                        <p className="text-xs text-muted-foreground">
                            Tokens are estimated from text length. Daily quota per user: {data.settings.dailyTokenQuota ? `${nf.format(data.settings.dailyTokenQuota)} tokens` : 'off'}.
                        </p>
                    </>
                )}
            </main>
        </div>
    );
}
