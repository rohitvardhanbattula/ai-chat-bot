/**
 * Appearance preferences (per browser): theme, density, text sizes, code colours.
 *
 * Themes are CSS token sets in index.css selected by <html data-theme="…">. Dark themes
 * also get the "dark" class so Tailwind's dark: variants (prose, etc.) follow.
 */
import { useEffect, useState } from 'react';

export type ThemeChoice = 'navy' | 'light' | 'contrast' | 'system';
export type ResolvedTheme = 'navy' | 'light' | 'contrast';
export type Density = 'comfortable' | 'compact';
export type TextSize = 'small' | 'medium' | 'large';
export type CodeColours = 'theme' | 'dark' | 'light';

export interface Appearance {
    theme: ThemeChoice;
    density: Density;
    chatText: TextSize;
    codeText: TextSize;
    codeColours: CodeColours;
}

export const DEFAULT_APPEARANCE: Appearance = { theme: 'navy', density: 'comfortable', chatText: 'medium', codeText: 'medium', codeColours: 'theme' };

const KEY = 'appearance';
const EVENT = 'workbench:appearance';
const CHAT_SCALE: Record<TextSize, string> = { small: '0.92', medium: '1', large: '1.12' };
const CODE_SIZE: Record<TextSize, string> = { small: '0.75rem', medium: '0.8rem', large: '0.92rem' };

export function loadAppearance(): Appearance {
    try {
        const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
        return { ...DEFAULT_APPEARANCE, ...(raw && typeof raw === 'object' ? raw : {}) };
    } catch {
        return { ...DEFAULT_APPEARANCE };
    }
}

const systemPrefersLight = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: light)').matches;

export function resolveTheme(choice: ThemeChoice): ResolvedTheme {
    if (choice === 'system') return systemPrefersLight() ? 'light' : 'navy';
    return choice;
}

/** Write the preferences onto <html>. Safe to call before React renders (no flash). */
export function applyAppearance(a: Appearance = loadAppearance()) {
    const root = document.documentElement;
    const theme = resolveTheme(a.theme);
    root.dataset.theme = theme;
    root.dataset.density = a.density;
    root.classList.toggle('dark', theme !== 'light');
    root.style.setProperty('--chat-scale', CHAT_SCALE[a.chatText]);
    root.style.setProperty('--code-size', CODE_SIZE[a.codeText]);
    root.style.colorScheme = theme === 'light' ? 'light' : 'dark';
}

export function saveAppearance(patch: Partial<Appearance>) {
    const next = { ...loadAppearance(), ...patch };
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
    applyAppearance(next);
    window.dispatchEvent(new CustomEvent(EVENT, { detail: next }));
    return next;
}

/** Follow the OS setting live when the theme is "system". */
export function watchSystemTheme() {
    const mq = window.matchMedia?.('(prefers-color-scheme: light)');
    if (!mq) return () => {};
    const onChange = () => { if (loadAppearance().theme === 'system') { applyAppearance(); window.dispatchEvent(new CustomEvent(EVENT)); } };
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
}

/** Current preferences + resolved theme; re-renders when they change. */
export function useAppearance(): Appearance & { resolved: ResolvedTheme } {
    const [a, setA] = useState(loadAppearance);
    useEffect(() => {
        const on = () => setA(loadAppearance());
        window.addEventListener(EVENT, on);
        return () => window.removeEventListener(EVENT, on);
    }, []);
    return { ...a, resolved: resolveTheme(a.theme) };
}

/** Whether code should be drawn with the dark or the light syntax scheme. */
export function useCodeIsDark(): boolean {
    const a = useAppearance();
    if (a.codeColours === 'dark') return true;
    if (a.codeColours === 'light') return false;
    return a.resolved !== 'light';
}

export const APPEARANCE_EVENT = EVENT;
export const OPEN_APPEARANCE_EVENT = 'workbench:open-appearance';
export const openAppearance = () => window.dispatchEvent(new CustomEvent(OPEN_APPEARANCE_EVENT));
