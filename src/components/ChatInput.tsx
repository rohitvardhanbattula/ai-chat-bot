import { useState, useRef, useCallback, useEffect } from 'react';
import { Send, AlertCircle, Paperclip, X, Plug, Globe, Boxes, ShieldCheck, Gauge, BookOpen, FlaskConical, FileCode2, Bug, Network, ListChecks } from 'lucide-react';
import { searchSapObjects, fetchSapDumps, type SapObjectHit, type SapDump } from '@/lib/api';
import FloatingList from './FloatingList';
import { commandTemplate, useAppStatus } from '@/lib/appStatus';
import { matchCommands, INSERT_EVENT, SLASH_COMMANDS, openCommandPalette, openSpecWizard, type Category, type SlashCommand } from '@/lib/commands';
import { SAPConnectionModal } from './SAPConnectionModal';
import { AttachmentChip, AttachmentNotices } from './AttachmentChip';
import { PiiPanel } from './PiiPanel';
import { useAttachment } from '@/hooks/useAttachment';
import { ACCEPT_ATTR, ACCEPTED_LABEL, MAX_FILE_SIZE, MAX_PROMPT_CHARS, MAX_ATTACHMENTS } from '@/lib/attachments';
import type { SendOptions } from '@/types/chat';

interface ChatInputProps {
    onSubmit: (prompt: string, category: string, extractedText: string | null, options: SendOptions) => void;
    isLoading?: boolean;
    minimal?: boolean;
    placeholder?: string;
    isLimitReached?: boolean;
    /** Shown when isLimitReached is set (limit, maintenance). */
    limitMessage?: string;
    /** Short note in the box's footer, e.g. "12 of 20 messages in this chat". */
    footerNote?: string;
    /**
     * The session ID (or tempId) to use when connecting to SAP.
     * Required when minimal=true (active chat mode).
     * In pre-session mode Index.tsx supplies a client-generated tempId.
     */
    sapSessionId?: string;
    /**
     * Whether a SAP connection is currently active for this session.
     * Controlled externally so Index.tsx / ActiveChat can manage the source of truth.
     */
    isSapConnected?: boolean;
    /**
     * Called when a connection is successfully established so the parent
     * can record the connected state and the ID that was used.
     */
    onSapConnected?: (sessionId: string) => void;
    /** Start screen only: recent chats for "Continue where you left off". */
    recentChats?: { ID: string; title: string; createdAt?: string; modifiedAt?: string }[];
    onOpenChat?: (id: string) => void;
    /** Start screen only: shown in the greeting. */
    userName?: string | null;
}

/** "rohit.battula@answerthink.com" → "Rohit" */
const firstName = (u?: string | null) => {
    const local = String(u || '').split('@')[0].split(/[._-]/)[0];
    return local ? local.charAt(0).toUpperCase() + local.slice(1) : '';
};
const greeting = () => {
    const h = new Date().getHours();
    return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};
const ago = (iso?: string) => {
    if (!iso) return '';
    const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (!Number.isFinite(m) || m < 0) return '';
    if (m < 60) return m <= 1 ? 'just now' : `${m} min ago`;
    const h = Math.round(m / 60);
    if (h < 24) return `${h} h ago`;
    const d = Math.round(h / 24);
    return d === 1 ? 'yesterday' : `${d} days ago`;
};

/** Start screen: what people come here to do, grouped by intent. Each fills the message box. */
const START_GROUPS: { title: string; items: { icon: typeof Boxes; label: string; hint: string; cmd: string }[] }[] = [
    {
        title: 'Build',
        items: [
            { icon: ListChecks, label: 'Spec to code', hint: 'Agree on the object list for a specification, then generate it', cmd: 'wizard' },
            { icon: Boxes,     label: 'RAP business object', hint: 'CDS views, behaviour and service, using released APIs', cmd: '/rap' },
            { icon: FileCode2, label: 'Migrate to ABAP Cloud', hint: 'Rewrite classic code with released APIs only', cmd: '/migrate' },
        ],
    },
    {
        title: 'Review',
        items: [
            { icon: ShieldCheck, label: 'Clean-core review', hint: 'Unreleased APIs, their successors, and a corrected version', cmd: '/review' },
            { icon: Gauge,       label: 'Optimize performance', hint: 'ABAP SQL and internal tables, each change explained', cmd: '/optimize' },
            { icon: Network,     label: 'Impact analysis', hint: 'What could break if you change an object (needs SAP connected)', cmd: '/impact' },
        ],
    },
    {
        title: 'Understand',
        items: [
            { icon: BookOpen,     label: 'Explain code', hint: 'What it does, what it reads, what could go wrong', cmd: '/explain' },
            { icon: FlaskConical, label: 'Write unit tests', hint: 'ABAP Unit with test doubles for the database', cmd: '/test' },
            { icon: Bug,          label: 'Analyse a short dump', hint: 'Cause and fix for your latest ST22 dump (needs SAP connected)', cmd: '/dump' },
        ],
    },
];

const CATEGORY_LABEL: Record<string, string> = { general: 'General', 'abap-simple': 'ABAP', 'abap-complex': 'ABAP, complex' };

const CATEGORIES = ['general', 'abap-simple', 'abap-complex'] as const;

const ChatInput = ({
    onSubmit,
    isLoading,
    minimal,
    placeholder,
    isLimitReached,
    limitMessage,
    footerNote,
    sapSessionId,
    isSapConnected = false,
    onSapConnected,
    recentChats = [],
    onOpenChat,
    userName,
}: ChatInputProps) => {
    const [input,          setInput]         = useState('');
    const [category,       setCategory]      = useState<string>(CATEGORIES[0]);
    const [isSapModalOpen, setIsSapModalOpen] = useState(false);
    const [webSearch,      setWebSearch]     = useState(false);
    const [isDragging,     setIsDragging]    = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const boxRef = useRef<HTMLDivElement>(null);
    const isShort = useShortScreen();
    const appStatus = useAppStatus();
    const [slashIndex, setSlashIndex] = useState(0);
    const [slashDismissed, setSlashDismissed] = useState(false);
    const slashMatches = slashDismissed ? [] : matchCommands(input);

    // ── @-mentions: autocomplete object names from the connected SAP system ──
    const [caret, setCaret] = useState(0);
    const [mentionHits, setMentionHits] = useState<SapObjectHit[]>([]);
    const [mentionIndex, setMentionIndex] = useState(0);
    const [mentionDismissed, setMentionDismissed] = useState(false);
    const mentionQuery = (() => {
        if (!isSapConnected || !sapSessionId) return null;
        const m = /(^|[\s(,;:])@([A-Za-z][\w/]{1,39})$/.exec(input.slice(0, caret));
        return m ? m[2] : null;
    })();
    useEffect(() => {
        if (!mentionQuery || mentionDismissed || !sapSessionId) { setMentionHits([]); return; }
        let cancelled = false;
        const t = setTimeout(() => {
            searchSapObjects(sapSessionId, mentionQuery)
                .then(r => { if (!cancelled) { setMentionHits(r.slice(0, 10)); setMentionIndex(0); } })
                .catch(() => { if (!cancelled) setMentionHits([]); });
        }, 200);
        return () => { cancelled = true; clearTimeout(t); };
    }, [mentionQuery, mentionDismissed, sapSessionId]);
    const showMentions = !!mentionQuery && !mentionDismissed && mentionHits.length > 0;

    const applyMention = useCallback((hit: SapObjectHit) => {
        if (!mentionQuery) return;
        const start = caret - mentionQuery.length;
        const next = `${input.slice(0, start)}${hit.name} ${input.slice(caret)}`;
        const pos = start + hit.name.length + 1;
        setInput(next);
        setMentionHits([]);
        requestAnimationFrame(() => {
            const el = textareaRef.current;
            if (el) { el.focus(); el.setSelectionRange(pos, pos); setCaret(pos); }
        });
    }, [mentionQuery, caret, input]);

    // ── Short dumps (ST22) of the connected system ──
    const [dumpsOpen, setDumpsOpen] = useState(false);
    const [dumps, setDumps] = useState<SapDump[] | null>(null);
    const [dumpsError, setDumpsError] = useState<string | null>(null);
    const openDumps = useCallback(async () => {
        if (!sapSessionId) return;
        setDumpsOpen(o => !o);
        setDumps(null);
        setDumpsError(null);
        try { setDumps(await fetchSapDumps(sapSessionId)); }
        catch (err) { setDumpsError(err instanceof Error ? err.message : 'Could not read short dumps.'); }
    }, [sapSessionId]);
    const pickDump = useCallback((d: SapDump) => {
        setDumpsOpen(false);
        const text = `Analyse this short dump from the connected system. Explain the cause, read the failing program or class if you need it, and propose a fix.\n\n\`\`\`\n${d.summary}\n\`\`\``;
        setInput(text);
        setCategory('abap-simple');
        requestAnimationFrame(() => textareaRef.current?.focus());
    }, []);

    const applyCommand = useCallback((c: SlashCommand) => {
        const template = commandTemplate(appStatus, c.cmd, c.template);
        setInput(template);
        setCategory(c.category);
        setSlashIndex(0);
        requestAnimationFrame(() => {
            const el = textareaRef.current;
            if (el) { el.focus(); el.setSelectionRange(template.length, template.length); }
        });
    }, [appStatus]);

    // Text sent from the command palette or the start screen.
    useEffect(() => {
        const onInsert = (e: Event) => {
            const { text, category: cat } = (e as CustomEvent<{ text: string; category?: Category }>).detail || {};
            if (typeof text !== 'string') return;
            setInput(text);
            if (cat) setCategory(cat);
            requestAnimationFrame(() => {
                const el = textareaRef.current;
                if (el) { el.focus(); el.setSelectionRange(text.length, text.length); }
            });
        };
        window.addEventListener(INSERT_EVENT, onInsert);
        return () => window.removeEventListener(INSERT_EVENT, onInsert);
    }, []);

    const {
        attachments, piiList, isUploading, error: uploadError, textToSend,
        attach, remove: removeFile, togglePii, setAllPii, dismissError
    } = useAttachment();

    const isBusy = isLoading || isUploading || !!isLimitReached;

    const handleSubmit = useCallback(async (e: React.FormEvent) => {
        e.preventDefault();
        const trimmed = input.trim();
        if (!trimmed || isBusy) return;

        onSubmit(trimmed, category, textToSend, { webSearch });
        setInput('');
        // Keep files attached so the user can send follow-ups with the same docs
    }, [input, isBusy, category, textToSend, onSubmit, webSearch]);

    // Screenshots pasted with Ctrl+V become attachments.
    const handlePaste = useCallback((e: React.ClipboardEvent<HTMLTextAreaElement>) => {
        const files = Array.from(e.clipboardData?.files ?? []);
        if (files.length === 0) return;
        e.preventDefault();
        attach(files);
    }, [attach]);

    const handleDrop = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        setIsDragging(false);
        if (e.dataTransfer.files?.length) attach(e.dataTransfer.files);
    }, [attach]);

    const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (showMentions) {
            if (e.key === 'ArrowDown') { e.preventDefault(); setMentionIndex(i => (i + 1) % mentionHits.length); return; }
            if (e.key === 'ArrowUp')   { e.preventDefault(); setMentionIndex(i => (i - 1 + mentionHits.length) % mentionHits.length); return; }
            if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); applyMention(mentionHits[Math.min(mentionIndex, mentionHits.length - 1)]); return; }
            if (e.key === 'Escape') { e.preventDefault(); setMentionDismissed(true); return; }
        }
        if (slashMatches.length > 0) {
            if (e.key === 'ArrowDown') { e.preventDefault(); setSlashIndex(i => (i + 1) % slashMatches.length); return; }
            if (e.key === 'ArrowUp')   { e.preventDefault(); setSlashIndex(i => (i - 1 + slashMatches.length) % slashMatches.length); return; }
            if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); applyCommand(slashMatches[Math.min(slashIndex, slashMatches.length - 1)]); return; }
            if (e.key === 'Escape') { e.preventDefault(); setSlashDismissed(true); return; }
        }
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handleSubmit(e as any);
        }
    }, [handleSubmit, slashMatches, slashIndex, applyCommand, showMentions, mentionHits, mentionIndex, applyMention]);

    const handleFileChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
        const selected = e.target.files ? Array.from(e.target.files) : [];
        // Reset so choosing the same file again (after removing it) still fires onChange.
        e.target.value = '';
        if (selected.length) attach(selected);
    }, [attach]);

    const handleSapConnected = useCallback((connectedSessionId: string) => {
        onSapConnected?.(connectedSessionId);
        setIsSapModalOpen(false);
    }, [onSapConnected]);

    // SAP connection status dot
    const SapStatusDot = () => (
        <span
            title={isSapConnected ? 'SAP Connected' : 'SAP Not Connected'}
            className={`inline-block w-2 h-2 rounded-full shrink-0 ${isSapConnected ? 'bg-pass' : 'bg-muted-foreground/40'}`}
        />
    );

    return (
        <div className={minimal ? 'w-full' : 'flex flex-col items-stretch gap-6 short:gap-3 w-full max-w-4xl mx-auto py-6 short:py-2'}>
            {!minimal && (
                <div className="w-full shrink-0">
                    <h1 className="text-[1.75rem] short:text-xl leading-tight font-semibold text-foreground tracking-tight">
                        {firstName(userName) ? `${greeting()}, ${firstName(userName)}. ` : ''}What are you working on?
                    </h1>
                    <p className="mt-2 text-muted-foreground text-sm max-w-xl short:hidden">
                        Two models answer side by side; you keep the better one. ABAP answers are checked against SAP's released-API list,
                        and compiled on your system when it's connected.
                    </p>
                </div>
            )}

            {isLimitReached && (
                <div className="w-full flex items-center justify-center gap-2 p-3 text-sm font-medium text-destructive bg-destructive/10 border border-destructive/20 rounded-md animate-in fade-in slide-in-from-bottom-2 shrink-0" role="alert">
                    <AlertCircle className="w-4 h-4" />
                    {limitMessage || 'This chat has reached its message limit. Start a new chat to continue.'}
                </div>
            )}

            {uploadError && (
                <div className="w-full flex items-center gap-2 p-3 text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-md" role="alert">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    {uploadError}
                    <button type="button" onClick={dismissError} className="ml-auto" aria-label="Dismiss error"><X className="w-3.5 h-3.5" /></button>
                </div>
            )}

            <form
                onSubmit={handleSubmit}
                onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setIsDragging(true); } }}
                onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setIsDragging(false); }}
                onDrop={handleDrop}
                data-tour="composer"
                className={`w-full shrink-0 ${minimal ? '' : 'animate-slide-up'}`}
            >
                <div ref={boxRef} className={`relative flex flex-col transition-all duration-200 focus-within:border-primary focus-within:ring-4 focus-within:ring-primary/25
                    ${minimal ? 'bg-card border-2 border-primary/60 rounded-lg shadow-lg' : 'bg-accent/10 border-2 border-primary/40 rounded-xl shadow-md'}
                    ${isDragging ? 'border-primary ring-4 ring-primary/30' : ''}
                    ${isLimitReached ? 'opacity-50 pointer-events-none grayscale' : ''}`}
                >
                    {isDragging && (
                        <div className="absolute inset-0 z-10 flex items-center justify-center rounded-lg bg-primary/10 text-sm font-medium text-primary pointer-events-none">
                            Drop files to attach (up to {MAX_ATTACHMENTS})
                        </div>
                    )}
                    {/* Toolbar */}
                    <div className="flex items-center gap-2 p-2 border-b border-primary/10 bg-muted/10 flex-wrap">
                        <select
                            value={category}
                            onChange={e => setCategory(e.target.value)}
                            className="text-xs bg-background text-foreground outline-none border border-border rounded px-2 py-1 cursor-pointer"
                            aria-label="Prompt category"
                        >
                            {CATEGORIES.map(c => <option key={c} value={c}>{CATEGORY_LABEL[c] || c}</option>)}
                        </select>

                        {/* SAP Connect button — shown whenever a sapSessionId is available */}
                        {sapSessionId && (
                            <button
                                type="button"
                                onClick={() => setIsSapModalOpen(true)}
                                data-tour="sap-connect"
                                className={`text-xs flex items-center gap-1.5 transition-colors px-2 py-1 rounded border
                                    ${isSapConnected
                                        ? 'text-pass border-pass/40 bg-pass/10 hover:bg-pass/20'
                                        : 'text-muted-foreground border-border hover:text-primary hover:border-primary/40'
                                    }`}
                                title={isSapConnected ? 'SAP connected — click to reconnect' : 'Connect to SAP system'}
                            >
                                <Plug className="w-3.5 h-3.5" />
                                <SapStatusDot />
                                {isSapConnected ? 'SAP Connected' : 'Connect SAP'}
                            </button>
                        )}

                        <button
                            type="button"
                            onClick={() => setWebSearch(v => !v)}
                            aria-pressed={webSearch}
                            title={webSearch ? 'Web search on — the AI may look up current information' : 'Let the AI search the web for this message'}
                            className={`text-xs flex items-center gap-1.5 transition-colors px-2 py-1 rounded border
                                ${webSearch
                                    ? 'text-primary border-primary/50 bg-primary/10 hover:bg-primary/20'
                                    : 'text-muted-foreground border-border hover:text-primary hover:border-primary/40'}`}
                        >
                            <Globe className="w-3.5 h-3.5" />
                            {webSearch ? 'Web search on' : 'Web search'}
                        </button>
                        {isSapConnected && sapSessionId && (
                            <div className="relative">
                                <button
                                    type="button"
                                    onClick={openDumps}
                                    aria-expanded={dumpsOpen}
                                    className="text-xs flex items-center gap-1.5 px-2 py-1 rounded border text-muted-foreground border-border hover:text-primary hover:border-primary/40"
                                    title="Short dumps (ST22) on the connected system"
                                >
                                    <Bug className="w-3.5 h-3.5" /> Short dumps
                                </button>
                                {dumpsOpen && (
                                    <div className="absolute left-0 top-full mt-1 z-30 w-[26rem] max-h-80 overflow-y-auto rounded-lg border border-border bg-popover p-1 shadow-xl" role="listbox" aria-label="Short dumps">
                                        {dumps === null && !dumpsError && <p className="px-3 py-2 text-xs text-muted-foreground">Reading ST22…</p>}
                                        {dumpsError && <p className="px-3 py-2 text-xs text-fail">{dumpsError}</p>}
                                        {dumps?.length === 0 && <p className="px-3 py-2 text-xs text-muted-foreground">No short dumps for your user on this system.</p>}
                                        {dumps?.map(d => (
                                            <button key={d.id} type="button" role="option" aria-selected={false} onClick={() => pickDump(d)}
                                                className="block w-full rounded-md px-3 py-2 text-left hover:bg-muted">
                                                <span className="block font-mono text-xs text-foreground">{d.error}</span>
                                                <span className="block text-[11px] text-muted-foreground line-clamp-2 whitespace-pre-line">{d.summary.split('\n').slice(1, 4).join('  ')}</span>
                                            </button>
                                        ))}
                                        <button type="button" onClick={() => setDumpsOpen(false)} className="mt-1 w-full rounded-md px-3 py-1.5 text-left text-[11px] text-muted-foreground hover:bg-muted">Close</button>
                                    </div>
                                )}
                            </div>
                        )}

                        <input
                            type="file"
                            multiple
                            accept={ACCEPT_ATTR}
                            ref={fileInputRef}
                            onChange={handleFileChange}
                            className="hidden"
                            aria-label={`Attach ${ACCEPTED_LABEL} files`}
                        />
                        <button
                            type="button"
                            disabled={attachments.length >= MAX_ATTACHMENTS}
                            onClick={() => fileInputRef.current?.click()}
                            title={`${ACCEPTED_LABEL} · up to ${MAX_ATTACHMENTS} files · max ${MAX_FILE_SIZE / 1024 / 1024} MB each · paste or drop screenshots`}
                            className="text-xs flex items-center gap-1 hover:text-primary transition-colors disabled:opacity-50"
                        >
                            <Paperclip className="w-3.5 h-3.5" />
                            {isUploading ? 'Reading…' : attachments.length ? `Add file (${attachments.length}/${MAX_ATTACHMENTS})` : 'Attach Files'}
                        </button>
                    </div>

                    {attachments.length > 0 && (
                        <div className="flex items-center gap-2 px-2 py-1.5 border-b border-primary/10 flex-wrap">
                            {attachments.map(a => (
                                <AttachmentChip key={a.key} attachment={a} onRemove={() => removeFile(a.key)} />
                            ))}
                        </div>
                    )}

                    <AttachmentNotices attachments={attachments} />

                    {/* PII Panel */}
                    <PiiPanel items={piiList} onToggle={togglePii} onSetAll={setAllPii} />

                    {/* Slash command menu */}
                    {slashMatches.length > 0 && (
                        <FloatingList anchorRef={boxRef} label="Commands" activeIndex={slashIndex}>
                            {slashMatches.map((c, k) => (
                                <button
                                    key={c.cmd}
                                    type="button"
                                    role="option"
                                    data-index={k}
                                    aria-selected={k === slashIndex}
                                    onMouseDown={e => e.preventDefault()}
                                    onMouseEnter={() => setSlashIndex(k)}
                                    onClick={() => applyCommand(c)}
                                    className={`flex w-full items-baseline gap-3 rounded-md px-3 py-2 text-left ${k === slashIndex ? 'bg-muted' : ''}`}
                                >
                                    <span className="font-mono text-xs text-primary w-20 shrink-0">{c.cmd}</span>
                                    <span className="min-w-0">
                                        <span className="block text-sm text-foreground">{c.label}</span>
                                        <span className="block text-xs text-muted-foreground truncate">{c.description}</span>
                                    </span>
                                </button>
                            ))}
                        </FloatingList>
                    )}

                    {showMentions && (
                        <FloatingList anchorRef={boxRef} label="SAP objects" activeIndex={mentionIndex}>
                            <p className="px-3 pt-1.5 pb-1 text-[11px] text-muted-foreground">Objects on the connected system. The answer will use their current source.</p>
                            {mentionHits.map((h, k) => (
                                <button key={h.uri} type="button" role="option" data-index={k} aria-selected={k === mentionIndex}
                                    onMouseDown={e => e.preventDefault()} onMouseEnter={() => setMentionIndex(k)} onClick={() => applyMention(h)}
                                    className={`flex w-full items-baseline gap-3 rounded-md px-3 py-1.5 text-left ${k === mentionIndex ? 'bg-muted' : ''}`}>
                                    <span className="font-mono text-xs text-foreground w-52 shrink-0 truncate">{h.name}</span>
                                    <span className="text-[11px] text-muted-foreground w-16 shrink-0">{h.type.split('/')[0]}</span>
                                    <span className="text-xs text-muted-foreground truncate">{h.description}{h.packageName ? `, ${h.packageName}` : ''}</span>
                                </button>
                            ))}
                        </FloatingList>
                    )}

                    {/* Text area */}
                    <textarea
                        ref={textareaRef}
                        value={input}
                        onChange={e => { setInput(e.target.value); setCaret(e.target.selectionStart ?? e.target.value.length); setSlashDismissed(false); setSlashIndex(0); setMentionDismissed(false); }}
                        onSelect={e => setCaret((e.target as HTMLTextAreaElement).selectionStart ?? 0)}
                        onKeyDown={handleKeyDown}
                        onPaste={handlePaste}
                        placeholder={isLimitReached ? 'Chat limit reached…' : (placeholder || 'Type your message here…')}
                        rows={minimal ? 1 : isShort ? 2 : 4}
                        maxLength={MAX_PROMPT_CHARS}
                        className={`w-full bg-transparent text-foreground placeholder:text-foreground/50 resize-none focus:outline-none ${minimal ? 'px-4 py-3 text-sm' : 'px-5 py-4 text-base'}`}
                        disabled={isBusy}
                        aria-label="Message input"
                    />

                    {/* Footer */}
                    <div className={`flex items-center justify-between px-3 py-2 border-t-2 border-primary/10 bg-muted/20 ${minimal ? 'rounded-b-lg' : 'rounded-b-xl'}`}>
                        <span className="text-[11px] text-muted-foreground">
                            {footerNote && <span className="mr-3 tabular-nums">{footerNote}</span>}
                            {input.length > 0 ? `${input.length} chars` : isSapConnected ? 'Type / for commands, @ to name an SAP object' : 'Type / for commands, Shift + Enter for a new line'}
                        </span>
                        <button
                            type="submit"
                            disabled={!input.trim() || isBusy}
                            className={`flex items-center gap-2 rounded-md bg-primary text-primary-foreground font-bold disabled:opacity-50 hover:bg-primary/90 transition-all shadow-sm active:scale-95 ${minimal ? 'px-3 py-1.5 text-xs' : 'px-4 py-2 text-sm'}`}
                        >
                            <Send className={minimal ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
                            {isUploading ? 'Reading file…' : isLoading ? 'Thinking…' : 'Send'}
                        </button>
                    </div>
                </div>
            </form>

            {/* Continue where you left off */}
            {!minimal && recentChats.length > 0 && onOpenChat && (
                <div className="w-full shrink-0">
                    <h2 className="text-xs font-medium text-muted-foreground mb-2">Continue where you left off</h2>
                    <div className="flex flex-wrap gap-2">
                        {recentChats.slice(0, 3).map(chat => (
                            <button key={chat.ID} type="button" onClick={() => onOpenChat(chat.ID)}
                                className="group flex min-w-0 max-w-[18rem] flex-col rounded-md border border-border bg-card px-3 py-2 text-left hover:border-primary/60">
                                <span className="truncate text-sm text-foreground group-hover:text-primary">{chat.title}</span>
                                <span className="text-[11px] text-muted-foreground">{ago(chat.modifiedAt || chat.createdAt)}</span>
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {/* Start actions */}
            {!minimal && (
                <div data-tour="start-actions" className={`w-full shrink-0 grid gap-x-8 gap-y-5 sm:grid-cols-3 ${isLimitReached ? 'opacity-50 pointer-events-none' : ''}`}>
                    {START_GROUPS.map(g => (
                        <div key={g.title}>
                            <h2 className="text-xs font-medium text-muted-foreground mb-2">{g.title}</h2>
                            <ul className="divide-y divide-border/70 border-y border-border/70">
                                {g.items.map(it => {
                                    const cmd = SLASH_COMMANDS.find(c => c.cmd === it.cmd);
                                    return (
                                        <li key={it.label}>
                                            <button
                                                type="button"
                                                onClick={() => (cmd ? applyCommand(cmd) : openSpecWizard(textToSend || undefined))}
                                                className="group flex w-full items-start gap-3 py-3 text-left"
                                            >
                                                <it.icon className="mt-0.5 w-4 h-4 shrink-0 text-muted-foreground group-hover:text-primary" />
                                                <span>
                                                    <span className="block text-sm text-foreground group-hover:text-primary">{it.label}</span>
                                                    <span className="block text-xs text-muted-foreground leading-snug">{it.hint}</span>
                                                </span>
                                            </button>
                                        </li>
                                    );
                                })}
                            </ul>
                        </div>
                    ))}
                    <p className="sm:col-span-3 text-xs text-muted-foreground">
                        Attach up to {MAX_ATTACHMENTS} files (specs, {ACCEPTED_LABEL}, max {MAX_FILE_SIZE / 1024 / 1024} MB) or paste a screenshot.{' '}
                        <button type="button" onClick={openCommandPalette} className="underline underline-offset-2 hover:text-foreground">Press Ctrl K</button>{' '}
                        to jump to any chat or command.
                    </p>
                </div>
            )}

            {/* SAP Connection Modal */}
            {sapSessionId && (
                <SAPConnectionModal
                    isOpen={isSapModalOpen}
                    onClose={() => setIsSapModalOpen(false)}
                    sessionId={sapSessionId}
                    onConnected={handleSapConnected}
                />
            )}
        </div>
    );
};

/** True on short screens (laptop height with browser chrome), to keep the start screen compact. */
function useShortScreen() {
    const query = '(max-height: 760px)';
    const [short, setShort] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(query).matches);
    useEffect(() => {
        const mq = window.matchMedia?.(query);
        if (!mq) return;
        const on = () => setShort(mq.matches);
        mq.addEventListener?.('change', on);
        return () => mq.removeEventListener?.('change', on);
    }, []);
    return short;
}

export default ChatInput;
