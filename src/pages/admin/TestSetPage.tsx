import { useCallback, useEffect, useMemo, useState } from 'react';
import { Play, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { adminFetch, arr, modelName, send, when, type EvalRun, type EvalState, type TestItem } from './adminApi';
import { btn, Notice, PageTitle } from './ui';

/** Results of the fixed test set (incl. prompt drafts) and the editor for its prompts. */

const label = (modelId: string) => {
    const m = /^(\w+) \(draft (.+)\)$/.exec(modelId);
    return m ? `${modelName(m[1])}, draft of ${m[2]}` : modelName(modelId);
};

export default function TestSetPage() {
    const { toast } = useToast();
    const [state, setState] = useState<EvalState | null>(null);
    const [items, setItems] = useState<TestItem[] | null>(null);
    const [custom, setCustom] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [dirty, setDirty] = useState(false);

    const loadRuns = useCallback(async () => {
        const e = await adminFetch<EvalState>('eval');
        setState({ running: e?.running ?? null, testsetSize: e?.testsetSize ?? 0, runs: arr<EvalRun>(e?.runs) });
    }, []);
    const load = useCallback(async () => {
        try {
            const [, t] = await Promise.all([loadRuns(), adminFetch<{ items: TestItem[]; custom: boolean }>('testset')]);
            setItems(arr(t?.items)); setCustom(!!t?.custom); setDirty(false); setError(null);
        } catch (err) { setError((err as Error).message); }
    }, [loadRuns]);
    useEffect(() => { load(); }, [load]);

    const running = state?.running && !state.running.finishedAt ? state.running : null;
    useEffect(() => {
        if (!running) return;
        const t = setInterval(() => loadRuns().catch(() => {}), 8_000);
        return () => clearInterval(t);
    }, [running, loadRuns]);

    const runs = useMemo(() => {
        const by = new Map<string, EvalRun[]>();
        for (const r of state?.runs ?? []) { if (!by.has(r.runId)) by.set(r.runId, []); by.get(r.runId)!.push(r); }
        return [...by.values()].slice(0, 8);
    }, [state]);

    const runNow = async () => {
        setBusy(true);
        try { await send('eval/run', 'POST'); await loadRuns(); toast({ title: 'Test-set run started' }); }
        catch (err) { toast({ title: 'Could not start', description: (err as Error).message, variant: 'destructive' }); }
        finally { setBusy(false); }
    };
    const saveItems = async () => {
        setBusy(true);
        try { const r = await send<{ items: TestItem[] }>('testset', 'PUT', { items }); setItems(r.items); setCustom(true); setDirty(false); toast({ title: 'Test set saved' }); }
        catch (err) { toast({ title: 'Not saved', description: (err as Error).message, variant: 'destructive' }); }
        finally { setBusy(false); }
    };
    const resetItems = async () => {
        setBusy(true);
        try { const r = await send<{ items: TestItem[] }>('testset', 'DELETE'); setItems(r.items); setCustom(false); setDirty(false); toast({ title: 'Back to the built-in test set' }); }
        catch (err) { toast({ title: 'Not reset', description: (err as Error).message, variant: 'destructive' }); }
        finally { setBusy(false); }
    };
    const edit = (i: number, patch: Partial<TestItem>) => { setItems(xs => (xs ?? []).map((x, j) => (j === i ? { ...x, ...patch } : x))); setDirty(true); };

    return (
        <>
            <PageTitle title="Test set" intro="Fixed requests run against each model and checked like real answers (without an SAP connection). Use it after changing a prompt or a model to see whether quality went up or down."
                actions={<button onClick={runNow} disabled={!!running || busy} className={btn.primary}>
                    <Play className="w-4 h-4" /> {running ? `Running ${running.done} of ${running.total}${running.label ? ` (${running.label})` : ''}` : 'Run now'}
                </button>} />
            {error && <Notice tone="critical">{error}</Notice>}

            <section aria-labelledby="runs-h" className="space-y-3 mb-10">
                <h2 id="runs-h" className="text-lg font-semibold">Results</h2>
                {runs.length === 0 ? <p className="text-sm text-muted-foreground">No runs yet. A run takes a few minutes per model and uses model tokens.</p> : (
                    <div className="overflow-x-auto rounded-md border border-border">
                        <table className="w-full text-sm tabular-nums">
                            <thead className="bg-muted/40 text-xs text-muted-foreground text-left">
                                <tr><th className="font-normal px-3 py-2">Run</th><th className="font-normal">Model</th><th className="font-normal text-right">Clean first try</th>
                                    <th className="font-normal text-right">Fixed</th><th className="font-normal text-right">Issues left</th><th className="font-normal text-right">Errors</th><th className="font-normal text-right px-3">Avg time</th></tr>
                            </thead>
                            <tbody>
                                {runs.map(group => group.map((r, k) => (
                                    <tr key={`${r.runId}-${r.modelId}`} className={k === 0 ? 'border-t border-border' : ''}>
                                        <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">{k === 0 ? when(r.createdAt) : ''}</td>
                                        <td className={r.modelId.includes('(draft') ? 'text-primary' : ''}>{label(r.modelId)}</td>
                                        <td className="text-right">{r.clean} of {r.total}</td><td className="text-right">{r.fixed}</td>
                                        <td className="text-right">{r.issues}</td><td className="text-right">{r.errors}</td>
                                        <td className="text-right px-3">{(r.avgLatency / 1000).toFixed(1)} s</td>
                                    </tr>
                                )))}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>

            <section aria-labelledby="items-h" className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                        <h2 id="items-h" className="text-lg font-semibold">Test prompts</h2>
                        <p className="text-sm text-muted-foreground">{custom ? 'Edited in the portal.' : 'The built-in set.'} {items?.length ?? 0} prompts.</p>
                    </div>
                    <div className="flex gap-2">
                        <button className={btn.secondary} onClick={() => { setItems([...(items ?? []), { id: `t${(items?.length ?? 0) + 1}`, category: 'abap-simple', prompt: '' }]); setDirty(true); }}><Plus className="w-4 h-4" /> Add prompt</button>
                        {custom && <button className={btn.ghost} disabled={busy} onClick={resetItems}><RotateCcw className="w-3.5 h-3.5" /> Back to built-in</button>}
                        <button className={btn.primary} disabled={busy || !dirty} onClick={saveItems}>Save test set</button>
                    </div>
                </div>
                <ol className="space-y-2">
                    {(items ?? []).map((it, i) => (
                        <li key={i} className="grid gap-2 rounded-md border border-border p-3 sm:grid-cols-[8rem_9rem_1fr_auto]">
                            <input aria-label="Name" value={it.id} onChange={e => edit(i, { id: e.target.value })} className="h-8 rounded-md border border-input bg-background px-2 text-xs font-mono" />
                            <select aria-label="Kind" value={it.category} onChange={e => edit(i, { category: e.target.value })} className="h-8 rounded-md border border-input bg-background px-2 text-xs">
                                <option value="abap-simple">ABAP, simple</option><option value="abap-complex">ABAP, complex</option><option value="general">General</option>
                            </select>
                            <textarea aria-label="Prompt" value={it.prompt} rows={2} onChange={e => edit(i, { prompt: e.target.value })} className="min-h-[2rem] rounded-md border border-input bg-background p-2 text-xs" />
                            <button aria-label={`Remove ${it.id}`} onClick={() => { setItems((items ?? []).filter((_, j) => j !== i)); setDirty(true); }} className="self-start p-1.5 text-muted-foreground hover:text-fail"><Trash2 className="w-4 h-4" /></button>
                        </li>
                    ))}
                </ol>
            </section>
        </>
    );
}
