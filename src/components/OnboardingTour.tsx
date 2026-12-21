import { useCallback, useEffect, useLayoutEffect, useState } from 'react';

/**
 * First-run tour: dims the page, outlines one element at a time and explains it.
 * Targets are elements with data-tour="…". Shown once per browser; reopen from the avatar menu.
 */
interface Step { target: string; title: string; text: string }

const STEPS: Step[] = [
    { target: 'composer', title: 'Ask, or start with a command', text: 'Type / for ready-made commands like /review or /test. With SAP connected, type @ to name an object from your system; the answer then uses its real source.' },
    { target: 'start-actions', title: 'Common jobs, one click away', text: 'Build, review or understand code. Spec to code turns a functional specification into a list of objects you agree on before anything is generated.' },
    { target: 'sap-connect', title: 'Connect your SAP system', text: 'Generated code is then compiled on your system before you see it, and you can analyse short dumps and run where-used lists. The assistant only reads.' },
    { target: 'search', title: 'Find anything with Ctrl K', text: 'Jump to any chat, search inside messages, open the snippet library or the model leaderboard, or change the appearance.' },
];

export const TOUR_KEY = 'tourDone';
export const OPEN_TOUR_EVENT = 'workbench:tour';
export const openTour = () => window.dispatchEvent(new CustomEvent(OPEN_TOUR_EVENT));

export default function OnboardingTour({ autoStart }: { autoStart: boolean }) {
    const [index, setIndex] = useState<number | null>(null);
    const [rect, setRect] = useState<DOMRect | null>(null);

    useEffect(() => {
        let done = false;
        try { done = localStorage.getItem(TOUR_KEY) === '1'; } catch { /* ignore */ }
        if (autoStart && !done) {
            const t = setTimeout(() => setIndex(0), 600);
            return () => clearTimeout(t);
        }
    }, [autoStart]);

    useEffect(() => {
        const open = () => setIndex(0);
        window.addEventListener(OPEN_TOUR_EVENT, open);
        return () => window.removeEventListener(OPEN_TOUR_EVENT, open);
    }, []);

    // Steps whose element is not on screen (e.g. no SAP button) are skipped.
    const visibleSteps = STEPS.filter(s => typeof document !== 'undefined' && document.querySelector(`[data-tour="${s.target}"]`));
    const step = index !== null ? visibleSteps[index] : null;

    const measure = useCallback(() => {
        if (!step) return;
        const el = document.querySelector(`[data-tour="${step.target}"]`);
        if (el) { el.scrollIntoView?.({ block: 'nearest' }); setRect(el.getBoundingClientRect()); }
    }, [step]);

    useLayoutEffect(() => {
        measure();
        window.addEventListener('resize', measure);
        return () => window.removeEventListener('resize', measure);
    }, [measure]);

    const finish = useCallback(() => {
        try { localStorage.setItem(TOUR_KEY, '1'); } catch { /* ignore */ }
        setIndex(null);
    }, []);

    useEffect(() => {
        if (index === null) return;
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') finish(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [index, finish]);

    if (index === null || !step || !rect) return null;

    const pad = 6;
    const below = rect.bottom + 220 < window.innerHeight;
    const cardTop = below ? rect.bottom + pad + 12 : Math.max(12, rect.top - pad - 12 - 200);
    const cardLeft = Math.min(Math.max(12, rect.left), window.innerWidth - 372);
    const last = index === visibleSteps.length - 1;

    return (
        <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-labelledby="tour-title">
            {/* Outline with a page-dimming shadow around the target */}
            <div className="absolute rounded-lg ring-2 ring-primary transition-all duration-200 pointer-events-none"
                style={{ top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2, boxShadow: '0 0 0 9999px rgb(0 0 0 / 0.55)' }} />
            <div className="absolute w-[360px] rounded-lg border border-border bg-popover p-4 shadow-2xl" style={{ top: cardTop, left: cardLeft }}>
                <p className="text-xs text-muted-foreground">Step {index + 1} of {visibleSteps.length}</p>
                <h2 id="tour-title" className="mt-1 text-sm font-semibold text-foreground">{step.title}</h2>
                <p className="mt-1.5 text-sm text-muted-foreground leading-relaxed">{step.text}</p>
                <div className="mt-4 flex items-center justify-between">
                    <button type="button" onClick={finish} className="text-xs text-muted-foreground hover:text-foreground">Skip the tour</button>
                    <div className="flex gap-2">
                        {index > 0 && (
                            <button type="button" onClick={() => setIndex(index - 1)} className="rounded-md border border-border px-3 py-1.5 text-xs text-foreground hover:bg-muted">Back</button>
                        )}
                        <button type="button" autoFocus onClick={() => (last ? finish() : setIndex(index + 1))}
                            className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground">
                            {last ? 'Done' : 'Next'}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
