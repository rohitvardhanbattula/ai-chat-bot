import type { ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, OctagonAlert } from 'lucide-react';

/** Small building blocks shared by the admin pages. */

export function PageTitle({ title, intro, actions }: { title: string; intro?: ReactNode; actions?: ReactNode }) {
    return (
        <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
            <div className="min-w-0">
                <h1 className="text-xl font-semibold text-foreground">{title}</h1>
                {intro && <p className="mt-1 text-sm text-muted-foreground max-w-3xl">{intro}</p>}
            </div>
            {actions && <div className="flex items-center gap-2">{actions}</div>}
        </div>
    );
}

const TONE = {
    info: { icon: Info, cls: 'border-border bg-muted/30', ic: 'text-muted-foreground' },
    success: { icon: CheckCircle2, cls: 'border-pass/40 bg-pass/10', ic: 'text-pass' },
    warning: { icon: AlertTriangle, cls: 'border-unverified/40 bg-unverified/10', ic: 'text-unverified' },
    critical: { icon: OctagonAlert, cls: 'border-fail/40 bg-fail/10', ic: 'text-fail' },
} as const;

export function Notice({ tone = 'info', children, action }: { tone?: keyof typeof TONE; children: ReactNode; action?: ReactNode }) {
    const t = TONE[tone] ?? TONE.info;
    const Icon = t.icon;
    return (
        <div className={`flex items-start gap-2.5 rounded-md border px-3 py-2.5 text-sm ${t.cls}`} role={tone === 'critical' ? 'alert' : undefined}>
            <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${t.ic}`} aria-hidden />
            <div className="min-w-0 flex-1 text-foreground">{children}</div>
            {action}
        </div>
    );
}

export function Field({ label, hint, children, htmlFor }: { label: string; hint?: ReactNode; children: ReactNode; htmlFor?: string }) {
    return (
        <div className="space-y-1">
            <label htmlFor={htmlFor} className="block text-xs font-medium text-foreground">{label}</label>
            {children}
            {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
        </div>
    );
}

export const inputCls = 'h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground disabled:opacity-60';
export const btn = {
    primary: 'inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50',
    secondary: 'inline-flex h-9 items-center gap-1.5 rounded-md border border-border px-3 text-sm text-foreground hover:bg-muted/50 disabled:opacity-50',
    danger: 'inline-flex h-9 items-center gap-1.5 rounded-md border border-fail/50 px-3 text-sm text-fail hover:bg-fail/10 disabled:opacity-50',
    ghost: 'inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground hover:text-foreground disabled:opacity-50',
};

const STATUS = {
    active: 'text-pass', blocked: 'text-fail', locked: 'text-unverified', unverified: 'text-muted-foreground',
} as const;
const STATUS_LABEL = { active: 'Active', blocked: 'Blocked', locked: 'Locked (wrong passwords)', unverified: 'Not verified' } as const;
export function StatusText({ status }: { status: keyof typeof STATUS }) {
    return (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className={`h-1.5 w-1.5 rounded-full bg-current ${STATUS[status]}`} aria-hidden />
            <span className={status === 'active' ? 'text-foreground' : STATUS[status]}>{STATUS_LABEL[status]}</span>
        </span>
    );
}

/** An e-mail shown as its name part (full address on hover), so tables stay on one line. */
export function UserName({ email, strong }: { email: string; strong?: boolean }) {
    const at = email.indexOf('@');
    const name = at > 0 ? email.slice(0, at) : email;
    return <span title={email} className={`whitespace-nowrap ${strong ? 'font-medium text-foreground' : ''}`}>{name}</span>;
}

/** "7 / 10" with a thin meter; a full meter is drawn solid. */
export function Usage({ used, max }: { used: number; max: number }) {
    if (!max) return <span className="whitespace-nowrap text-muted-foreground">{used} <span className="text-xs">/ unlimited</span></span>;
    const ratio = Math.min(1, used / max);
    return (
        <span className="inline-flex items-center justify-end gap-2 whitespace-nowrap">
            <span className={ratio >= 1 ? 'font-semibold text-foreground' : ''}>{used} / {max}</span>
            <span className="hidden xl:block h-1 w-12 rounded-full bg-muted overflow-hidden" aria-hidden>
                <span className="block h-full bg-primary" style={{ width: `${ratio * 100}%` }} />
            </span>
        </span>
    );
}
