import { useEffect, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { planObjects, type PlannedObject } from '@/lib/api';
import { insertIntoComposer } from '@/lib/commands';
import { MAX_PROMPT_CHARS } from '@/lib/attachments';

const TYPES: { value: string; label: string }[] = [
    { value: 'DDLS', label: 'CDS view' }, { value: 'BDEF', label: 'Behaviour definition' }, { value: 'CLAS', label: 'Class' },
    { value: 'INTF', label: 'Interface' }, { value: 'SRVD', label: 'Service definition' }, { value: 'SRVB', label: 'Service binding' },
    { value: 'DCLS', label: 'Access control' }, { value: 'TABL', label: 'Table' }, { value: 'DTEL', label: 'Data element' },
];
const label = (t: string) => TYPES.find(x => x.value === t)?.label || t;

/** Build the chat message that asks for exactly the agreed objects. */
export function buildGenerationPrompt(spec: string, objects: PlannedObject[]): string {
    const list = objects.map(o => `- ${o.name} (${label(o.type)})${o.purpose ? `: ${o.purpose}` : ''}`).join('\n');
    const head = 'Implement this specification in ABAP Cloud. Create exactly these objects, each one complete and in its own code block, in this order:\n\n' +
        `${list}\n\nSpecification:\n\n`;
    const room = MAX_PROMPT_CHARS - head.length - 100;
    return head + (spec.length > room ? `${spec.slice(0, room)}\n\n(Specification shortened to fit.)` : spec);
}

/**
 * Spec to code in two steps: the model proposes the development objects for a spec,
 * the user edits that list, then the agreed list goes into the message box.
 */
export default function SpecWizard({ open, initialSpec, onOpenChange }: { open: boolean; initialSpec?: string; onOpenChange: (o: boolean) => void }) {
    const [spec, setSpec] = useState('');
    const [objects, setObjects] = useState<PlannedObject[] | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (open) { setSpec(initialSpec || ''); setObjects(null); setError(null); }
    }, [open, initialSpec]);

    const propose = async () => {
        setBusy(true); setError(null);
        try { setObjects(await planObjects(spec)); }
        catch (e) { setError(e instanceof Error ? e.message : 'Could not propose objects.'); }
        finally { setBusy(false); }
    };

    const update = (i: number, patch: Partial<PlannedObject>) =>
        setObjects(list => (list || []).map((o, k) => (k === i ? { ...o, ...patch } : o)));

    const finish = () => {
        const valid = (objects || []).filter(o => o.name.trim());
        onOpenChange(false);
        setTimeout(() => insertIntoComposer(buildGenerationPrompt(spec.trim(), valid), 'abap-complex'), 0);
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-3xl max-h-[85vh] flex flex-col">
                <DialogHeader>
                    <DialogTitle>Spec to code</DialogTitle>
                    <DialogDescription>
                        {objects === null
                            ? 'Paste the functional specification. You get a list of the objects needed, which you can change before anything is generated.'
                            : 'Check the objects. Rename, retype, remove or add, then put the request in the message box and send it.'}
                    </DialogDescription>
                </DialogHeader>

                {objects === null ? (
                    <textarea value={spec} onChange={e => setSpec(e.target.value)} rows={14} autoFocus
                        placeholder="For example: Travel agencies manage travels with bookings. A travel has an agency, a customer, dates and a total price…"
                        className="w-full flex-1 rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus:border-primary" />
                ) : (
                    <div className="flex-1 overflow-y-auto">
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="text-left text-xs text-muted-foreground">
                                    <th className="font-normal pb-2 w-56">Name</th><th className="font-normal pb-2 w-44">Type</th><th className="font-normal pb-2">Purpose</th><th className="w-8" />
                                </tr>
                            </thead>
                            <tbody>
                                {objects.map((o, i) => (
                                    <tr key={i} className="border-t border-border/60">
                                        <td className="py-1.5 pr-2">
                                            <input value={o.name} onChange={e => update(i, { name: e.target.value.toUpperCase() })} maxLength={30}
                                                aria-label={`Name of object ${i + 1}`}
                                                className="w-full rounded border border-input bg-background px-2 py-1 font-mono text-xs outline-none focus:border-primary" />
                                        </td>
                                        <td className="py-1.5 pr-2">
                                            <select value={o.type} onChange={e => update(i, { type: e.target.value })} aria-label={`Type of object ${i + 1}`}
                                                className="w-full rounded border border-input bg-background px-2 py-1 text-xs outline-none">
                                                {TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                                            </select>
                                        </td>
                                        <td className="py-1.5 pr-2">
                                            <input value={o.purpose} onChange={e => update(i, { purpose: e.target.value })} aria-label={`Purpose of object ${i + 1}`}
                                                className="w-full rounded border border-input bg-background px-2 py-1 text-xs outline-none focus:border-primary" />
                                        </td>
                                        <td className="py-1.5 text-right">
                                            <button onClick={() => setObjects(list => (list || []).filter((_, k) => k !== i))} aria-label={`Remove ${o.name}`}
                                                className="p-1 text-muted-foreground hover:text-fail"><X className="w-4 h-4" /></button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                        <button onClick={() => setObjects(list => [...(list || []), { name: 'Z', type: 'CLAS', purpose: '' }])}
                            className="mt-2 flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                            <Plus className="w-3.5 h-3.5" /> Add object
                        </button>
                    </div>
                )}

                {error && <p className="text-sm text-fail">{error}</p>}
                <DialogFooter>
                    {objects === null ? (
                        <>
                            <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
                            <Button onClick={propose} disabled={busy || spec.trim().length < 20}>{busy ? 'Reading the spec…' : 'Propose objects'}</Button>
                        </>
                    ) : (
                        <>
                            <Button variant="outline" onClick={() => setObjects(null)}>Back to the spec</Button>
                            <Button onClick={finish} disabled={!objects.some(o => o.name.trim().length > 1)}>Put request in message box</Button>
                        </>
                    )}
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
