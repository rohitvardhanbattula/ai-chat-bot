import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';

/**
 * A suggestion list (slash commands, @-objects) attached to the message box.
 * It is rendered in a portal with fixed positioning, so no scrolling container can clip it,
 * and it opens on the side of the box with more room, never taller than that room.
 */
interface Placement { left: number; width: number; top?: number; bottom?: number; maxHeight: number }

const GAP = 8;
const MAX = 320;
const MIN_COMFORTABLE = 200;

function place(anchor: HTMLElement): Placement {
    const r = anchor.getBoundingClientRect();
    const vh = window.innerHeight;
    const above = r.top - GAP * 2;
    const below = vh - r.bottom - GAP * 2;
    // Open downwards when there is room (start screen), upwards when the box sits at the bottom (chat).
    const useAbove = !(below >= MIN_COMFORTABLE || below >= above);
    const room = Math.max(120, useAbove ? above : below);
    const width = Math.max(260, r.width - GAP * 2);
    return {
        left: Math.min(r.left + GAP, window.innerWidth - width - GAP),
        width,
        maxHeight: Math.min(MAX, room),
        ...(useAbove ? { bottom: vh - r.top + GAP } : { top: r.bottom + GAP }),
    };
}

export default function FloatingList({ anchorRef, label, activeIndex, children }: {
    anchorRef: RefObject<HTMLElement>;
    label: string;
    activeIndex: number;
    children: ReactNode;
}) {
    const [pos, setPos] = useState<Placement | null>(null);
    const listRef = useRef<HTMLDivElement>(null);

    useLayoutEffect(() => {
        const update = () => { if (anchorRef.current) setPos(place(anchorRef.current)); };
        update();
        window.addEventListener('resize', update);
        window.addEventListener('scroll', update, true);   // any scrolling ancestor
        return () => { window.removeEventListener('resize', update); window.removeEventListener('scroll', update, true); };
    }, [anchorRef]);

    // Keep the highlighted option visible while moving with the arrow keys.
    useEffect(() => {
        const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
        el?.scrollIntoView?.({ block: 'nearest' });
    }, [activeIndex]);

    if (!pos) return null;
    return createPortal(
        <div
            ref={listRef}
            role="listbox"
            aria-label={label}
            style={{ position: 'fixed', left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom, maxHeight: pos.maxHeight }}
            className="z-[70] overflow-y-auto rounded-lg border border-border bg-popover p-1 shadow-xl"
        >
            {children}
        </div>,
        document.body,
    );
}
