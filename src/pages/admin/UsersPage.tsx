import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from 'recharts';
import { Ban, LogOut, RefreshCw, RotateCcw, ShieldCheck, Unlock, X } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { useAppearance } from '@/lib/appearance';
import DataTable, { type Column, type Filter } from './DataTable';
import {
    ACTION_LABEL, adminFetch, ago, BAR, day, limitText, modelName, nf, pct, send, token, when,
    type Plan, type UserDetail, type UserRow, type UsersAnswer,
} from './adminApi';
import { btn, Field, inputCls, Notice, PageTitle, StatusText, UserName, Usage } from './ui';

/** Where a user's limits come from, in words. */
function sourceText(u: UserRow) {
    const s = u.limits.source;
    const base = s === 'user' ? 'Personal' : s.startsWith('plan:') ? `Plan ${s.slice(5)}` : 'Default';
    return u.limits.until && s !== 'default' ? `${base} until ${new Date(u.limits.until).toLocaleDateString([], { day: 'numeric', month: 'short' })}` : base;
}

// ── Limits form (one user or many) ────────────────────────────────────────
interface LimitsValue { plan: string; maxChats: string; maxMessages: string; until: string }
const fromNumber = (n: number | null) => (n === null || n === undefined ? '' : n === 0 ? 'unlimited' : String(n));
const toBody = (v: LimitsValue) => ({
    plan: v.plan || null,
    maxChats: v.maxChats === '' ? null : v.maxChats,
    maxMessages: v.maxMessages === '' ? null : v.maxMessages,
    limitsUntil: v.until ? new Date(`${v.until}T23:59:59`).toISOString() : null,
});

function LimitInput({ id, label, value, onChange, fallback }: { id: string; label: string; value: string; onChange: (v: string) => void; fallback: number }) {
    const unlimited = value === 'unlimited';
    return (
        <Field label={label} htmlFor={id} hint={value === '' ? `Empty uses the plan or default (${limitText(fallback)}).` : undefined}>
            <div className="flex items-center gap-3">
                <input id={id} type="number" min={1} max={100000} inputMode="numeric" disabled={unlimited}
                    value={unlimited ? '' : value} placeholder={unlimited ? 'Unlimited' : `Default (${limitText(fallback)})`}
                    onChange={e => onChange(e.target.value)} className={`${inputCls} w-36`} />
                <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <input type="checkbox" className="accent-primary" checked={unlimited} onChange={e => onChange(e.target.checked ? 'unlimited' : '')} /> Unlimited
                </label>
            </div>
        </Field>
    );
}

function LimitsForm({ value, onChange, plans, defaults }: { value: LimitsValue; onChange: (v: LimitsValue) => void; plans: Plan[]; defaults: { maxChats: number; maxMessages: number } }) {
    const plan = plans.find(p => p.name === value.plan);
    const fb = { maxChats: plan?.maxChats ?? defaults.maxChats, maxMessages: plan?.maxMessages ?? defaults.maxMessages };
    const today = new Date().toISOString().slice(0, 10);
    return (
        <div className="space-y-4">
            <Field label="Plan" htmlFor="lim-plan" hint={plans.length ? undefined : 'Create plans in Settings to give several users the same limits.'}>
                <select id="lim-plan" value={value.plan} onChange={e => onChange({ ...value, plan: e.target.value })} className={`${inputCls} w-60`}>
                    <option value="">No plan (default: {limitText(defaults.maxChats)} chats, {limitText(defaults.maxMessages)} messages)</option>
                    {plans.map(p => <option key={p.name} value={p.name}>{p.name} ({limitText(p.maxChats ?? defaults.maxChats)} chats, {limitText(p.maxMessages ?? defaults.maxMessages)} messages)</option>)}
                </select>
            </Field>
            <LimitInput id="lim-chats" label="Chats" value={value.maxChats} onChange={v => onChange({ ...value, maxChats: v })} fallback={fb.maxChats} />
            <LimitInput id="lim-msgs" label="Messages per chat" value={value.maxMessages} onChange={v => onChange({ ...value, maxMessages: v })} fallback={fb.maxMessages} />
            <Field label="Until (optional)" htmlFor="lim-until" hint="For a temporary boost. After this day the user goes back to the default limits.">
                <div className="flex items-center gap-2">
                    <input id="lim-until" type="date" min={today} value={value.until} onChange={e => onChange({ ...value, until: e.target.value })} className={`${inputCls} w-44`} />
                    {value.until && <button type="button" onClick={() => onChange({ ...value, until: '' })} className={`${btn.ghost} whitespace-nowrap`}>No end date</button>}
                </div>
            </Field>
        </div>
    );
}

// ── Detail panel ─────────────────────────────────────────────────────────
function UserPanel({ user, plans, defaults, onClose, onChanged }: {
    user: UserRow; plans: Plan[]; defaults: { maxChats: number; maxMessages: number }; onClose: () => void; onChanged: () => void;
}) {
    const { toast } = useToast();
    const { resolved } = useAppearance();
    const [detail, setDetail] = useState<UserDetail | null>(null);
    const [form, setForm] = useState<LimitsValue>(() => ({
        plan: user.own.plan || '', maxChats: fromNumber(user.own.maxChats), maxMessages: fromNumber(user.own.maxMessages),
        until: user.own.limitsUntil ? user.own.limitsUntil.slice(0, 10) : '',
    }));
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);

    useEffect(() => { adminFetch<UserDetail>(`users/${user.id}`).then(setDetail).catch(() => setDetail(null)); }, [user.id]);

    const act = async (label: string, run: () => Promise<unknown>) => {
        setBusy(true);
        try { await run(); toast({ title: label }); onChanged(); }
        catch (err) { toast({ title: 'Not saved', description: (err as Error).message, variant: 'destructive' }); }
        finally { setBusy(false); }
    };
    const active30 = detail?.perDay.filter(d => d.requests).length ?? 0;

    return (
        <SheetContent className="w-full sm:max-w-lg overflow-y-auto">
            <SheetHeader className="text-left">
                <SheetTitle className="break-all">{user.username}</SheetTitle>
                <SheetDescription asChild>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                        <StatusText status={user.status} />
                        <span>Joined {day(user.joined)}</span>
                        <span>Last active {ago(user.lastActive)}</span>
                    </div>
                </SheetDescription>
            </SheetHeader>

            <div className="mt-5 space-y-7 text-sm">
                {user.status === 'blocked' && <Notice tone="critical">Blocked{user.blockedNote ? `: ${user.blockedNote}` : '.'} They can't sign in or send messages.</Notice>}
                {user.status === 'locked' && <Notice tone="warning">Locked after too many wrong passwords until {when(user.lockedUntil)}.</Notice>}

                <section aria-label="Activity">
                    <div className="grid grid-cols-4 gap-3">
                        {[
                            ['Chats', `${user.chats} / ${limitText(user.limits.maxChats)}`],
                            ['Today', `${user.requestsToday} answers`],
                            ['30 days', `${nf.format(user.tokens30)} tokens`],
                            ['ABAP clean', detail ? pct(detail.checks.clean, detail.checks.abapAnswers) : '…'],
                        ].map(([k, v]) => (
                            <div key={k}><p className="text-xs text-muted-foreground">{k}</p><p className="mt-0.5 font-medium tabular-nums">{v}</p></div>
                        ))}
                    </div>
                    <div className="mt-3 h-20" role="img" aria-label={`Answers per day: active on ${active30} of the last 30 days`}>
                        {detail && (
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={detail.perDay} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
                                    <XAxis dataKey="day" hide />
                                    <Tooltip cursor={{ fill: token('--muted') }}
                                        contentStyle={{ background: 'hsl(var(--popover))', border: '1px solid hsl(var(--border))', borderRadius: 6, fontSize: 12 }}
                                        labelStyle={{ color: 'hsl(var(--foreground))' }} itemStyle={{ color: 'hsl(var(--foreground))' }}
                                        formatter={(v: number) => [`${v} answers`, '']} />
                                    <Bar dataKey="requests" fill={BAR[resolved]} radius={[2, 2, 0, 0]} />
                                </BarChart>
                            </ResponsiveContainer>
                        )}
                    </div>
                    {detail && detail.models.length > 0 && (
                        <p className="mt-2 text-xs text-muted-foreground">
                            Models used: {detail.models.map(m => `${modelName(m.modelId)} ${m.requests}`).join(', ')}
                        </p>
                    )}
                </section>

                <section aria-labelledby="limits-h" className="space-y-4">
                    <h3 id="limits-h" className="font-semibold">Limits</h3>
                    <p className="text-xs text-muted-foreground -mt-2">Now: {limitText(user.limits.maxChats)} chats, {limitText(user.limits.maxMessages)} messages per chat ({sourceText(user)}).</p>
                    <LimitsForm value={form} onChange={setForm} plans={plans} defaults={defaults} />
                    <div className="flex gap-2">
                        <button disabled={busy} className={btn.primary} onClick={() => act('Limits saved', () => send(`users/${user.id}`, 'PATCH', toBody(form)))}>Save limits</button>
                        <button disabled={busy} className={btn.secondary}
                            onClick={() => { const empty = { plan: '', maxChats: '', maxMessages: '', until: '' }; setForm(empty); act('Back to the default limits', () => send(`users/${user.id}`, 'PATCH', toBody(empty))); }}>
                            <RotateCcw className="w-3.5 h-3.5" /> Back to default
                        </button>
                    </div>
                </section>

                <section aria-labelledby="access-h" className="space-y-3">
                    <h3 id="access-h" className="font-semibold">Access</h3>
                    {user.status === 'blocked' ? (
                        <button disabled={busy} className={btn.secondary} onClick={() => act('Unblocked', () => send(`users/${user.id}`, 'PATCH', { blocked: false }))}>
                            <ShieldCheck className="w-4 h-4" /> Unblock
                        </button>
                    ) : (
                        <div className="flex flex-wrap items-end gap-2">
                            <Field label="Reason (shown to admins only)" htmlFor="block-note">
                                <input id="block-note" value={note} onChange={e => setNote(e.target.value)} maxLength={255} placeholder="e.g. left the project" className={`${inputCls} w-64`} />
                            </Field>
                            <button disabled={busy} className={btn.danger} onClick={() => act('Blocked', () => send(`users/${user.id}`, 'PATCH', { blocked: true, blockedNote: note }))}>
                                <Ban className="w-4 h-4" /> Block
                            </button>
                        </div>
                    )}
                    <div className="flex flex-wrap gap-2">
                        {user.status === 'locked' && (
                            <button disabled={busy} className={btn.secondary} onClick={() => act('Unlocked', () => send(`users/${user.id}`, 'PATCH', { unlock: true }))}>
                                <Unlock className="w-4 h-4" /> Unlock now
                            </button>
                        )}
                        <button disabled={busy} className={btn.secondary} onClick={() => act('Signed out everywhere', () => send(`users/${user.id}/signout`, 'POST'))}>
                            <LogOut className="w-4 h-4" /> Sign out everywhere
                        </button>
                    </div>
                    <p className="text-xs text-muted-foreground">Blocking also signs them out. It takes effect within a minute.</p>
                </section>

                <section aria-labelledby="chats-h">
                    <h3 id="chats-h" className="font-semibold mb-1">Chats</h3>
                    <p className="text-xs text-muted-foreground mb-2">Counts only. What users write is not shown here.</p>
                    {!detail ? <p className="text-muted-foreground">Loading…</p> : detail.chats.length === 0 ? <p className="text-muted-foreground">No chats.</p> : (
                        <table className="w-full text-xs tabular-nums">
                            <thead className="text-muted-foreground"><tr className="text-left"><th className="font-normal py-1">Started</th><th className="font-normal">Last used</th><th className="font-normal">Model</th><th className="font-normal text-right">Messages</th></tr></thead>
                            <tbody>
                                {detail.chats.map((c, i) => (
                                    <tr key={i} className="border-t border-border/60">
                                        <td className="py-1.5">{day(c.started)}</td><td>{ago(c.lastUsed)}</td><td>{c.model ? modelName(c.model) : '–'}</td>
                                        <td className="text-right"><Usage used={c.messages} max={user.limits.maxMessages} /></td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </section>

                {detail && detail.history.length > 0 && (
                    <section aria-labelledby="hist-h">
                        <h3 id="hist-h" className="font-semibold mb-2">Admin changes</h3>
                        <ul className="space-y-1.5 text-xs">
                            {detail.history.map((h, i) => (
                                <li key={i} className="flex justify-between gap-3">
                                    <span>{ACTION_LABEL[h.action] || h.action} <span className="text-muted-foreground">by {h.actor}</span></span>
                                    <span className="text-muted-foreground shrink-0">{when(h.at)}</span>
                                </li>
                            ))}
                        </ul>
                    </section>
                )}
            </div>
            <button onClick={onClose} className="sr-only">Close</button>
        </SheetContent>
    );
}

// ── Page ─────────────────────────────────────────────────────────────────
export default function UsersPage({ initialFilter }: { initialFilter?: string }) {
    const { toast } = useToast();
    const [data, setData] = useState<UsersAnswer | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [openId, setOpenId] = useState<string | null>(null);
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [bulk, setBulk] = useState<null | 'limits' | 'block'>(null);
    const [bulkForm, setBulkForm] = useState<LimitsValue>({ plan: '', maxChats: '', maxMessages: '', until: '' });
    const [bulkNote, setBulkNote] = useState('');
    const [busy, setBusy] = useState(false);

    const load = useCallback(async () => {
        try { setData(await adminFetch<UsersAnswer>('users')); setError(null); }
        catch (err) { setError((err as Error).message); }
    }, []);
    useEffect(() => { load(); }, [load]);

    const users = useMemo(() => data?.users ?? [], [data]);
    const open = users.find(u => u.id === openId) || null;
    const plans = data?.plans ?? [];
    const defaults = data?.defaults ?? { maxChats: 10, maxMessages: 20 };

    const runBulk = async (action: string, body: object = {}) => {
        setBusy(true);
        try {
            const r = await send<{ count: number }>('users/bulk', 'POST', { ids: [...selected], action, ...body });
            toast({ title: `${r.count} user${r.count === 1 ? '' : 's'} updated` });
            setBulk(null); setSelected(new Set()); load();
        } catch (err) { toast({ title: 'Not saved', description: (err as Error).message, variant: 'destructive' }); }
        finally { setBusy(false); }
    };

    const columns: Column<UserRow>[] = [
        { key: 'user', label: 'User', value: u => u.username, render: u => <UserName email={u.username} strong /> },
        { key: 'status', label: 'Status', value: u => u.status, render: u => <StatusText status={u.status} /> },
        { key: 'chats', label: 'Chats', align: 'right', value: u => u.chats, render: u => <Usage used={u.chats} max={u.limits.maxChats} /> },
        { key: 'fullest', label: 'Fullest chat', align: 'right', optional: true, value: u => u.fullestChat, render: u => <Usage used={u.fullestChat} max={u.limits.maxMessages} /> },
        { key: 'limits', label: 'Limits', value: u => sourceText(u), render: u => <span className={`whitespace-nowrap ${u.limits.source === 'default' ? 'text-muted-foreground' : 'text-foreground'}`}>{sourceText(u)}</span> },
        { key: 'today', label: 'Today', align: 'right', value: u => u.requestsToday },
        { key: 'tokens30', label: 'Tokens, 30 days', align: 'right', optional: true, value: u => u.tokens30, render: u => nf.format(u.tokens30) },
        { key: 'last', label: 'Last active', value: u => u.lastActive || '', render: u => <span className="text-muted-foreground whitespace-nowrap">{ago(u.lastActive)}</span> },
    ];
    const filters: Filter<UserRow>[] = [
        { id: 'active', label: 'Active', test: u => u.status === 'active' },
        { id: 'at-limit', label: 'At chat limit', test: u => u.atChatLimit },
        { id: 'personal', label: 'Own limits or plan', test: u => u.limits.source !== 'default' },
        { id: 'blocked', label: 'Blocked', test: u => u.status === 'blocked' },
        { id: 'locked', label: 'Locked', test: u => u.status === 'locked' },
        { id: 'idle', label: 'Inactive 30 days', test: u => !u.lastActive || Date.now() - new Date(u.lastActive).getTime() > 30 * 86_400_000 },
    ];

    return (
        <>
            <PageTitle title="Users" intro={`Everyone who has signed up. Default limits: ${limitText(defaults.maxChats)} chats, ${limitText(defaults.maxMessages)} messages per chat. Click a user to change their limits or block them.`}
                actions={<button onClick={load} className="rounded-md border border-border p-2 text-muted-foreground hover:text-foreground" aria-label="Reload"><RefreshCw className="w-4 h-4" /></button>} />
            {error && <Notice tone="critical">{error}</Notice>}
            {!data && !error && <p className="text-sm text-muted-foreground">Loading…</p>}

            {selected.size > 0 && (
                <div className="sticky top-16 short:top-12 z-10 mb-3 flex flex-wrap items-center gap-2 rounded-md border border-primary/40 bg-card px-3 py-2 shadow-sm" role="region" aria-label="Bulk actions">
                    <span className="text-sm font-medium tabular-nums mr-2">{selected.size} selected</span>
                    <button className={btn.secondary} onClick={() => setBulk('limits')}>Set limits or plan</button>
                    <button className={btn.secondary} disabled={busy} onClick={() => runBulk('reset')}><RotateCcw className="w-3.5 h-3.5" /> Back to default</button>
                    <button className={btn.danger} onClick={() => setBulk('block')}><Ban className="w-3.5 h-3.5" /> Block</button>
                    <button className={btn.secondary} disabled={busy} onClick={() => runBulk('unblock')}><ShieldCheck className="w-3.5 h-3.5" /> Unblock</button>
                    <button className={`${btn.ghost} ml-auto`} onClick={() => setSelected(new Set())}><X className="w-3.5 h-3.5" /> Clear</button>
                </div>
            )}

            {data && (
                <DataTable rows={users} columns={columns} rowKey={u => u.id} label="Users" csvName="users.csv"
                    filters={filters} initialFilter={initialFilter && filters.some(f => f.id === initialFilter) ? initialFilter : 'all'}
                    initialSort={{ key: 'last', dir: 'desc' }} searchPlaceholder="Search users"
                    selectable selected={selected} onSelectedChange={setSelected} onRowClick={u => setOpenId(u.id)}
                    empty="No users have signed up yet." />
            )}

            <Sheet open={!!open} onOpenChange={o => { if (!o) setOpenId(null); }}>
                {open && <UserPanel key={open.id} user={open} plans={plans} defaults={defaults} onClose={() => setOpenId(null)} onChanged={load} />}
            </Sheet>

            <Dialog open={bulk === 'limits'} onOpenChange={o => { if (!o) setBulk(null); }}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Limits for {selected.size} user{selected.size === 1 ? '' : 's'}</DialogTitle>
                        <DialogDescription>Replaces their current plan and personal limits.</DialogDescription>
                    </DialogHeader>
                    <LimitsForm value={bulkForm} onChange={setBulkForm} plans={plans} defaults={defaults} />
                    <DialogFooter>
                        <button className={btn.secondary} onClick={() => setBulk(null)}>Cancel</button>
                        <button className={btn.primary} disabled={busy} onClick={() => runBulk('limits', toBody(bulkForm))}>Apply to {selected.size}</button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
            <Dialog open={bulk === 'block'} onOpenChange={o => { if (!o) setBulk(null); }}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Block {selected.size} user{selected.size === 1 ? '' : 's'}?</DialogTitle>
                        <DialogDescription>They are signed out and can't sign in or send messages until you unblock them.</DialogDescription>
                    </DialogHeader>
                    <Field label="Reason (shown to admins only)" htmlFor="bulk-note">
                        <input id="bulk-note" value={bulkNote} onChange={e => setBulkNote(e.target.value)} maxLength={255} className={inputCls} />
                    </Field>
                    <DialogFooter>
                        <button className={btn.secondary} onClick={() => setBulk(null)}>Cancel</button>
                        <button className={btn.danger} disabled={busy} onClick={() => runBulk('block', { blockedNote: bulkNote })}><Ban className="w-4 h-4" /> Block {selected.size}</button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}
