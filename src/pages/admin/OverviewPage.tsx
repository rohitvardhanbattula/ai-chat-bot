import { useCallback, useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { RefreshCw } from 'lucide-react';
import { useAppearance } from '@/lib/appearance';
import { adminFetch, arr, BAR, modelName, nf, pct, token, when, type Highlight } from './adminApi';
import { Notice, PageTitle } from './ui';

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

/** Fill in anything missing so a partial or unexpected answer can't crash the page. */
function normaliseOverview(o: Partial<Overview> | null | undefined): Overview | null {
    if (!o || typeof o !== 'object' || !o.totals) return null;
    return {
        days: o.days ?? 30, totals: o.totals,
        perModel: arr(o.perModel), perDay: arr(o.perDay), topUsers: arr(o.topUsers), problems: arr(o.problems),
        leaderboard: o.leaderboard && typeof o.leaderboard === 'object' ? o.leaderboard : {},
        settings: o.settings ?? { dailyTokenQuota: null, pricesConfigured: false },
    };
}

const Stat = ({ label, value, note }: { label: string; value: string; note?: string }) => (
    <div className="py-3">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">{value}</p>
        {note && <p className="text-xs text-muted-foreground mt-0.5">{note}</p>}
    </div>
);

export default function OverviewPage({ go }: { go: (page: string) => void }) {
    const [days, setDays] = useState(30);
    const [data, setData] = useState<Overview | null>(null);
    const [highlights, setHighlights] = useState<Highlight[]>([]);
    const [error, setError] = useState<string | null>(null);
    const { resolved } = useAppearance();   // re-render on theme change so token() re-reads

    const load = useCallback(async () => {
        setError(null);
        try {
            const [o, h] = await Promise.all([
                adminFetch<Overview>(`overview?days=${days}`),
                adminFetch<{ items: Highlight[] }>(`highlights?days=${Math.min(days, 30)}`).catch(() => ({ items: [] })),
            ]);
            const overview = normaliseOverview(o);
            if (!overview) throw new Error('The admin service sent an unexpected answer.');
            setData(overview);
            setHighlights(arr(h?.items));
        } catch (err) {
            setError((err as Error).message);
        }
    }, [days]);
    useEffect(() => { load(); }, [load]);

    const t = data?.totals;
    return (
        <>
            <PageTitle title="Overview" intro="How much the assistant is used and how good its ABAP answers are."
                actions={<>
                    <label className="text-xs text-muted-foreground" htmlFor="days">Period</label>
                    <select id="days" value={days} onChange={e => setDays(Number(e.target.value))}
                        className="h-9 rounded-md border border-input bg-background px-2 text-sm">
                        <option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option>
                    </select>
                    <button onClick={load} className="rounded-md border border-border p-2 text-muted-foreground hover:text-foreground" aria-label="Reload">
                        <RefreshCw className="w-4 h-4" />
                    </button>
                </>} />

            {error && <Notice tone="critical">{error}</Notice>}
            {!data && !error && <p className="text-sm text-muted-foreground">Loading…</p>}

            {highlights.length > 0 && (
                <div className="grid gap-2 md:grid-cols-2 mb-8">
                    {highlights.map((h, i) => (
                        <Notice key={i} tone={h.tone}
                            action={h.link ? <button onClick={() => go(h.link!)} className="text-xs text-primary hover:underline shrink-0">Open</button> : undefined}>
                            {h.text}
                        </Notice>
                    ))}
                </div>
            )}

            {data && t && (
                <div className="space-y-10">
                    <section aria-labelledby="usage">
                        <h2 id="usage" className="text-lg font-semibold">Usage</h2>
                        <div className="grid grid-cols-2 md:grid-cols-5 gap-x-8 border-b border-border">
                            <Stat label="Answers" value={nf.format(t.requests)} note={`${t.activeUsers} of ${t.registeredUsers} users active`} />
                            <Stat label="Tokens (estimated)" value={nf.format(t.tokens)} note={t.estCost !== null ? `about ${t.estCost} in configured prices` : 'set prices in Settings for cost'} />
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
                                    {data.perModel.length === 0 && <tr><td colSpan={10} className="py-4 text-muted-foreground">No answers in this period.</td></tr>}
                                </tbody>
                            </table>
                        </div>
                    </section>

                    <div className="grid md:grid-cols-2 gap-10">
                        <section aria-labelledby="top-users">
                            <div className="flex items-center justify-between mb-3">
                                <h2 id="top-users" className="text-lg font-semibold">Top users</h2>
                                <button onClick={() => go('users')} className="text-xs text-primary hover:underline">All users</button>
                            </div>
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
                            <div className="flex items-center justify-between mb-3">
                                <h2 id="problems" className="text-lg font-semibold">Recent problems</h2>
                                <button onClick={() => go('activity')} className="text-xs text-primary hover:underline">All activity</button>
                            </div>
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
                    <p className="text-xs text-muted-foreground">Tokens are estimated from text length.</p>
                </div>
            )}
        </>
    );
}
