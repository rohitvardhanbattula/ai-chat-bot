import { useState } from 'react';
import { Check, ChevronRight, Loader2, X } from 'lucide-react';
import type { StreamStep } from '@/types/chat';

/**
 * Live progress of an answer: tool calls ("Reading ZCL_X from the SAP system")
 * and verification stages ("Checking the code"). While the answer streams every
 * step is shown; afterwards the trail folds into one line the user can open.
 */
const StepIcon = ({ state }: { state: StreamStep['state'] }) => {
    if (state === 'running') return <Loader2 className="w-3.5 h-3.5 text-primary animate-spin" aria-label="Running" />;
    if (state === 'error') return <X className="w-3.5 h-3.5 text-fail" aria-label="Found issues" />;
    return <Check className="w-3.5 h-3.5 text-pass" aria-label="Done" />;
};

const StepList = ({ steps }: { steps: StreamStep[] }) => (
    <ol className="relative ml-1.5 border-l border-border pl-4 space-y-1.5">
        {steps.map(s => (
            <li key={s.id} className="relative animate-step-in">
                <span className="absolute -left-[1.42rem] top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-card">
                    <StepIcon state={s.state} />
                </span>
                <span className={`text-xs ${s.state === 'running' ? 'text-foreground' : 'text-muted-foreground'}`}>{s.label}</span>
                {s.detail && <span className="block text-[11px] text-muted-foreground/80">{s.detail}</span>}
            </li>
        ))}
    </ol>
);

export default function StepTrail({ steps, live }: { steps?: StreamStep[]; live: boolean }) {
    const [open, setOpen] = useState(false);
    if (!steps || steps.length === 0) return null;

    if (live) return <div className="mb-3"><StepList steps={steps} /></div>;

    const issues = steps.filter(s => s.state === 'error').length;
    return (
        <div className="mb-3">
            <button
                type="button"
                onClick={() => setOpen(o => !o)}
                aria-expanded={open}
                className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
            >
                <ChevronRight className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-90' : ''}`} />
                {steps.length} step{steps.length === 1 ? '' : 's'}{issues > 0 ? `, ${issues} with findings` : ''}
            </button>
            {open && <div className="mt-2"><StepList steps={steps} /></div>}
        </div>
    );
}
