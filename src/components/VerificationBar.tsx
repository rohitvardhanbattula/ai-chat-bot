import { useState } from 'react';
import { CheckCircle2, CircleSlash, XCircle } from 'lucide-react';
import type { CheckItem, Verification } from '@/lib/verification';
import MarkdownRenderer from './MarkdownRenderer';

const STYLE: Record<CheckItem['status'], string> = {
    pass:       'text-pass border-pass/40 bg-pass/10',
    fail:       'text-fail border-fail/40 bg-fail/10',
    unverified: 'text-unverified border-unverified/40 bg-unverified/10',
};

const Icon = ({ status }: { status: CheckItem['status'] }) =>
    status === 'pass' ? <CheckCircle2 className="w-3.5 h-3.5" />
        : status === 'fail' ? <XCircle className="w-3.5 h-3.5" />
            : <CircleSlash className="w-3.5 h-3.5" />;

/** Verification result of an ABAP answer as chips; click a chip for the full sentence. */
export default function VerificationBar({ verification, compact = false, animate = false }: { verification: Verification; compact?: boolean; animate?: boolean }) {
    const [openIdx, setOpenIdx] = useState<number | null>(null);
    const [showRemaining, setShowRemaining] = useState(false);
    if (verification.items.length === 0) return null;
    const open = openIdx !== null ? verification.items[openIdx] : null;

    return (
        <div className={compact ? '' : 'mt-4 pt-3 border-t border-border/60'}>
            <div className="flex flex-wrap items-center gap-1.5" role="list" aria-label="Verification">
                {verification.items.map((item, i) => (
                    <button
                        key={i}
                        type="button"
                        role="listitem"
                        onClick={() => setOpenIdx(openIdx === i ? null : i)}
                        aria-expanded={openIdx === i}
                        title={item.text}
                        style={animate ? { animationDelay: `${i * 220}ms` } : undefined}
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${STYLE[item.status]} ${animate ? 'animate-check-in opacity-0 [animation-fill-mode:forwards]' : ''}`}
                    >
                        <Icon status={item.status} />
                        {item.title}
                    </button>
                ))}
                {verification.exhausted && verification.remaining && (
                    <button
                        type="button"
                        onClick={() => setShowRemaining(v => !v)}
                        aria-expanded={showRemaining}
                        className="text-[11px] text-fail underline-offset-2 hover:underline ml-1"
                    >
                        {showRemaining ? 'Hide remaining issues' : 'Show remaining issues'}
                    </button>
                )}
            </div>
            {open && <p className="mt-2 text-xs text-muted-foreground">{open.text}</p>}
            {showRemaining && verification.remaining && (
                <div className="mt-2 rounded-md border border-fail/30 bg-fail/5 p-3 text-xs prose dark:prose-invert prose-sm max-w-none">
                    <MarkdownRenderer content={verification.remaining} />
                </div>
            )}
        </div>
    );
}
