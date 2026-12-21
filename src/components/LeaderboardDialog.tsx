import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { fetchLeaderboard, type Leaderboard } from '@/lib/api';
import { MODELS, type ModelId } from '@/types/chat';

const TABS: { key: string; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'abap-simple', label: 'ABAP' },
    { key: 'abap-complex', label: 'ABAP, complex' },
    { key: 'general', label: 'General' },
];

const modelName = (id: string) => MODELS[id as ModelId]?.name || id;

/** Which model's answer people keep on the comparison screen, per category. */
export default function LeaderboardDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
    const [data, setData] = useState<Leaderboard | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [tab, setTab] = useState('all');

    useEffect(() => {
        if (!open) return;
        setData(null); setError(null);
        fetchLeaderboard().then(setData).catch(e => setError(e instanceof Error ? e.message : 'Could not load the leaderboard.'));
    }, [open]);

    const rows = data?.categories[tab] || [];

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>Model leaderboard</DialogTitle>
                    <DialogDescription>
                        How often each model's answer was kept on the comparison screen, across all users.
                        {data ? ` ${data.total} choice${data.total === 1 ? '' : 's'} so far.` : ''}
                    </DialogDescription>
                </DialogHeader>
                <div className="flex gap-1 border-b border-border" role="tablist">
                    {TABS.map(t => (
                        <button key={t.key} role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}
                            className={`px-3 py-2 text-sm border-b-2 -mb-px ${tab === t.key ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
                            {t.label}
                        </button>
                    ))}
                </div>
                {error && <p className="text-sm text-fail">{error}</p>}
                {!data && !error && <p className="text-sm text-muted-foreground">Loading…</p>}
                {data && rows.length === 0 && (
                    <p className="text-sm text-muted-foreground py-4">No choices in this category yet. Every answer you keep on the comparison screen counts.</p>
                )}
                <ol className="space-y-3 py-2">
                    {rows.map((r, i) => (
                        <li key={r.model}>
                            <div className="flex items-baseline justify-between text-sm">
                                <span className="text-foreground"><span className="text-muted-foreground mr-2">{i + 1}.</span>{modelName(r.model)}</span>
                                <span className="text-muted-foreground tabular-nums">
                                    {Math.round(r.winRate * 100)}% kept, {r.wins} of {r.games}
                                </span>
                            </div>
                            <div className="mt-1.5 h-1.5 rounded-full bg-muted overflow-hidden">
                                <div className="h-full rounded-full bg-primary" style={{ width: `${Math.round(r.winRate * 100)}%` }} />
                            </div>
                        </li>
                    ))}
                </ol>
            </DialogContent>
        </Dialog>
    );
}
