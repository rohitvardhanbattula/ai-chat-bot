import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, Wrench, X } from 'lucide-react';
import { useAppStatus } from '@/lib/appStatus';

/** Announcement and maintenance notice set in the admin portal, shown above the chat. */
export default function AppBanner() {
    const status = useAppStatus();
    const [dismissed, setDismissed] = useState<string | null>(() => {
        try { return sessionStorage.getItem('bannerDismissed'); } catch { return null; }
    });
    const maint = status?.maintenance?.on ? status.maintenance : null;
    const banner = status?.banner && status.banner.text !== dismissed ? status.banner : null;
    if (!maint && !banner) return null;

    const dismiss = () => {
        if (!banner) return;
        setDismissed(banner.text);
        try { sessionStorage.setItem('bannerDismissed', banner.text); } catch { /* ignore */ }
    };
    const tone = maint ? 'warning' : banner!.tone;
    const Icon = maint ? Wrench : tone === 'warning' ? AlertTriangle : tone === 'success' ? CheckCircle2 : Info;
    const cls = tone === 'warning' ? 'bg-unverified/15 border-unverified/40' : tone === 'success' ? 'bg-pass/15 border-pass/40' : 'bg-primary/10 border-primary/30';

    return (
        <div role={maint ? 'alert' : 'status'} className={`flex items-center gap-2.5 border-b px-4 py-2 text-sm text-foreground ${cls}`}>
            <Icon className="w-4 h-4 shrink-0" aria-hidden />
            <p className="min-w-0 flex-1">{maint ? maint.message : banner!.text}</p>
            {!maint && (
                <button onClick={dismiss} aria-label="Dismiss announcement" className="rounded p-1 text-muted-foreground hover:text-foreground">
                    <X className="w-3.5 h-3.5" />
                </button>
            )}
        </div>
    );
}
