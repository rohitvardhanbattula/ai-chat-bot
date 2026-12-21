/**
 * Which SAP system each chat (or pre-chat temp id) is connected to, for the system bar.
 * Kept in memory only: the connection itself also lives only as long as the server session.
 */
import { useEffect, useState } from 'react';

export interface SapSystemInfo {
    destinationName: string;
    user: string;
    client: string;
    language: string;
}

export type SystemTier = 'production' | 'quality' | 'development';

const systems = new Map<string, SapSystemInfo>();
const EVENT = 'workbench:sap-systems';
const notify = () => window.dispatchEvent(new CustomEvent(EVENT));

export function rememberSystem(id: string, info: SapSystemInfo) { systems.set(id, info); notify(); }
export function forgetSystem(id: string) { if (systems.delete(id)) notify(); }
export function moveSystem(fromId: string, toId: string) {
    const info = systems.get(fromId);
    if (!info) return;
    systems.delete(fromId);
    systems.set(toId, info);
    notify();
}

export function useSapSystem(id: string | null | undefined): SapSystemInfo | null {
    const [, force] = useState(0);
    useEffect(() => {
        const on = () => force(n => n + 1);
        window.addEventListener(EVENT, on);
        return () => window.removeEventListener(EVENT, on);
    }, []);
    return id ? systems.get(id) || null : null;
}

/** Guess the landscape tier from the destination name (PRD/PROD/P01 → production, QAS/QA/TST/Q01 → quality). */
export function tierOf(destinationName: string): SystemTier {
    const n = ` ${destinationName.toLowerCase().replace(/[_\-.]/g, ' ')} `;
    if (/ (prd|prod|production|p\d{2}) /.test(n) || /prod/.test(n)) return 'production';
    if (/ (qas|qa|qua|tst|test|q\d{2}|uat) /.test(n)) return 'quality';
    return 'development';
}
