import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
    Activity, ArrowLeft, Building2, FlaskConical, LayoutDashboard, MessageSquareText, ScrollText, Settings, Star, Users,
} from 'lucide-react';
import { adminFetch } from './admin/adminApi';
import OverviewPage from './admin/OverviewPage';
import UsersPage from './admin/UsersPage';
import PromptsPage from './admin/PromptsPage';
import SettingsPage from './admin/SettingsPage';
import TestSetPage from './admin/TestSetPage';
import { ActivityPage, AuditPage, FeedbackPage } from './admin/TablesPages';

/**
 * Admin portal. Reached at /admin, which the approuter protects with XSUAA: only users with
 * the "AI Chat Admin" role collection get data from /admin-api/*. It does not use the app's
 * own login. Pages are chosen with ?page=… so the approuter route /admin stays the only one.
 */
const PAGES = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'users', label: 'Users', icon: Users },
    { id: 'prompts', label: 'Prompts', icon: MessageSquareText },
    { id: 'settings', label: 'Settings', icon: Settings },
    { id: 'testset', label: 'Test set', icon: FlaskConical },
    { id: 'activity', label: 'Activity', icon: Activity },
    { id: 'feedback', label: 'Feedback', icon: Star },
    { id: 'audit', label: 'Audit log', icon: ScrollText },
] as const;
type PageId = typeof PAGES[number]['id'];

export default function Admin() {
    const [params, setParams] = useSearchParams();
    const page = (PAGES.some(p => p.id === params.get('page')) ? params.get('page') : 'overview') as PageId;
    const [me, setMe] = useState<{ email?: string | null } | null>(null);
    const [error, setError] = useState<{ status?: number; message: string } | null>(null);

    const check = useCallback(async () => {
        try {
            setMe(await adminFetch<{ email?: string | null }>('whoami'));
            setError(null);
            try { localStorage.setItem('isAdmin', '1'); } catch { /* ignore */ }
        } catch (err) {
            const e = err as Error & { status?: number };
            setError({ status: e.status, message: e.message });
        }
    }, []);
    useEffect(() => { check(); }, [check]);

    /** Go to a page; "users?filter=blocked" style links carry their own parameters. */
    const go = useCallback((target: string) => {
        const [id, query] = target.split('?');
        const next = new URLSearchParams(query || '');
        next.set('page', id);
        setParams(next);
        window.scrollTo?.({ top: 0 });
    }, [setParams]);

    return (
        <div className="min-h-screen bg-background text-foreground">
            <header className="sticky top-0 z-20 flex items-center justify-between border-b border-border bg-card px-4 sm:px-6 h-14 short:h-11">
                <div className="flex items-center gap-2 min-w-0">
                    <Building2 className="w-5 h-5 text-primary shrink-0" />
                    <span className="text-base font-semibold truncate">Enterprise AI Hub admin</span>
                </div>
                <div className="flex items-center gap-4 text-sm">
                    {me?.email && <span className="hidden md:inline text-xs text-muted-foreground">{me.email}</span>}
                    <a href="/" className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"><ArrowLeft className="w-4 h-4" /> Chat</a>
                    <a href="/admin-logout" className="text-muted-foreground hover:text-foreground">Sign out</a>
                </div>
            </header>

            {error ? (
                <main className="mx-auto max-w-3xl px-6 py-10">
                    <div className="rounded-md border border-fail/40 bg-fail/10 p-4 text-sm">
                        <p className="text-foreground">{error.message}</p>
                        {error.status === 403 && <p className="mt-1 text-muted-foreground">Ask a BTP administrator to assign you the role collection "AI Chat Admin", then sign out and in again.</p>}
                        {(error.status === 0 || error.status === 503) && (
                            <p className="mt-1 text-muted-foreground">
                                The admin page needs a BTP login, so it only works through the deployed app (the approuter).
                                It can't show data when the frontend runs on its own, for example in Business Application Studio.
                            </p>
                        )}
                    </div>
                </main>
            ) : !me ? (
                <main className="px-6 py-10 text-sm text-muted-foreground">Loading…</main>
            ) : (
                <div className="flex">
                    <nav aria-label="Admin" className="hidden md:block w-52 shrink-0 border-r border-border bg-card/50 min-h-[calc(100vh-3.5rem)]">
                        <ul className="sticky top-14 space-y-0.5 p-3">
                            {PAGES.map(p => {
                                const Icon = p.icon;
                                return (
                                    <li key={p.id}>
                                        <button onClick={() => go(p.id)} aria-current={page === p.id ? 'page' : undefined}
                                            className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-sm ${page === p.id ? 'bg-primary/10 text-foreground font-medium' : 'text-muted-foreground hover:text-foreground hover:bg-muted/40'}`}>
                                            <Icon className={`w-4 h-4 ${page === p.id ? 'text-primary' : ''}`} aria-hidden /> {p.label}
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    </nav>
                    <div className="md:hidden w-full border-b border-border px-4 py-2 sticky top-14 bg-background z-10">
                        <label className="sr-only" htmlFor="admin-page">Page</label>
                        <select id="admin-page" value={page} onChange={e => go(e.target.value)} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
                            {PAGES.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
                        </select>
                    </div>
                    <main className="min-w-0 flex-1 px-4 sm:px-8 py-6">
                        <div className="mx-auto max-w-6xl">
                            {page === 'overview' && <OverviewPage go={go} />}
                            {page === 'users' && <UsersPage key={params.get('filter') || ''} initialFilter={params.get('filter') || undefined} />}
                            {page === 'prompts' && <PromptsPage go={go} />}
                            {page === 'settings' && <SettingsPage />}
                            {page === 'testset' && <TestSetPage />}
                            {page === 'activity' && <ActivityPage />}
                            {page === 'feedback' && <FeedbackPage />}
                            {page === 'audit' && <AuditPage />}
                        </div>
                    </main>
                </div>
            )}
        </div>
    );
}
