import { useCallback, useEffect, useState } from 'react';
import { Star } from 'lucide-react';
import DataTable, { type Column, type Filter } from './DataTable';
import { ACTION_LABEL, adminFetch, arr, day, KIND_LABEL, modelName, nf, when } from './adminApi';
import { Notice, PageTitle, UserName } from './ui';

/** Read-only tables: activity (one row per answer), feedback (ratings), audit log. */

function useRows<T>(path: string) {
    const [rows, setRows] = useState<T[] | null>(null);
    const [extra, setExtra] = useState<Record<string, unknown>>({});
    const [error, setError] = useState<string | null>(null);
    const load = useCallback(async () => {
        try { const r = await adminFetch<{ rows: T[] } & Record<string, unknown>>(path); setRows(arr(r?.rows)); setExtra(r); setError(null); }
        catch (err) { setError((err as Error).message); }
    }, [path]);
    useEffect(() => { load(); }, [load]);
    return { rows, extra, error };
}

const DaysSelect = ({ value, onChange, options }: { value: number; onChange: (n: number) => void; options: number[] }) => (
    <select aria-label="Period" value={value} onChange={e => onChange(Number(e.target.value))} className="h-8 rounded-md border border-input bg-background px-2 text-xs">
        {options.map(d => <option key={d} value={d}>Last {d} days</option>)}
    </select>
);

// ── Activity ─────────────────────────────────────────────────────────────
interface ActivityRow { ID: string; user: string; modelId: string; category: string; route: string; tokens: number; latencyMs: number; attempts: number; outcome: string; sapStatus: string; createdAt: string }
const OUTCOME: Record<string, string> = { clean: 'Clean first try', fixed: 'Fixed', issues: 'Issues left', 'no-abap': 'No code', general: 'General', error: 'Failed' };
const SAP: Record<string, string> = { passed: 'Compiled', failed: 'Compile errors', unavailable: 'Unavailable', skipped: 'Not connected' };

export function ActivityPage() {
    const [days, setDays] = useState(7);
    const { rows, extra, error } = useRows<ActivityRow>(`activity?days=${days}`);
    const columns: Column<ActivityRow>[] = [
        { key: 'at', label: 'When', value: r => r.createdAt, render: r => <span className="whitespace-nowrap text-muted-foreground">{when(r.createdAt)}</span> },
        { key: 'user', label: 'User', value: r => r.user, render: r => <UserName email={r.user} /> },
        { key: 'model', label: 'Model', value: r => modelName(r.modelId) },
        { key: 'kind', label: 'Kind', value: r => KIND_LABEL[r.category] || r.category, optional: true, className: 'whitespace-nowrap' },
        { key: 'screen', label: 'Screen', optional: true, value: r => (r.route === 'stream-compare' ? 'Comparison' : r.route === 'eval' ? 'Test set' : 'Chat') },
        { key: 'outcome', label: 'Result', value: r => OUTCOME[r.outcome] || r.outcome, render: r => <span className={`whitespace-nowrap ${r.outcome === 'error' ? 'text-fail' : r.outcome === 'issues' ? 'text-unverified' : ''}`}>{OUTCOME[r.outcome] || r.outcome}</span> },
        { key: 'sap', label: 'SAP check', optional: true, className: 'whitespace-nowrap', value: r => SAP[r.sapStatus] || r.sapStatus || '–' },
        { key: 'attempts', label: 'Attempts', align: 'right', value: r => r.attempts },
        { key: 'tokens', label: 'Tokens', align: 'right', value: r => r.tokens, render: r => nf.format(r.tokens) },
        { key: 'time', label: 'Time', align: 'right', className: 'whitespace-nowrap', value: r => r.latencyMs, render: r => `${((r.latencyMs || 0) / 1000).toFixed(1)} s` },
    ];
    const filters: Filter<ActivityRow>[] = [
        { id: 'problems', label: 'Problems', test: r => r.outcome === 'error' || r.outcome === 'issues' },
        { id: 'abap', label: 'ABAP', test: r => ['clean', 'fixed', 'issues'].includes(r.outcome) },
        { id: 'compiled', label: 'Compiled on SAP', test: r => r.sapStatus === 'passed' },
        { id: 'users', label: 'Users only', test: r => r.route !== 'eval' },
    ];
    return (
        <>
            <PageTitle title="Activity" intro="One row per answer: who, which model, how the checks went, tokens and time. What users wrote is not shown." />
            {error && <Notice tone="critical">{error}</Notice>}
            {extra.capped === true && <div className="mb-3"><Notice>Showing the newest 5,000 answers. Choose a shorter period to see all of them.</Notice></div>}
            {!rows && !error && <p className="text-sm text-muted-foreground">Loading…</p>}
            {rows && <DataTable rows={rows} columns={columns} rowKey={r => r.ID} label="Activity" csvName={`activity-${days}d.csv`} filters={filters}
                initialSort={{ key: 'at', dir: 'desc' }} searchPlaceholder="Search user, model, result"
                toolbar={<DaysSelect value={days} onChange={setDays} options={[1, 7, 30, 90]} />} empty="No answers in this period." />}
        </>
    );
}

// ── Feedback ─────────────────────────────────────────────────────────────
interface RatingRow { ID: string; user: string; modelId: string; category: string; rating: number; createdAt: string }
export function FeedbackPage() {
    const [days, setDays] = useState(30);
    const { rows, error } = useRows<RatingRow>(`feedback?days=${days}`);
    const columns: Column<RatingRow>[] = [
        { key: 'at', label: 'When', value: r => r.createdAt, render: r => <span className="whitespace-nowrap text-muted-foreground">{when(r.createdAt)}</span> },
        { key: 'user', label: 'User', value: r => r.user, render: r => <UserName email={r.user} /> },
        { key: 'model', label: 'Model', value: r => modelName(r.modelId) },
        { key: 'kind', label: 'Kind', value: r => KIND_LABEL[r.category] || r.category },
        { key: 'rating', label: 'Rating', align: 'right', value: r => r.rating, render: r => (
            <span className="inline-flex items-center gap-1" aria-label={`${r.rating} of 5`}>
                {r.rating}<Star className={`w-3.5 h-3.5 ${r.rating <= 2 ? 'text-fail' : 'text-primary'}`} fill="currentColor" aria-hidden />
            </span>
        ) },
    ];
    const avg = rows?.length ? (rows.reduce((t, r) => t + r.rating, 0) / rows.length).toFixed(2) : null;
    return (
        <>
            <PageTitle title="Feedback" intro={`Ratings users gave to answers.${avg ? ` Average ${avg} of 5 from ${rows!.length} ratings.` : ''}`} />
            {error && <Notice tone="critical">{error}</Notice>}
            {!rows && !error && <p className="text-sm text-muted-foreground">Loading…</p>}
            {rows && <DataTable rows={rows} columns={columns} rowKey={r => r.ID} label="Feedback" csvName={`feedback-${days}d.csv`}
                filters={[{ id: 'low', label: 'Low (1–2)', test: r => r.rating <= 2 }, { id: 'high', label: 'High (4–5)', test: r => r.rating >= 4 }]}
                initialSort={{ key: 'at', dir: 'desc' }} searchPlaceholder="Search user, model"
                toolbar={<DaysSelect value={days} onChange={setDays} options={[7, 30, 90, 365]} />} empty="No ratings in this period." />}
        </>
    );
}

// ── Audit log ────────────────────────────────────────────────────────────
interface AuditRow { id: string; at: string; action: string; actor: string; details: Record<string, unknown> | null }
function describe(r: AuditRow): string {
    const d = r.details || {};
    const users = Array.isArray(d.users) ? (d.users as string[]) : [];
    const short = users.map(u => u.split('@')[0]);
    const who = short.length > 3 ? `${short.slice(0, 3).join(', ')} and ${short.length - 3} more` : short.join(', ');
    const parts: string[] = [];
    if (who) parts.push(who);
    const SETTING: Record<string, string> = { 'limits.default': 'default limits', 'limits.plans': 'limit plans', 'models.disabled': 'model switches', 'models.names': 'model names',
        'usage.dailyTokenQuota': 'daily token cap', 'usage.prices': 'prices', 'app.banner': 'announcement', 'app.maintenance': 'maintenance mode', 'eval.testset': 'test set' };
    if (d.key) parts.push(SETTING[String(d.key)] || String(d.key));
    if (d.name) parts.push(String(d.name));
    const ch = d.changes as Record<string, unknown> | undefined;
    if (ch) {
        const NAMES: Record<string, string> = { maxChats: 'chats', maxMessages: 'messages per chat', plan: 'plan', limitsUntil: 'until' };
        const bits = Object.entries(ch).filter(([k]) => NAMES[k])
            .map(([k, v]) => `${NAMES[k]} ${v === null ? 'default' : v === 0 ? 'unlimited' : k === 'limitsUntil' ? day(String(v)) : String(v)}`);
        if (bits.length) parts.push(bits.join(', '));
        if (ch.failedLogins === 0) parts.push('unlocked');
    }
    if (d.note) parts.push(`"${String(d.note).slice(0, 60)}"`);
    return parts.join('; ');
}
export function AuditPage() {
    const { rows, error } = useRows<AuditRow>('audit');
    const columns: Column<AuditRow>[] = [
        { key: 'at', label: 'When', value: r => r.at, render: r => <span className="whitespace-nowrap text-muted-foreground">{when(r.at)}</span> },
        { key: 'actor', label: 'Admin', value: r => r.actor, render: r => <UserName email={r.actor || ''} /> },
        { key: 'action', label: 'Change', className: 'whitespace-nowrap', value: r => ACTION_LABEL[r.action] || r.action },
        { key: 'details', label: 'Details', value: r => describe(r), render: r => <span className="text-muted-foreground break-words">{describe(r)}</span> },
    ];
    return (
        <>
            <PageTitle title="Audit log" intro="Every change made in the admin portal, newest first." />
            {error && <Notice tone="critical">{error}</Notice>}
            {!rows && !error && <p className="text-sm text-muted-foreground">Loading…</p>}
            {rows && <DataTable rows={rows} columns={columns} rowKey={r => r.id} label="Audit log" csvName="audit-log.csv"
                filters={[
                    { id: 'users', label: 'Users', test: r => r.action.startsWith('user') },
                    { id: 'prompts', label: 'Prompts', test: r => r.action.startsWith('prompt') },
                    { id: 'settings', label: 'Settings', test: r => r.action.startsWith('setting') || r.action.startsWith('testset') },
                ]}
                initialSort={{ key: 'at', dir: 'desc' }} searchPlaceholder="Search admin, change, user" empty="No changes yet." />}
        </>
    );
}
