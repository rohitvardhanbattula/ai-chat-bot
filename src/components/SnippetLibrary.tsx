import { useEffect, useState } from 'react';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { vscDarkPlus } from 'react-syntax-highlighter/dist/esm/styles/prism';
import { Check, Copy, MessageSquarePlus, Trash2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { deleteSnippet, fetchSnippets, saveSnippet, type Snippet } from '@/lib/api';
import { insertIntoComposer } from '@/lib/commands';
import type { AbapObject } from '@/lib/abapObjects';

/** Save one object from the code panel to the library. */
export function SaveSnippetDialog({ object, onClose }: { object: AbapObject | null; onClose: () => void }) {
    const [title, setTitle] = useState('');
    const [note, setNote] = useState('');
    const [shared, setShared] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [saved, setSaved] = useState(false);

    useEffect(() => {
        if (object) { setTitle(object.name); setNote(''); setShared(false); setError(null); setSaved(false); }
    }, [object]);

    const save = async () => {
        if (!object) return;
        setSaving(true); setError(null);
        try {
            await saveSnippet({ title: title.trim(), objectName: object.type === 'SNIPPET' ? undefined : object.name, objectType: object.type, source: object.source, note: note.trim() || undefined, shared });
            setSaved(true);
            setTimeout(onClose, 700);
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not save.');
        } finally {
            setSaving(false);
        }
    };

    return (
        <Dialog open={!!object} onOpenChange={o => !o && onClose()}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>Save to snippet library</DialogTitle>
                    <DialogDescription>Keep this code to reuse it later. Shared snippets are visible to everyone who uses this app.</DialogDescription>
                </DialogHeader>
                <label className="block text-sm">
                    <span className="text-muted-foreground text-xs">Title</span>
                    <input value={title} onChange={e => setTitle(e.target.value)} maxLength={200}
                        className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus:border-primary" />
                </label>
                <label className="block text-sm">
                    <span className="text-muted-foreground text-xs">Note (optional)</span>
                    <textarea value={note} onChange={e => setNote(e.target.value)} maxLength={1000} rows={3}
                        placeholder="When to use it, what it assumes"
                        className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus:border-primary" />
                </label>
                <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={shared} onChange={e => setShared(e.target.checked)} className="accent-[hsl(var(--primary))]" />
                    Share with the team
                </label>
                {error && <p className="text-sm text-fail">{error}</p>}
                <DialogFooter>
                    <Button variant="outline" onClick={onClose}>Cancel</Button>
                    <Button onClick={save} disabled={saving || saved || !title.trim()}>{saved ? 'Saved' : saving ? 'Saving…' : 'Save snippet'}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

/** Browse your snippets and the team's shared ones; copy, use in chat, delete your own. */
export default function SnippetLibrary({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
    const [scope, setScope] = useState<'mine' | 'team'>('mine');
    const [q, setQ] = useState('');
    const [items, setItems] = useState<Snippet[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [selected, setSelected] = useState<Snippet | null>(null);
    const [copied, setCopied] = useState(false);

    useEffect(() => {
        if (!open) return;
        let cancelled = false;
        setError(null);
        const t = setTimeout(() => {
            fetchSnippets(scope, q.trim())
                .then(r => { if (!cancelled) { setItems(r); setSelected(s => r.find(x => x.ID === s?.ID) || r[0] || null); } })
                .catch(e => { if (!cancelled) { setItems([]); setError(e instanceof Error ? e.message : 'Could not load snippets.'); } });
        }, 200);
        return () => { cancelled = true; clearTimeout(t); };
    }, [open, scope, q]);

    const remove = async (s: Snippet) => {
        try {
            await deleteSnippet(s.ID);
            setItems(list => (list || []).filter(x => x.ID !== s.ID));
            setSelected(null);
        } catch (e) { setError(e instanceof Error ? e.message : 'Could not delete.'); }
    };

    const sendToChat = (s: Snippet) => {
        onOpenChange(false);
        setTimeout(() => insertIntoComposer(`Use this ${s.objectName ? `${s.objectName} ` : ''}snippet from our library as the starting point:\n\n\`\`\`abap\n${s.source}\n\`\`\`\n\n`, 'abap-simple'), 0);
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-5xl h-[80vh] flex flex-col gap-3">
                <DialogHeader>
                    <DialogTitle>Snippet library</DialogTitle>
                    <DialogDescription>Code you saved from answers, and snippets your team shared.</DialogDescription>
                </DialogHeader>
                <div className="flex items-center gap-2">
                    <div className="flex rounded-md border border-border p-0.5 text-sm" role="tablist">
                        {(['mine', 'team'] as const).map(s => (
                            <button key={s} role="tab" aria-selected={scope === s} onClick={() => setScope(s)}
                                className={`rounded px-3 py-1 ${scope === s ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
                                {s === 'mine' ? 'Mine' : 'Shared with the team'}
                            </button>
                        ))}
                    </div>
                    <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search titles, objects, notes"
                        className="flex-1 rounded-md border border-input bg-background px-3 py-1.5 text-sm outline-none focus:border-primary" />
                </div>
                {error && <p className="text-sm text-fail">{error}</p>}
                <div className="flex-1 min-h-0 grid grid-cols-[18rem_1fr] gap-3">
                    <ul className="overflow-y-auto border-r border-border pr-2 space-y-0.5">
                        {items === null && <li className="text-sm text-muted-foreground p-2">Loading…</li>}
                        {items?.length === 0 && (
                            <li className="text-sm text-muted-foreground p-2">
                                {scope === 'mine' ? 'Nothing saved yet. Use Save to library in the code panel.' : 'No shared snippets yet.'}
                            </li>
                        )}
                        {items?.map(s => (
                            <li key={s.ID}>
                                <button onClick={() => setSelected(s)}
                                    className={`w-full rounded-md px-3 py-2 text-left ${selected?.ID === s.ID ? 'bg-muted' : 'hover:bg-muted/60'}`}>
                                    <span className="block text-sm text-foreground truncate">{s.title}</span>
                                    <span className="block text-xs text-muted-foreground truncate">
                                        {s.objectName || s.objectType}{scope === 'team' && s.ownerName ? `, by ${s.ownerName.split('@')[0]}` : ''}{s.shared && scope === 'mine' ? ', shared' : ''}
                                    </span>
                                </button>
                            </li>
                        ))}
                    </ul>
                    <div className="min-h-0 flex flex-col">
                        {selected ? (
                            <>
                                <div className="flex items-center justify-between gap-2 pb-2">
                                    <div className="min-w-0">
                                        <p className="text-sm text-foreground truncate">{selected.title}</p>
                                        {selected.note && <p className="text-xs text-muted-foreground">{selected.note}</p>}
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                        <Button size="sm" variant="outline" onClick={async () => { await navigator.clipboard.writeText(selected.source); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
                                            {copied ? <Check className="w-3.5 h-3.5 mr-1" /> : <Copy className="w-3.5 h-3.5 mr-1" />}{copied ? 'Copied' : 'Copy'}
                                        </Button>
                                        <Button size="sm" variant="outline" onClick={() => sendToChat(selected)}>
                                            <MessageSquarePlus className="w-3.5 h-3.5 mr-1" /> Use in chat
                                        </Button>
                                        {selected.mine && (
                                            <Button size="sm" variant="outline" onClick={() => remove(selected)} aria-label="Delete snippet">
                                                <Trash2 className="w-3.5 h-3.5" />
                                            </Button>
                                        )}
                                    </div>
                                </div>
                                <div className="flex-1 min-h-0 overflow-auto rounded-md border border-border bg-code">
                                    <SyntaxHighlighter language="abap" style={vscDarkPlus} showLineNumbers
                                        customStyle={{ margin: 0, background: 'transparent', fontSize: '0.8rem' }}>
                                        {selected.source}
                                    </SyntaxHighlighter>
                                </div>
                            </>
                        ) : <p className="text-sm text-muted-foreground p-2">Select a snippet to see its code.</p>}
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    );
}
