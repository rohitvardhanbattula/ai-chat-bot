import { useState, useRef, useCallback, useEffect } from 'react';
import { Send, AlertCircle, Paperclip, X, Plug, Globe, Boxes, ShieldCheck, Gauge, BookOpen, FlaskConical, FileCode2 } from 'lucide-react';
import { matchCommands, INSERT_EVENT, SLASH_COMMANDS, openCommandPalette, type Category, type SlashCommand } from '@/lib/commands';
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
}

/** Start screen: what people come here to do, grouped by intent. Each fills the message box. */
const START_GROUPS: { title: string; items: { icon: typeof Boxes; label: string; hint: string; cmd: string }[] }[] = [
    {
        title: 'Build',
        items: [
            { icon: Boxes,     label: 'RAP business object', hint: 'CDS views, behaviour and service, using released APIs', cmd: '/rap' },
            { icon: FileCode2, label: 'Migrate to ABAP Cloud', hint: 'Rewrite classic code with released APIs only', cmd: '/migrate' },
        ],
    },
    {
        title: 'Review',
        items: [
            { icon: ShieldCheck, label: 'Clean-core review', hint: 'Unreleased APIs, their successors, and a corrected version', cmd: '/review' },
            { icon: Gauge,       label: 'Optimize performance', hint: 'ABAP SQL and internal tables, each change explained', cmd: '/optimize' },
        ],
    },
    {
        title: 'Understand',
        items: [
            { icon: BookOpen,     label: 'Explain code', hint: 'What it does, what it reads, what could go wrong', cmd: '/explain' },
            { icon: FlaskConical, label: 'Write unit tests', hint: 'ABAP Unit with test doubles for the database', cmd: '/test' },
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
    sapSessionId,
    isSapConnected = false,
    onSapConnected,
}: ChatInputProps) => {
    const [input,          setInput]         = useState('');
    const [category,       setCategory]      = useState<string>(CATEGORIES[0]);
    const [isSapModalOpen, setIsSapModalOpen] = useState(false);
    const [webSearch,      setWebSearch]     = useState(false);
    const [isDragging,     setIsDragging]    = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const [slashIndex, setSlashIndex] = useState(0);
    const [slashDismissed, setSlashDismissed] = useState(false);
    const slashMatches = slashDismissed ? [] : matchCommands(input);

    const applyCommand = useCallback((c: SlashCommand) => {
        setInput(c.template);
        setCategory(c.category);
        setSlashIndex(0);
        requestAnimationFrame(() => {
            const el = textareaRef.current;
            if (el) { el.focus(); el.setSelectionRange(c.template.length, c.template.length); }
        });
    }, []);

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
    }, [handleSubmit, slashMatches, slashIndex, applyCommand]);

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
            className={`inline-block w-2 h-2 rounded-full shrink-0 ${isSapConnected ? 'bg-green-500' : 'bg-muted-foreground/40'}`}
        />
    );

    return (
        <div className={minimal ? 'w-full' : 'flex flex-col items-stretch gap-6 w-full max-w-4xl mx-auto py-6'}>
            {!minimal && (
                <div className="w-full shrink-0">
                    <h1 className="text-[1.75rem] leading-tight font-semibold text-foreground tracking-tight">What are you working on?</h1>
                    <p className="mt-2 text-muted-foreground text-sm max-w-xl">
                        Two models answer side by side; you keep the better one. ABAP answers are checked against SAP's released-API list,
                        and compiled on your system when it's connected.
                    </p>
                </div>
            )}

            {isLimitReached && (
                <div className="w-full flex items-center justify-center gap-2 p-3 text-sm font-medium text-destructive bg-destructive/10 border border-destructive/20 rounded-md animate-in fade-in slide-in-from-bottom-2 shrink-0" role="alert">
                    <AlertCircle className="w-4 h-4" />
                    Maximum prompt limit (20) reached. Please start a new chat to continue.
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
                className={`w-full shrink-0 ${minimal ? '' : 'animate-slide-up'}`}
            >
                <div className={`relative flex flex-col transition-all duration-200 focus-within:border-primary focus-within:ring-4 focus-within:ring-primary/25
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
                                className={`text-xs flex items-center gap-1.5 transition-colors px-2 py-1 rounded border
                                    ${isSapConnected
                                        ? 'text-green-600 border-green-500/40 bg-green-500/10 hover:bg-green-500/20'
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
                        <div role="listbox" aria-label="Commands" className="absolute left-2 right-2 bottom-full mb-2 z-20 max-h-72 overflow-y-auto rounded-lg border border-border bg-popover p-1 shadow-xl">
                            {slashMatches.map((c, k) => (
                                <button
                                    key={c.cmd}
                                    type="button"
                                    role="option"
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
                        </div>
                    )}

                    {/* Text area */}
                    <textarea
                        ref={textareaRef}
                        value={input}
                        onChange={e => { setInput(e.target.value); setSlashDismissed(false); setSlashIndex(0); }}
                        onKeyDown={handleKeyDown}
                        onPaste={handlePaste}
                        placeholder={isLimitReached ? 'Chat limit reached…' : (placeholder || 'Type your message here…')}
                        rows={minimal ? 1 : 4}
                        maxLength={MAX_PROMPT_CHARS}
                        className={`w-full bg-transparent text-foreground placeholder:text-foreground/50 resize-none focus:outline-none ${minimal ? 'px-4 py-3 text-sm' : 'px-5 py-4 text-base'}`}
                        disabled={isBusy}
                        aria-label="Message input"
                    />

                    {/* Footer */}
                    <div className={`flex items-center justify-between px-3 py-2 border-t-2 border-primary/10 bg-muted/20 ${minimal ? 'rounded-b-lg' : 'rounded-b-xl'}`}>
                        <span className="text-[11px] text-muted-foreground">
                            {input.length > 0 ? `${input.length} chars` : 'Type / for commands, Shift + Enter for a new line'}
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

            {/* Start actions */}
            {!minimal && (
                <div className={`w-full shrink-0 grid gap-x-8 gap-y-5 sm:grid-cols-3 ${isLimitReached ? 'opacity-50 pointer-events-none' : ''}`}>
                    {START_GROUPS.map(g => (
                        <div key={g.title}>
                            <h2 className="text-xs font-medium text-muted-foreground mb-2">{g.title}</h2>
                            <ul className="divide-y divide-border/70 border-y border-border/70">
                                {g.items.map(it => {
                                    const cmd = SLASH_COMMANDS.find(c => c.cmd === it.cmd)!;
                                    return (
                                        <li key={it.label}>
                                            <button
                                                type="button"
                                                onClick={() => applyCommand(cmd)}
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

export default ChatInput;
