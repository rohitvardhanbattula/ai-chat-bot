import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Plus, RotateCcw, Trash2 } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/hooks/use-toast';
import { adminFetch, limitText, modelName, send, type Plan, type Setting, type SettingsAnswer } from './adminApi';
import { btn, Field, inputCls, Notice, PageTitle } from './ui';

/** Settings that apply to everyone. Saved values win over mta.yaml; "Reset" goes back to it. */

function Section({ id, title, intro, saved, onReset, children }: { id: string; title: string; intro: ReactNode; saved: boolean; onReset: () => void; children: ReactNode }) {
    return (
        <section aria-labelledby={id} className="grid gap-4 border-b border-border pb-8 lg:grid-cols-[16rem_1fr]">
            <div>
                <h2 id={id} className="font-semibold">{title}</h2>
                <p className="mt-1 text-sm text-muted-foreground">{intro}</p>
                <p className="mt-2 text-xs text-muted-foreground">
                    {saved ? 'Saved in the portal.' : 'Not changed here: uses mta.yaml or the built-in default.'}
                    {saved && <button onClick={onReset} className="ml-1 text-primary hover:underline inline-flex items-center gap-0.5"><RotateCcw className="w-3 h-3" /> Reset</button>}
                </p>
            </div>
            <div className="space-y-4 max-w-2xl">{children}</div>
        </section>
    );
}

const numOrUnlimited = (v: string) => (v === 'unlimited' ? 0 : v === '' ? null : Number(v));
const fromNum = (n: number | null | undefined) => (n === 0 ? 'unlimited' : n === null || n === undefined ? '' : String(n));

function Limit({ id, label, value, onChange, optional }: { id: string; label: string; value: string; onChange: (v: string) => void; optional?: string }) {
    const unlimited = value === 'unlimited';
    return (
        <div className="flex items-center gap-2">
            <label htmlFor={id} className="sr-only">{label}</label>
            <input id={id} type="number" min={1} inputMode="numeric" disabled={unlimited} value={unlimited ? '' : value}
                placeholder={unlimited ? 'Unlimited' : optional ?? ''} onChange={e => onChange(e.target.value)} className={`${inputCls} w-28`} />
            <label className="flex items-center gap-1 text-xs text-muted-foreground whitespace-nowrap">
                <input type="checkbox" className="accent-primary" checked={unlimited} onChange={e => onChange(e.target.checked ? 'unlimited' : '')} /> Unlimited
            </label>
        </div>
    );
}

export default function SettingsPage() {
    const { toast } = useToast();
    const [data, setData] = useState<SettingsAnswer | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    // Local form state per section
    const [def, setDef] = useState({ maxChats: '', maxMessages: '' });
    const [plans, setPlans] = useState<{ name: string; maxChats: string; maxMessages: string }[]>([]);
    const [off, setOff] = useState<string[]>([]);
    const [names, setNames] = useState<Record<string, string>>({});
    const [banner, setBanner] = useState({ text: '', tone: 'info', until: '' });
    const [maint, setMaint] = useState({ on: false, message: '' });
    const [quota, setQuota] = useState('');
    const [prices, setPrices] = useState<Record<string, string>>({});

    const s = useCallback(<T,>(key: string) => data?.settings.find(x => x.key === key) as Setting<T> | undefined, [data]);

    const load = useCallback(async () => {
        try {
            const d = await adminFetch<SettingsAnswer>('settings');
            setData(d); setError(null);
            const get = <T,>(k: string) => d.settings.find(x => x.key === k)?.value as T;
            const dl = get<{ maxChats: number; maxMessages: number }>('limits.default');
            setDef({ maxChats: fromNum(dl?.maxChats), maxMessages: fromNum(dl?.maxMessages) });
            setPlans((get<Plan[]>('limits.plans') || []).map(p => ({ name: p.name, maxChats: fromNum(p.maxChats), maxMessages: fromNum(p.maxMessages) })));
            setOff(get<string[]>('models.disabled') || []);
            setNames(get<Record<string, string>>('models.names') || {});
            const b = get<{ text: string; tone: string; until: string | null }>('app.banner') || { text: '', tone: 'info', until: null };
            setBanner({ text: b.text || '', tone: b.tone || 'info', until: b.until ? b.until.slice(0, 10) : '' });
            const m = get<{ on: boolean; message: string }>('app.maintenance') || { on: false, message: '' };
            setMaint({ on: !!m.on, message: m.message || '' });
            setQuota(String(get<number>('usage.dailyTokenQuota') ?? 0));
            const p = get<Record<string, number> | null>('usage.prices') || {};
            setPrices(Object.fromEntries(Object.entries(p).map(([k, v]) => [k, String(v)])));
        } catch (err) { setError((err as Error).message); }
    }, []);
    useEffect(() => { load(); }, [load]);

    const save = async (key: string, value: unknown, done = 'Saved') => {
        setBusy(true);
        try { await send(`settings/${key}`, 'PUT', { value }); toast({ title: done, description: 'Applies to everyone within a minute.' }); await load(); }
        catch (err) { toast({ title: 'Not saved', description: (err as Error).message, variant: 'destructive' }); }
        finally { setBusy(false); }
    };
    const reset = async (key: string) => {
        setBusy(true);
        try { await send(`settings/${key}`, 'DELETE'); toast({ title: 'Back to the default' }); await load(); }
        catch (err) { toast({ title: 'Not reset', description: (err as Error).message, variant: 'destructive' }); }
        finally { setBusy(false); }
    };

    const models = data?.models ?? [];
    const orch = (data?.orchestration || '').split(',').map(x => x.trim()).filter(Boolean);
    const saved = (k: string) => !!s(k)?.saved;

    return (
        <>
            <PageTitle title="Settings" intro="Applies to everyone and takes effect within a minute, without a redeploy. Values saved here win over mta.yaml." />
            {error && <Notice tone="critical">{error}</Notice>}
            {!data && !error && <p className="text-sm text-muted-foreground">Loading…</p>}
            {data && (
                <div className="space-y-8">
                    <Section id="s-limits" title="Default limits" saved={saved('limits.default')} onReset={() => reset('limits.default')}
                        intro="For every user without a plan or personal limits. Chats is the number of chats a user can keep at once.">
                        <div className="grid gap-4 sm:grid-cols-2">
                            <Field label="Chats per user" htmlFor="d-chats"><Limit id="d-chats" label="Chats per user" value={def.maxChats} onChange={v => setDef({ ...def, maxChats: v })} /></Field>
                            <Field label="Messages per chat" htmlFor="d-msgs"><Limit id="d-msgs" label="Messages per chat" value={def.maxMessages} onChange={v => setDef({ ...def, maxMessages: v })} /></Field>
                        </div>
                        <button className={btn.primary} disabled={busy || def.maxChats === '' || def.maxMessages === ''}
                            onClick={() => save('limits.default', { maxChats: numOrUnlimited(def.maxChats), maxMessages: numOrUnlimited(def.maxMessages) })}>Save default limits</button>
                    </Section>

                    <Section id="s-plans" title="Limit plans" saved={saved('limits.plans')} onReset={() => reset('limits.plans')}
                        intro="Named limit levels you can give to users with one click on the Users page. An empty number uses the default.">
                        {plans.length === 0 && <p className="text-sm text-muted-foreground">No plans yet.</p>}
                        {plans.length > 0 && (
                            <table className="w-full text-sm">
                                <thead className="text-xs text-muted-foreground"><tr className="text-left"><th className="font-normal pb-1">Name</th><th className="font-normal pb-1">Chats</th><th className="font-normal pb-1">Messages per chat</th><th /></tr></thead>
                                <tbody>
                                    {plans.map((p, i) => (
                                        <tr key={i}>
                                            <td className="py-1 pr-2"><input aria-label="Plan name" value={p.name} maxLength={40} onChange={e => setPlans(plans.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} className={`${inputCls} w-40`} /></td>
                                            <td className="py-1 pr-2"><Limit id={`p-c-${i}`} label="Chats" optional={`Default ${limitText(numOrUnlimited(def.maxChats))}`} value={p.maxChats} onChange={v => setPlans(plans.map((x, j) => (j === i ? { ...x, maxChats: v } : x)))} /></td>
                                            <td className="py-1 pr-2"><Limit id={`p-m-${i}`} label="Messages per chat" optional={`Default ${limitText(numOrUnlimited(def.maxMessages))}`} value={p.maxMessages} onChange={v => setPlans(plans.map((x, j) => (j === i ? { ...x, maxMessages: v } : x)))} /></td>
                                            <td><button aria-label={`Remove ${p.name || 'plan'}`} onClick={() => setPlans(plans.filter((_, j) => j !== i))} className="p-2 text-muted-foreground hover:text-fail"><Trash2 className="w-4 h-4" /></button></td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        )}
                        <div className="flex gap-2">
                            <button className={btn.secondary} onClick={() => setPlans([...plans, { name: plans.length ? `Plan ${plans.length + 1}` : 'Power', maxChats: '50', maxMessages: '100' }])}><Plus className="w-4 h-4" /> Add plan</button>
                            <button className={btn.primary} disabled={busy}
                                onClick={() => save('limits.plans', plans.map(p => ({ name: p.name.trim(), maxChats: numOrUnlimited(p.maxChats), maxMessages: numOrUnlimited(p.maxMessages) })))}>Save plans</button>
                        </div>
                        <p className="text-xs text-muted-foreground">Users keep a removed plan's name but get the default limits until you choose another plan.</p>
                    </Section>

                    <Section id="s-models" title="Models" saved={saved('models.disabled') || saved('models.names')} onReset={() => { reset('models.disabled'); reset('models.names'); }}
                        intro="Switch a model off during an outage or to control cost. Users then see it as unavailable instead of getting errors.">
                        <ul className="divide-y divide-border/60 rounded-md border border-border">
                            {models.map(m => (
                                <li key={m} className="flex items-center justify-between gap-3 px-3 py-2.5">
                                    <span className="text-sm">{modelName(m)}</span>
                                    <span className="flex items-center gap-2 text-xs text-muted-foreground">
                                        {off.includes(m) ? 'Off' : 'On'}
                                        <Switch checked={!off.includes(m)} aria-label={`${modelName(m)} on`} onCheckedChange={on => setOff(on ? off.filter(x => x !== m) : [...off, m])} />
                                    </span>
                                </li>
                            ))}
                        </ul>
                        <button className={btn.primary} disabled={busy} onClick={() => save('models.disabled', off)}>Save model switches</button>

                        <div className="pt-2 space-y-3">
                            <p className="text-sm font-medium">Exact model per slot</p>
                            <p className="text-xs text-muted-foreground">
                                Used when the slot runs through orchestration ({orch.length ? `on for: ${orch.join(', ')}` : 'currently off for every slot'}). Leave empty to keep the current one.
                            </p>
                            <div className="grid gap-3 sm:grid-cols-2">
                                {[['claude', 'Claude'], ['claudeComplex', 'Claude, complex ABAP'], ['gpt4o', 'GPT'], ['gemini', 'Gemini']].map(([k, label]) => (
                                    <Field key={k} label={label} htmlFor={`n-${k}`}>
                                        <input id={`n-${k}`} value={names[k] || ''} placeholder={data.effectiveModelNames[k] || ''} onChange={e => setNames({ ...names, [k]: e.target.value })} className={`${inputCls} font-mono text-xs`} />
                                    </Field>
                                ))}
                            </div>
                            <button className={btn.secondary} disabled={busy} onClick={() => save('models.names', names)}>Save model names</button>
                        </div>
                    </Section>

                    <Section id="s-banner" title="Announcement" saved={saved('app.banner')} onReset={() => reset('app.banner')}
                        intro="A message at the top of the chat for everyone, e.g. a new feature or planned downtime.">
                        <Field label="Message" htmlFor="b-text" hint={`${banner.text.length} / 300`}>
                            <textarea id="b-text" value={banner.text} maxLength={300} rows={2} onChange={e => setBanner({ ...banner, text: e.target.value })}
                                className="w-full rounded-md border border-input bg-background p-2.5 text-sm" placeholder="New: /rap builds a complete RAP business object." />
                        </Field>
                        <div className="flex flex-wrap gap-4">
                            <Field label="Style" htmlFor="b-tone">
                                <select id="b-tone" value={banner.tone} onChange={e => setBanner({ ...banner, tone: e.target.value })} className={`${inputCls} w-36`}>
                                    <option value="info">Information</option><option value="success">Good news</option><option value="warning">Warning</option>
                                </select>
                            </Field>
                            <Field label="Show until (optional)" htmlFor="b-until">
                                <input id="b-until" type="date" min={new Date().toISOString().slice(0, 10)} value={banner.until} onChange={e => setBanner({ ...banner, until: e.target.value })} className={`${inputCls} w-44`} />
                            </Field>
                        </div>
                        {banner.text && <Notice tone={banner.tone === 'warning' ? 'warning' : banner.tone === 'success' ? 'success' : 'info'}>{banner.text}</Notice>}
                        <div className="flex gap-2">
                            <button className={btn.primary} disabled={busy} onClick={() => save('app.banner', { ...banner, until: banner.until ? new Date(`${banner.until}T23:59:59`).toISOString() : null }, banner.text ? 'Announcement saved' : 'Announcement removed')}>
                                {banner.text ? 'Show announcement' : 'Save (no announcement)'}
                            </button>
                            {banner.text && <button className={btn.ghost} onClick={() => setBanner({ text: '', tone: 'info', until: '' })}>Clear</button>}
                        </div>
                    </Section>

                    <Section id="s-maint" title="Maintenance mode" saved={saved('app.maintenance')} onReset={() => reset('app.maintenance')}
                        intro="Pauses new requests for everyone, e.g. during a deploy. Users can still read their chats.">
                        <label className="flex items-center gap-3 text-sm">
                            <Switch checked={maint.on} onCheckedChange={on => setMaint({ ...maint, on })} aria-label="Maintenance mode" /> {maint.on ? 'On: new requests are paused' : 'Off'}
                        </label>
                        <Field label="Message for users" htmlFor="m-msg">
                            <input id="m-msg" value={maint.message} maxLength={300} onChange={e => setMaint({ ...maint, message: e.target.value })} className={inputCls}
                                placeholder="The assistant is paused for maintenance. Please try again shortly." />
                        </Field>
                        <button className={maint.on ? btn.danger : btn.primary} disabled={busy} onClick={() => save('app.maintenance', maint, maint.on ? 'Maintenance mode is on' : 'Maintenance mode is off')}>
                            {maint.on ? 'Turn on maintenance mode' : 'Save'}
                        </button>
                    </Section>

                    <Section id="s-usage" title="Cost controls" saved={saved('usage.dailyTokenQuota') || saved('usage.prices')} onReset={() => { reset('usage.dailyTokenQuota'); reset('usage.prices'); }}
                        intro="A daily token cap per user, and prices for the cost estimate on the overview.">
                        <Field label="Daily tokens per user" htmlFor="q" hint="Estimated from text length. 0 = no cap.">
                            <input id="q" type="number" min={0} step={10000} value={quota} onChange={e => setQuota(e.target.value)} className={`${inputCls} w-40`} />
                        </Field>
                        <button className={btn.secondary} disabled={busy} onClick={() => save('usage.dailyTokenQuota', Number(quota) || 0)}>Save daily cap</button>
                        <div className="grid gap-3 sm:grid-cols-3 pt-2">
                            {models.map(m => (
                                <Field key={m} label={`${modelName(m)}, per 1M tokens`} htmlFor={`pr-${m}`}>
                                    <input id={`pr-${m}`} type="number" min={0} step="0.01" value={prices[m] ?? ''} onChange={e => setPrices({ ...prices, [m]: e.target.value })} className={`${inputCls} w-32`} />
                                </Field>
                            ))}
                        </div>
                        <button className={btn.secondary} disabled={busy} onClick={() => save('usage.prices', prices)}>Save prices</button>
                    </Section>
                </div>
            )}
        </>
    );
}
