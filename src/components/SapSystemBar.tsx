import { Server } from 'lucide-react';
import { tierOf, useSapSystem } from '@/lib/sapSystems';

const TIER = {
    development: { edge: 'border-l-pass', label: 'Development system' },
    quality:     { edge: 'border-l-primary', label: 'Quality system' },
    production:  { edge: 'border-l-fail', label: 'Production system' },
} as const;

/**
 * Slim bar that says which SAP system the assistant reads from. The left edge shows the
 * landscape tier guessed from the destination name; production gets an explicit note.
 */
export default function SapSystemBar({ connectionId, connected }: { connectionId: string | null | undefined; connected: boolean }) {
    const info = useSapSystem(connectionId);
    if (!connected) return null;
    if (!info) {
        return (
            <div className="flex items-center gap-2 border-l-4 border-l-pass bg-muted/40 px-4 py-1.5 text-xs text-muted-foreground" role="status">
                <Server className="w-3.5 h-3.5" /> Connected to SAP
            </div>
        );
    }
    const tier = tierOf(info.destinationName);
    const t = TIER[tier];
    return (
        <div className={`flex flex-wrap items-center gap-x-4 gap-y-0.5 border-l-4 ${t.edge} bg-muted/40 px-4 py-1.5 text-xs`} role="status" aria-label={`${t.label} ${info.destinationName}`}>
            <span className="flex items-center gap-1.5 text-foreground"><Server className="w-3.5 h-3.5" /> {info.destinationName}</span>
            <span className="text-muted-foreground">Client {info.client}</span>
            <span className="text-muted-foreground">User {info.user.toUpperCase()}</span>
            <span className="text-muted-foreground">{info.language.toUpperCase()}</span>
            <span className={tier === 'production' ? 'text-fail' : 'text-muted-foreground'}>
                {tier === 'production' ? 'Production: the assistant only reads, it never changes anything here.' : t.label}
            </span>
        </div>
    );
}
