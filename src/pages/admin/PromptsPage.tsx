import { useCallback, useEffect, useMemo, useState } from 'react';
import { diffLines } from 'diff';
import { FlaskConical, GitCompare, RotateCcw, Save, Send } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { SLASH_COMMANDS } from '@/lib/commands';
import { adminFetch, modelName, send, when, type PromptsAnswer, type PromptVersion } from './adminApi';
import { btn, Field, inputCls, Notice, PageTitle } from './ui';

/**
 * Every prompt the assistant uses, editable with versions. Publishing makes a version live
 * within a minute; going back to the built-in text or to any older version is one click.
 */
interface Entry { name: string; label: string; group: string; hint: string; testable: boolean; inherits?: string; cmd?: string }

function catalogue(models: string[]): Entry[] {
    const sys: Entry[] = [];
    for (const kind of ['abap', 'general'] as const) {
        const label = kind === 'abap' ? 'ABAP answers' : 'General answers';
        sys.push({ name: kind, label, group: 'System prompts', testable: true,
            hint: kind === 'abap' ? 'Instructions for every ABAP question, for all models.' : 'Instructions for non-ABAP questions, for all models.' });
        for (const m of models.filter(x => x !== 'perplexity')) {
            sys.push({ name: `${kind}@${m}`, label: `${label}: ${modelName(m)} only`, group: 'System prompts', testable: true, inherits: kind,
                hint: `Optional. Only ${modelName(m)} uses it; without it, ${modelName(m)} uses "${label}".` });
        }
    }
    return [
        ...sys,
        { name: 'planner', label: 'Spec planner', group: 'Other', testable: false, hint: 'Turns a functional spec into the list of objects in the spec wizard.' },
        ...SLASH_COMMANDS.map(c => ({ name: `cmd:${c.cmd}`, label: c.label, cmd: c.cmd, group: 'Slash commands', testable: false,
            hint: 'The text put into the message box when a user picks this command.' })),
    ];
}

function Diff({ before, after }: { before: string; after: string }) {
    const parts = useMemo(() => diffLines(before, after), [before, after]);
    const changed = parts.some(p => p.added || p.removed);
    if (!changed) return <p className="text-sm text-muted-foreground">No differences.</p>;
    return (
        <pre className="max-h-[28rem] overflow-auto rounded-md border border-border bg-code p-3 text-xs leading-5 whitespace-pre-wrap font-mono">
            {parts.map((p, i) => (
                <span key={i} className={p.added ? 'block bg-pass/15 text-foreground' : p.removed ? 'block bg-fail/15 text-muted-foreground line-through decoration-fail/60' : 'block text-muted-foreground'}>
                    {p.value.replace(/\n$/, '').split('\n').map(l => `${p.added ? '+ ' : p.removed ? '- ' : '  '}${l}`).join('\n')}
                </span>
            ))}
        </pre>
    );
}

export default function PromptsPage({ go }: { go: (page: string) => void }) {
    const { toast } = useToast();
    const [data, setData] = useState<PromptsAnswer | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [current, setCurrent] = useState('abap');
    const [liveText, setLiveText] = useState<Record<string, string>>({});
    const [text, setText] = useState('');
    const [note, setNote] = useState('');
    const [compare, setCompare] = useState(false);
    const [busy, setBusy] = useState(false);

    const load = useCallback(async () => {
        try {
            const d = await adminFetch<PromptsAnswer>('prompts');
            setData(d); setError(null);
            const texts: Record<string, string> = {};
            await Promise.all(Object.entries(d.live || {}).map(async ([n, id]) => {
                try { texts[n] = (await adminFetch<{ text: string }>(`prompts/version/${id}`)).text; } catch { /* keep built-in */ }
            }));
            setLiveText(texts);
            return { d, texts };
        } catch (err) { setError((err as Error).message); return null; }
    }, []);

    const entries = useMemo(() => catalogue(data?.models ?? ['claude', 'gpt4o', 'gemini']), [data]);
    const entry = entries.find(e => e.name === current) ?? entries[0];

    /** What the assistant uses right now for a prompt name. */
    const effective = useCallback((name: string, texts = liveText, d = data): string => {
        if (texts[name]) return texts[name];
        const e = entries.find(x => x.name === name);
        if (e?.inherits) return effective(e.inherits, texts, d);
        if (name.startsWith('cmd:')) return SLASH_COMMANDS.find(c => `cmd:${c.cmd}` === name)?.template ?? '';
        return d?.builtIn?.[name] ?? '';
    }, [liveText, data, entries]);

    useEffect(() => { load().then(r => { if (r) setText(effective('abap', r.texts, r.d)); }); }, [load]); // eslint-disable-line react-hooks/exhaustive-deps

    const choose = (name: string) => { setCurrent(name); setText(effective(name)); setNote(''); setCompare(false); };
    const versions = (data?.versions ?? []).filter(v => v.name === current);
    const liveId = data?.live?.[current] ?? null;
    const liveNow = effective(current);
    const dirty = text !== liveNow;

    const save = async (publish: boolean) => {
        setBusy(true);
        try {
            await send('prompts', 'POST', { name: current, text, note, publish });
            toast({ title: publish ? 'Published. Users get it within a minute.' : 'Saved as a draft version' });
            setNote(''); await load();
        } catch (err) { toast({ title: 'Not saved', description: (err as Error).message, variant: 'destructive' }); }
        finally { setBusy(false); }
    };
    const publishVersion = async (v: PromptVersion | null) => {
        setBusy(true);
        try {
            await send('prompts/publish', 'POST', { name: current, versionId: v?.id ?? null });
            toast({ title: v ? `Version of ${when(v.at)} is live` : 'Back to the built-in text' });
            const r = await load();
            if (r) setText(v ? (await adminFetch<{ text: string }>(`prompts/version/${v.id}`)).text : effective(current, r.texts, r.d));
        } catch (err) { toast({ title: 'Not published', description: (err as Error).message, variant: 'destructive' }); }
        finally { setBusy(false); }
    };
    const loadVersion = async (v: PromptVersion) => {
        try { setText((await adminFetch<{ text: string }>(`prompts/version/${v.id}`)).text); setCompare(true); }
        catch (err) { toast({ title: 'Could not open the version', description: (err as Error).message, variant: 'destructive' }); }
    };
    const tryDraft = async () => {
        setBusy(true);
        try {
            await send('prompts/try', 'POST', { name: current, text });
            toast({ title: 'Test-set run started with this draft', description: 'Results appear on the Test set page next to the live prompt.' });
            go('testset');
        } catch (err) { toast({ title: 'Could not start', description: (err as Error).message, variant: 'destructive' }); }
        finally { setBusy(false); }
    };

    const groups = [...new Set(entries.map(e => e.group))];

    return (
        <>
            <PageTitle title="Prompts" intro="The instructions the assistant follows. Save drafts, compare them with what's live, try them on the test set, then publish. Every version is kept, so you can go back at any time." />
            {error && <Notice tone="critical">{error}</Notice>}
            {!data && !error && <p className="text-sm text-muted-foreground">Loading…</p>}
            {data && (
                <div className="grid gap-6 lg:grid-cols-[17rem_1fr]">
                    <nav aria-label="Prompts" className="space-y-5">
                        {groups.map(g => (
                            <div key={g}>
                                <p className="mb-1.5 text-xs font-medium text-muted-foreground">{g}</p>
                                <ul className="space-y-0.5">
                                    {entries.filter(e => e.group === g).map(e => {
                                        const live = !!data.live?.[e.name];
                                        return (
                                            <li key={e.name}>
                                                <button onClick={() => choose(e.name)} aria-current={current === e.name ? 'true' : undefined}
                                                    className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-sm ${current === e.name ? 'bg-primary/10 text-foreground' : 'text-muted-foreground hover:text-foreground hover:bg-muted/40'}`}>
                                                    <span className="truncate">{e.cmd && <span className="font-mono text-xs text-primary mr-1.5">{e.cmd}</span>}{e.label}</span>
                                                    <span className={`shrink-0 text-[11px] ${live ? 'text-primary' : 'text-muted-foreground/70'}`}>{live ? 'Edited' : e.inherits ? 'Inherits' : 'Built-in'}</span>
                                                </button>
                                            </li>
                                        );
                                    })}
                                </ul>
                            </div>
                        ))}
                    </nav>

                    <div className="min-w-0 space-y-4">
                        <div>
                            <h2 className="text-lg font-semibold">{entry.cmd && <span className="font-mono mr-2">{entry.cmd}</span>}{entry.label}</h2>
                            <p className="text-sm text-muted-foreground">{entry.hint}</p>
                            <p className="mt-1 text-xs text-muted-foreground">
                                Live now: {liveId ? `version of ${when(versions.find(v => v.id === liveId)?.at)}` : entry.inherits ? `inherits "${entries.find(e => e.name === entry.inherits)?.label}"` : 'built-in text'}
                            </p>
                        </div>

                        <div className="flex flex-wrap gap-1" role="tablist" aria-label="View">
                            <button role="tab" aria-selected={!compare} onClick={() => setCompare(false)} className={`h-8 rounded-md px-3 text-xs border ${!compare ? 'border-primary bg-primary/10' : 'border-border text-muted-foreground'}`}>Edit</button>
                            <button role="tab" aria-selected={compare} onClick={() => setCompare(true)} className={`h-8 rounded-md px-3 text-xs border inline-flex items-center gap-1 ${compare ? 'border-primary bg-primary/10' : 'border-border text-muted-foreground'}`}>
                                <GitCompare className="w-3.5 h-3.5" /> Compare with live {dirty && <span className="h-1.5 w-1.5 rounded-full bg-primary" aria-label="has changes" />}
                            </button>
                        </div>

                        {compare ? <Diff before={liveNow} after={text} /> : (
                            <textarea value={text} onChange={e => setText(e.target.value)} aria-label={`${entry.label} text`} spellCheck={false}
                                className="h-[28rem] w-full resize-y rounded-md border border-input bg-code p-3 font-mono text-xs leading-5 text-foreground" />
                        )}
                        <p className="text-xs text-muted-foreground tabular-nums">{text.length.toLocaleString('en')} characters</p>

                        <div className="flex flex-wrap items-end gap-2">
                            <div className="w-full sm:w-72">
                                <Field label="Note for this version" htmlFor="prompt-note">
                                    <input id="prompt-note" value={note} onChange={e => setNote(e.target.value)} maxLength={500} placeholder="What changed and why" className={inputCls} />
                                </Field>
                            </div>
                            <button className={btn.secondary} disabled={busy || !dirty} onClick={() => save(false)}><Save className="w-4 h-4" /> Save draft</button>
                            {entry.testable && <button className={btn.secondary} disabled={busy || !dirty} onClick={tryDraft}><FlaskConical className="w-4 h-4" /> Try on test set</button>}
                            <button className={btn.primary} disabled={busy || !dirty} onClick={() => save(true)}><Send className="w-4 h-4" /> Publish</button>
                            {(liveId || dirty) && (
                                <button className={btn.ghost} disabled={busy} onClick={() => (liveId ? publishVersion(null) : setText(liveNow))}>
                                    <RotateCcw className="w-3.5 h-3.5" /> {liveId ? (entry.inherits ? 'Remove (inherit again)' : 'Back to built-in') : 'Discard changes'}
                                </button>
                            )}
                        </div>

                        <section aria-labelledby="versions-h" className="pt-2">
                            <h3 id="versions-h" className="text-sm font-semibold mb-2">Versions</h3>
                            {versions.length === 0 ? <p className="text-sm text-muted-foreground">No saved versions yet. The built-in text is used.</p> : (
                                <ul className="divide-y divide-border/60 rounded-md border border-border text-sm">
                                    {versions.map(v => (
                                        <li key={v.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                                            <span className="tabular-nums">{when(v.at)}</span>
                                            {v.id === liveId && <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[11px] text-primary">Live</span>}
                                            <span className="text-muted-foreground truncate min-w-0 flex-1">{v.note || 'No note'}{v.actor ? `, ${v.actor}` : ''}</span>
                                            <button className={btn.ghost} onClick={() => loadVersion(v)}>Open and compare</button>
                                            {v.id !== liveId && <button className={btn.ghost} disabled={busy} onClick={() => publishVersion(v)}>Make live</button>}
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </section>
                    </div>
                </div>
            )}
        </>
    );
}
