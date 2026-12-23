import { useState, useCallback, useEffect, useRef } from 'react';
import { AppState, ChatMessage, ModelId, ModelResponse, ChatSession, SendOptions, ChatSearchResult, StreamStep, MODELS } from '@/types/chat';
import CommandPalette from '@/components/CommandPalette';
import { PALETTE_EVENT, LEADERBOARD_EVENT, LIBRARY_EVENT, WIZARD_EVENT } from '@/lib/commands';
import LeaderboardDialog from '@/components/LeaderboardDialog';
import SnippetLibrary from '@/components/SnippetLibrary';
import SpecWizard from '@/components/SpecWizard';
import AppearanceDialog from '@/components/AppearanceDialog';
import OnboardingTour from '@/components/OnboardingTour';
import SapSystemBar from '@/components/SapSystemBar';
import { OPEN_APPEARANCE_EVENT } from '@/lib/appearance';
import { moveSystem } from '@/lib/sapSystems';
import {
    fetchSessions, createSession, deleteSession, renameSession,
    fetchSessionMessages, streamChatMessage, streamComparison,
    authLogout, getStoredUsername,
    remapConnection, searchChats, recordVote,
} from '@/lib/api';
import ChatInput from '@/components/ChatInput';
import ComparisonGrid from '@/components/ComparisonGrid';
import ActiveChat from '@/components/ActiveChat';
import AppBanner from '@/components/AppBanner';
import { refreshAppStatus, useAppStatus } from '@/lib/appStatus';
import Header from '@/components/Header';
import { useAutoLogout } from '@/hooks/useAutoLogout';
import { useToast } from '@/components/ui/use-toast';
import { Plus, MessageSquare, Trash2, Edit2, PanelLeftClose, PanelLeftOpen, Check, X, LogOut, Search } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useNavigate } from 'react-router-dom';

/** Marks the matched part of a search snippet. */
const Highlight = ({ text, query }: { text: string; query: string }) => {
    if (!query) return <>{text}</>;
    const i = text.toLowerCase().indexOf(query.toLowerCase());
    if (i === -1) return <>{text}</>;
    return <>{text.slice(0, i)}<mark className="bg-primary/25 text-foreground rounded-sm">{text.slice(i, i + query.length)}</mark>{text.slice(i + query.length)}</>;
};

const Index = () => {
    useAutoLogout(20);
    const navigate = useNavigate();
    const { toast } = useToast();

    const [sessions, setSessions] = useState<ChatSession[]>([]);
    const appStatus = useAppStatus();
    const appStatusRef = useRef(appStatus);
    appStatusRef.current = appStatus;
    const maxChats = appStatus?.limits?.maxChats ?? 0;
    // Chats added or deleted: re-read the limits (they can change in the admin portal too).
    useEffect(() => { refreshAppStatus(); }, [sessions.length]);
    const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
    const [sidebarOpen, setSidebarOpen] = useState(true);
    const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
    const [editTitle, setEditTitle] = useState('');
    const [appState, setAppState] = useState<AppState>('input');
    const [currentPrompt, setCurrentPrompt] = useState('');
    const [responses, setResponses] = useState<ModelResponse[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    /** An answer is still arriving (isLoading only covers the wait for the first word). */
    const [isStreaming, setIsStreaming] = useState(false);
    const [extractedText, setExtractedText] = useState<string | null>(null);
    const [showLimitPopup, setShowLimitPopup] = useState(false);
    const pendingStreamsRef = useRef(0);
    const [paletteOpen, setPaletteOpen] = useState(false);
    const [leaderboardOpen, setLeaderboardOpen] = useState(false);
    const [libraryOpen, setLibraryOpen] = useState(false);
    const [appearanceOpen, setAppearanceOpen] = useState(false);
    useEffect(() => {
        const on = () => setAppearanceOpen(true);
        window.addEventListener(OPEN_APPEARANCE_EVENT, on);
        return () => window.removeEventListener(OPEN_APPEARANCE_EVENT, on);
    }, []);
    const [wizard, setWizard] = useState<{ open: boolean; spec?: string }>({ open: false });

    useEffect(() => {
        const onBoard = () => setLeaderboardOpen(true);
        const onLib = () => setLibraryOpen(true);
        const onWiz = (e: Event) => setWizard({ open: true, spec: (e as CustomEvent<{ spec?: string }>).detail?.spec });
        window.addEventListener(LEADERBOARD_EVENT, onBoard);
        window.addEventListener(LIBRARY_EVENT, onLib);
        window.addEventListener(WIZARD_EVENT, onWiz);
        return () => {
            window.removeEventListener(LEADERBOARD_EVENT, onBoard);
            window.removeEventListener(LIBRARY_EVENT, onLib);
            window.removeEventListener(WIZARD_EVENT, onWiz);
        };
    }, []);

    // ── Blind comparison ──────────────────────────────────────────────────
    // With blind mode on, the two answers are shown as "Answer A / Answer B" in a random
    // order, and the model is revealed only after the user keeps one.
    const [blindMode, setBlindMode] = useState(() => {
        try { return localStorage.getItem('blindMode') === '1'; } catch { return false; }
    });
    const toggleBlind = useCallback(() => setBlindMode(b => {
        try { localStorage.setItem('blindMode', b ? '0' : '1'); } catch { /* storage unavailable */ }
        return !b;
    }), []);
    const [comparisonOrder, setComparisonOrder] = useState<ModelId[]>(['claude', 'gpt4o']);

    // Ctrl/Cmd + K opens the command palette (also from the start screen link).
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPaletteOpen(o => !o); }
        };
        const onOpen = () => setPaletteOpen(true);
        window.addEventListener('keydown', onKey);
        window.addEventListener(PALETTE_EVENT, onOpen);
        return () => { window.removeEventListener('keydown', onKey); window.removeEventListener(PALETTE_EVENT, onOpen); };
    }, []);

    /** Insert or update one step in a trail (same id = same step, new state). */
    const upsertStep = (steps: StreamStep[] | undefined, step: StreamStep): StreamStep[] => {
        const list = steps ? [...steps] : [];
        const k = list.findIndex(s => s.id === step.id);
        if (k === -1) list.push(step); else list[k] = step;
        return list;
    };
    const pendingSendRef = useRef<{ category: string; webSearch: boolean }>({ category: 'general', webSearch: false });

    // ── Smooth streaming ──────────────────────────────────────────────────
    // Tokens arrive many times per second; buffer them and apply once per frame
    // so long answers don't re-render React for every single token.
    const makeChunkBuffer = (apply: (text: string) => void) => {
        let pending = '';
        let frame: number | null = null;
        const flush = () => { frame = null; if (pending) { const t = pending; pending = ''; apply(t); } };
        return {
            push(t: string) { pending += t; if (frame === null) frame = requestAnimationFrame(flush); },
            flush() { if (frame !== null) cancelAnimationFrame(frame); flush(); },
            drop() { if (frame !== null) cancelAnimationFrame(frame); frame = null; pending = ''; }
        };
    };

    // Last category / web-search choice per chat, reused by Regenerate and Edit.
    const lastSendRef = useRef(new Map<string, { category: string; webSearch: boolean }>());

    // ── Chat search ───────────────────────────────────────────────────────
    const [searchQuery, setSearchQuery] = useState('');
    const [searchHits, setSearchHits] = useState<ChatSearchResult[] | null>(null);
    const [searching, setSearching] = useState(false);
    useEffect(() => {
        const q = searchQuery.trim();
        if (q.length < 2) { setSearchHits(null); setSearching(false); return; }
        setSearching(true);
        let cancelled = false;
        const t = setTimeout(async () => {
            try {
                const hits = await searchChats(q);
                if (!cancelled) setSearchHits(hits);
            } catch (err) {
                console.error('[Index] searchChats:', err);
                if (!cancelled) setSearchHits([]);
            } finally {
                if (!cancelled) setSearching(false);
            }
        }, 300);
        return () => { cancelled = true; clearTimeout(t); };
    }, [searchQuery]);

    // ── SAP connection state ───────────────────────────────────────────────
    // tempConnectionId: a client-generated UUID used when the user connects to
    // SAP before any DB session exists. As soon as createSession() returns the
    // real UUID we call remapConnection(tempId → realId) and clear this.
    const [tempConnectionId, setTempConnectionId] = useState<string | null>(null);

    // connectedSessionIds: set of real DB session UUIDs that currently have an
    // active SAP bridge connection.
    const [connectedSessionIds, setConnectedSessionIds] = useState<Set<string>>(new Set());

    useEffect(() => { loadSessions(); }, []);

    const loadSessions = async () => {
        try {
            const fetched = await fetchSessions();
            setSessions(fetched.map((s: any) => ({ ...s, messages: s.messages || [] })));
        } catch (err: any) {
            console.error('[Index] loadSessions:', err);
            toast({
                title: 'Could not load chat sessions',
                description: err?.message || 'Please refresh the page.',
                variant: 'destructive'
            });
        }
    };

    const activeSession = sessions.find(s => s.ID === activeSessionId) ?? null;

    const handleNewChat = useCallback(() => {
        setAppState('input');
        setActiveSessionId(null);
        setCurrentPrompt('');
        setResponses([]);
        setExtractedText(null);
        // Don't clear tempConnectionId here — user may have already connected SAP
        // before deciding to start fresh. Let them reuse the temp connection.
    }, []);

    const handleLogout = useCallback(async () => {
        try { await authLogout(); } catch { /* best effort */ }
        navigate('/login', { replace: true });
    }, [navigate]);

    const handleSelectSession = useCallback(async (sessionId: string) => {
        setActiveSessionId(sessionId);
        setAppState('active-chat');
        setExtractedText(null);
        const session = sessions.find(s => s.ID === sessionId);
        if (session && (!session.messages || session.messages.length === 0)) {
            setIsLoading(true);
            try {
                const messages = await fetchSessionMessages(sessionId);
                setSessions(prev => prev.map(s =>
                    s.ID === sessionId ? { ...s, messages: messages || [] } : s
                ));
            } catch (err: any) {
                console.error('[Index] fetchSessionMessages:', err);
                toast({
                    title: 'Could not load this conversation',
                    description: err?.message || 'Please try selecting it again.',
                    variant: 'destructive'
                });
            } finally {
                setIsLoading(false);
            }
        }
    }, [sessions]);

    const handleDeleteSession = useCallback(async (e: React.MouseEvent, sessionId: string) => {
        e.stopPropagation();
        try {
            await deleteSession(sessionId);
            setSessions(prev => prev.filter(s => s.ID !== sessionId));
            setConnectedSessionIds(prev => { const n = new Set(prev); n.delete(sessionId); return n; });
            if (activeSessionId === sessionId) handleNewChat();
        } catch (err: any) {
            console.error('[Index] deleteSession:', err);
            toast({
                title: 'Could not delete chat',
                description: err?.message || 'Please try again.',
                variant: 'destructive'
            });
        }
    }, [activeSessionId, handleNewChat]);

    const startRename = useCallback((e: React.MouseEvent, session: ChatSession) => {
        e.stopPropagation();
        setEditingSessionId(session.ID);
        setEditTitle(session.title);
    }, []);

    const cancelRename = useCallback((e: React.MouseEvent) => {
        e.stopPropagation();
        setEditingSessionId(null);
        setEditTitle('');
    }, []);

    const saveRename = useCallback(async (e: React.MouseEvent | React.KeyboardEvent, sessionId: string) => {
        e.stopPropagation?.();
        const trimmed = editTitle.trim();
        if (!trimmed) return;
        try {
            await renameSession(sessionId, trimmed);
            setSessions(prev => prev.map(s => s.ID === sessionId ? { ...s, title: trimmed } : s));
            setEditingSessionId(null);
        } catch (err: any) {
            console.error('[Index] renameSession:', err);
            toast({
                title: 'Could not rename chat',
                description: err?.message || 'Please try again.',
                variant: 'destructive'
            });
        }
    }, [editTitle]);

    // ── SAP connection callbacks ──────────────────────────────────────────

    /**
     * Called by ChatInput / SAPConnectionModal when a connection succeeds.
     * In pre-session mode (appState === 'input') the connectedId will be the
     * tempId we passed down; we record it so handleAccept can remap it.
     */
    const handleSapConnected = useCallback((connectedId: string) => {
        if (appState === 'input' || appState === 'comparison') {
            // Pre-session: store temp ID, it will be remapped in handleAccept
            setTempConnectionId(connectedId);
        } else {
            // Active chat: connectedId is the real session UUID
            setConnectedSessionIds(prev => new Set([...prev, connectedId]));
        }
    }, [appState]);

    const handleSapDisconnected = useCallback(() => {
        if (activeSessionId) {
            setConnectedSessionIds(prev => { const n = new Set(prev); n.delete(activeSessionId); return n; });
        }
    }, [activeSessionId]);

    // ── Generate a stable tempId for the pre-session flow ─────────────────
    // We use a ref so it stays the same across re-renders within one "new chat"
    // session, and only changes when the user explicitly starts over.
    const tempIdRef = useRef<string>(crypto.randomUUID());
    const refreshTempId = useCallback(() => {
        tempIdRef.current = crypto.randomUUID();
        setTempConnectionId(null);
    }, []);

    const handleNewChatWithRefresh = useCallback(() => {
        handleNewChat();
        refreshTempId();
    }, [handleNewChat, refreshTempId]);

    // ── Initial prompt (comparison screen) ───────────────────────────────
    const handleInitialPrompt = useCallback((
        prompt: string, category: string, incomingText: string | null, options: SendOptions = {}
    ) => {
        pendingSendRef.current = { category, webSearch: !!options.webSearch };
        setCurrentPrompt(prompt);
        setExtractedText(incomingText);
        setAppState('comparison');
        setIsLoading(true);
        setResponses([]);
        setComparisonOrder(Math.random() < 0.5 ? ['claude', 'gpt4o'] : ['gpt4o', 'claude']);

        const models: ModelId[] = ['gpt4o', 'claude'];
        pendingStreamsRef.current = models.length;
        const off = appStatusRef.current?.disabledModels ?? [];

        const checkDone = () => {
            pendingStreamsRef.current--;
            if (pendingStreamsRef.current <= 0) setIsLoading(false);
        };

        models.forEach(modelId => {
            const setText = (update: (t: string) => string, streaming = true) => setResponses(prev => {
                const exists = prev.find(r => r.modelId === modelId);
                if (exists) return prev.map(r => r.modelId === modelId ? { ...r, content: update(r.content), streaming } : r);
                return [...prev, { modelId, content: update(''), latency: 0, error: '', streaming }];
            });
            // Switched off in the admin portal: say so instead of sending a request that would be refused.
            if (off.includes(modelId)) {
                setText(() => 'This model is temporarily switched off by your administrator. Use the other answer, or try again later.', false);
                checkDone();
                return;
            }
            const buffer = makeChunkBuffer(text => setText(t => t + text));
            streamComparison(modelId, prompt, category, incomingText, (status, content, step) => {
                if (status === 'step' && step) {
                    setResponses(prev => {
                        const exists = prev.find(r => r.modelId === modelId);
                        if (exists) return prev.map(r => r.modelId === modelId ? { ...r, steps: upsertStep(r.steps, step) } : r);
                        return [...prev, { modelId, content: '', latency: 0, error: '', streaming: true, steps: [step] }];
                    });
                } else if (status === 'chunk' && content) {
                    setIsLoading(false);
                    buffer.push(content);
                } else if (status === 'reset') {
                    buffer.drop();
                    setText(() => '');
                } else if (status === 'error') {
                    buffer.drop();
                    const errContent = content || 'model is not available at the moment';
                    setResponses(prev => {
                        const exists = prev.find(r => r.modelId === modelId);
                        if (exists) return prev.map(r => r.modelId === modelId ? { ...r, content: errContent } : r);
                        return [...prev, { modelId, content: errContent, latency: 0, error: '' }];
                    });
                    checkDone();
                } else if (status === 'done') {
                    buffer.flush();
                    setText(t => t, false);
                    checkDone();
                }
            }, tempConnectionId, { webSearch: options.webSearch });
        });
    }, [tempConnectionId]);

    // ── Accept a model response → create session, remap SAP if needed ─────
    const handleAccept = useCallback(async (modelId: ModelId) => {
        const response = responses.find(r => r.modelId === modelId);
        if (!response) return;
        // Which answer was kept feeds the model leaderboard (best-effort, never blocks).
        const other = responses.find(r => r.modelId !== modelId && r.content && !r.streaming);
        if (other) {
            recordVote({
                category: pendingSendRef.current.category, winner: modelId, loser: other.modelId,
                blind: blindMode, promptChars: currentPrompt.length,
            }).catch(err => console.warn('[Index] recordVote:', err?.message));
        }
        if (blindMode) toast({ title: `You kept ${MODELS[modelId]?.name || modelId}'s answer`, description: 'Blind mode hid the model names until now.' });
        const title = currentPrompt.length > 50 ? currentPrompt.slice(0, 50) + '…' : currentPrompt;
        try {
            const newSession = await createSession(title, modelId, [
                { role: 'user', content: currentPrompt, modelId, timestamp: undefined },
                { role: 'assistant', content: response.content, modelId, timestamp: undefined }
            ], extractedText);

            // If the user connected SAP before this session existed, migrate the
            // in-memory bridge from the temp ID to the real session UUID.
            const currentTempId = tempConnectionId; // only real connections, no ref fallback
            if (currentTempId) {
                try {
                    const result = await remapConnection(currentTempId, newSession.ID);
                    moveSystem(currentTempId, newSession.ID);
                    // remapConnection resolves 'no-op: tempId had no active session' on a
                    // no-op instead of throwing — only mark connected if it actually remapped.
                    if (!result?.startsWith('no-op')) {
                        setConnectedSessionIds(prev => new Set([...prev, newSession.ID]));
                    }
                } catch (remapErr) {
                    console.warn('[Index] remapConnection failed:', remapErr?.message);
                } finally {
                    setTempConnectionId(null);
                    refreshTempId();
                }
            }

            // Backend now returns the just-inserted messages, but fetch explicitly
            // as a safety net in case that ever regresses (mirrors handleSelectSession).
            let initialMessages = newSession.messages || [];
            if (initialMessages.length === 0) {
                try {
                    initialMessages = await fetchSessionMessages(newSession.ID);
                } catch (fetchErr) {
                    console.error('[Index] fetchSessionMessages after createSession:', fetchErr);
                }
            }

            setSessions(prev => [{ ...newSession, messages: initialMessages }, ...prev]);
            lastSendRef.current.set(newSession.ID, pendingSendRef.current);
            setActiveSessionId(newSession.ID);
            setAppState('active-chat');
        } catch (err: any) {
            console.error('[Index] createSession:', err);
            toast({
                title: 'Could not start chat',
                description: err?.message || 'Please try again.',
                variant: 'destructive'
            });
        }
    }, [responses, currentPrompt, extractedText, tempConnectionId, refreshTempId, blindMode]);
    // ── Chat message handler ──────────────────────────────────────────────

    /** Stream an answer into the active chat. `baseMessages` = what the chat shows before the answer. */
    const runChatStream = useCallback(async (
        sessionId: string, model: ModelId, baseMessages: ChatMessage[],
        prompt: string, category: string, currentExtractedText: string | null,
        options: { regenerate?: boolean; editMessageId?: string; webSearch?: boolean }
    ) => {
        setSessions(prev => prev.map(s => (s.ID === sessionId ? { ...s, messages: baseMessages } : s)));
        setIsLoading(true);
        setIsStreaming(true);

        const setAssistantText = (update: (prevText: string) => string) => {
            setSessions(prev => prev.map(s => {
                if (s.ID !== sessionId) return s;
                const msgs = [...(s.messages || [])];
                const lastMsg = msgs[msgs.length - 1];
                if (lastMsg?.role === 'assistant' && !lastMsg.ID) {
                    return { ...s, messages: [...msgs.slice(0, -1), { ...lastMsg, content: update(lastMsg.content) }] };
                }
                const newMsg: ChatMessage = {
                    role: 'assistant', content: update(''), modelId: model,
                    createdAt: new Date().toISOString(), timestamp: undefined
                };
                return { ...s, messages: [...msgs, newMsg] };
            }));
        };
        const buffer = makeChunkBuffer(text => setAssistantText(prevText => prevText + text));
        let trail: StreamStep[] = [];
        const setAssistantSteps = (steps: StreamStep[]) => setSessions(prev => prev.map(s => {
            if (s.ID !== sessionId) return s;
            const msgs = [...(s.messages || [])];
            const lastMsg = msgs[msgs.length - 1];
            if (lastMsg?.role === 'assistant' && !lastMsg.ID) {
                return { ...s, messages: [...msgs.slice(0, -1), { ...lastMsg, steps }] };
            }
            const newMsg: ChatMessage = {
                role: 'assistant', content: '', modelId: model, steps,
                createdAt: new Date().toISOString(), timestamp: undefined
            };
            return { ...s, messages: [...msgs, newMsg] };
        }));

        await streamChatMessage(
            sessionId, model, prompt, category, currentExtractedText,
            (status, content, step) => {
                if (status === 'step' && step) {
                    setIsLoading(false);
                    trail = upsertStep(trail, step);
                    setAssistantSteps(trail);
                } else if (status === 'thinking') {
                    setIsLoading(true);
                } else if (status === 'chunk' && content) {
                    setIsLoading(false);
                    buffer.push(content);
                } else if (status === 'reset') {
                    buffer.drop();
                    setAssistantText(() => '');
                } else if (status === 'done') {
                    buffer.flush();
                    setIsLoading(false);
                    setIsStreaming(false);
                    (async () => {
                        try {
                            const messages: ChatMessage[] = await fetchSessionMessages(sessionId) || [];
                            // Keep this answer's progress trail (it isn't stored on the server).
                            if (trail.length) {
                                for (let k = messages.length - 1; k >= 0; k--) {
                                    if (messages[k].role === 'assistant') { messages[k] = { ...messages[k], steps: trail }; break; }
                                }
                            }
                            setSessions(prev => prev.map(s => {
                                if (s.ID !== sessionId) return s;
                                // Earlier answers keep the trails they already had.
                                const old = new Map((s.messages || []).filter(m => m.ID && m.steps).map(m => [m.ID!, m.steps!]));
                                return { ...s, messages: messages.map(m => (m.ID && old.has(m.ID) && !m.steps ? { ...m, steps: old.get(m.ID) } : m)) };
                            }));
                        } catch (err) {
                            console.error('[Index] refetch messages after stream:', err);
                        }
                    })();
                } else if (status === 'error') {
                    buffer.drop();
                    setIsLoading(false);
                    setIsStreaming(false);
                    // Detect the prompt-limit error from the backend and show a
                    // dedicated popup instead of a generic error message in chat.
                    const isLimitError = content?.includes('Maximum prompt limit') ||
                        content?.includes('start a new chat');
                    if (isLimitError) {
                        setShowLimitPopup(true);
                        return;
                    }
                    setAssistantText(() => content || 'An error occurred. Please try again.');
                }
            },
            options
        );
    }, []);

    // ── Chat message handler ──────────────────────────────────────────────
    const handleChatMessage = useCallback(async (
        prompt: string, category: string, currentExtractedText: string | null, options: SendOptions = {}
    ) => {
        if (!activeSessionId || !activeSession?.selectedModel || isStreaming) return;
        lastSendRef.current.set(activeSessionId, { category, webSearch: !!options.webSearch });
        const userMsg: ChatMessage = {
            role: 'user', content: prompt,
            modelId: activeSession.selectedModel,
            createdAt: new Date().toISOString(), timestamp: undefined
        };
        await runChatStream(activeSessionId, activeSession.selectedModel, [...(activeSession.messages || []), userMsg],
            prompt, category, currentExtractedText, { webSearch: options.webSearch });
    }, [activeSessionId, activeSession, isStreaming, runChatStream]);

    // ── Regenerate the last answer ────────────────────────────────────────
    const handleRegenerate = useCallback(async () => {
        if (!activeSessionId || !activeSession?.selectedModel || isLoading || isStreaming) return;
        const msgs = activeSession.messages || [];
        let lastUser = -1;
        for (let k = msgs.length - 1; k >= 0; k--) if (msgs[k].role === 'user') { lastUser = k; break; }
        if (lastUser === -1) return;
        const last = lastSendRef.current.get(activeSessionId) || { category: 'general', webSearch: false };
        await runChatStream(activeSessionId, activeSession.selectedModel, msgs.slice(0, lastUser + 1),
            '', last.category, null, { regenerate: true, webSearch: last.webSearch });
    }, [activeSessionId, activeSession, isLoading, isStreaming, runChatStream]);

    // ── Edit a sent message and answer again ──────────────────────────────
    const handleEditMessage = useCallback(async (messageId: string, newPrompt: string) => {
        if (!activeSessionId || !activeSession?.selectedModel || isLoading || isStreaming) return;
        const msgs = activeSession.messages || [];
        const idx = msgs.findIndex(m => m.ID === messageId);
        if (idx === -1) return;
        const last = lastSendRef.current.get(activeSessionId) || { category: 'general', webSearch: false };
        const edited: ChatMessage = { ...msgs[idx], ID: undefined, content: newPrompt, createdAt: new Date().toISOString() };
        await runChatStream(activeSessionId, activeSession.selectedModel, [...msgs.slice(0, idx), edited],
            newPrompt, last.category, null, { editMessageId: messageId, webSearch: last.webSearch });
    }, [activeSessionId, activeSession, isLoading, isStreaming, runChatStream]);

    return (
        <div className="flex flex-col h-screen h-dvh w-full bg-background overflow-hidden font-sans">

            {/* ── Prompt-limit popup ─────────────────────────────────────────── */}
            <Dialog open={showLimitPopup} onOpenChange={setShowLimitPopup}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>Message Limit Reached</DialogTitle>
                    </DialogHeader>
                    <p className="text-sm text-muted-foreground py-2">
                        You've reached the maximum of 20 messages for this chat session.
                        Please start a new workspace to continue.
                    </p>
                    <DialogFooter className="flex gap-2">
                        <Button variant="outline" onClick={() => setShowLimitPopup(false)}>
                            Dismiss
                        </Button>
                        <Button onClick={() => { setShowLimitPopup(false); handleNewChatWithRefresh(); }}>
                            Start New Workspace
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
            <Header />
            <AppBanner />
            <LeaderboardDialog open={leaderboardOpen} onOpenChange={setLeaderboardOpen} />
            <AppearanceDialog open={appearanceOpen} onOpenChange={setAppearanceOpen} />
            <OnboardingTour autoStart={appState === 'input'} />
            <SnippetLibrary open={libraryOpen} onOpenChange={setLibraryOpen} />
            <SpecWizard open={wizard.open} initialSpec={wizard.spec} onOpenChange={o => setWizard(w => ({ ...w, open: o }))} />
            <CommandPalette
                open={paletteOpen}
                onOpenChange={setPaletteOpen}
                sessions={sessions}
                onSelectSession={handleSelectSession}
                onNewChat={handleNewChatWithRefresh}
            />
            <div className="flex flex-1 overflow-hidden">

                {/* ── Sidebar ─────────────────────────────────────────────── */}
                <aside className={`bg-card border-r border-border transition-all duration-300 flex flex-col
                    ${sidebarOpen ? 'w-64 opacity-100' : 'w-0 opacity-0 overflow-hidden'}`}
                    aria-label="Chat sessions sidebar"
                >
                    <div className="p-4 shrink-0">
                        <button
                            onClick={handleNewChatWithRefresh}
                            className="flex items-center justify-center gap-2 w-full px-4 py-2 text-sm font-medium bg-primary text-primary-foreground rounded-md hover:bg-primary/90 shadow-sm transition-colors"
                        >
                            <Plus className="w-4 h-4" /> New Workspace
                        </button>
                    </div>

                    <div className="px-3 pb-2 shrink-0">
                        <div className="relative mb-3">
                            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                            <input
                                value={searchQuery}
                                onChange={e => setSearchQuery(e.target.value)}
                                onKeyDown={e => e.key === 'Escape' && setSearchQuery('')}
                                placeholder="Search chats…"
                                aria-label="Search chats"
                                className="w-full bg-background text-foreground border border-border rounded-md pl-8 pr-7 py-1.5 text-xs outline-none focus:border-primary"
                            />
                            {searchQuery && (
                                <button onClick={() => setSearchQuery('')} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                                    <X className="w-3.5 h-3.5" />
                                </button>
                            )}
                        </div>
                        <h3 className="flex items-baseline justify-between text-xs font-medium text-muted-foreground mb-2 px-2">
                            <span>{searchHits !== null || searching ? 'Search results' : 'Recent chats'}</span>
                            {maxChats > 0 && searchHits === null && !searching && (
                                <span className={`tabular-nums font-normal ${sessions.length >= maxChats ? 'text-unverified' : ''}`}
                                    title={`You can keep up to ${maxChats} chats. Delete an older chat to make room.`}>
                                    {sessions.length} of {maxChats}
                                </span>
                            )}
                        </h3>
                    </div>

                    {(searchHits !== null || searching) && (
                        <div className="flex-1 overflow-y-auto px-2 space-y-1 pb-4">
                            {searching && <p className="text-xs text-muted-foreground px-3 py-2">Searching…</p>}
                            {!searching && searchHits?.length === 0 && (
                                <p className="text-xs text-muted-foreground px-3 py-4 text-center">No chats match "{searchQuery.trim()}".</p>
                            )}
                            {!searching && searchHits?.map((hit, k) => (
                                <button
                                    key={`${hit.sessionId}-${hit.messageId ?? 'title'}-${k}`}
                                    onClick={() => { handleSelectSession(hit.sessionId); }}
                                    className={`w-full text-left px-3 py-2 rounded-md transition-colors hover:bg-muted/60 ${activeSessionId === hit.sessionId ? 'bg-muted' : ''}`}
                                >
                                    <span className="block truncate text-xs font-medium text-foreground">{hit.title || 'Untitled chat'}</span>
                                    {hit.snippet && (
                                        <span className="block text-[11px] text-muted-foreground line-clamp-2">
                                            <span className="uppercase text-[9px] mr-1">{hit.role === 'user' ? 'You' : 'AI'}:</span>
                                            <Highlight text={hit.snippet} query={searchQuery.trim()} />
                                        </span>
                                    )}
                                </button>
                            ))}
                        </div>
                    )}

                    <div className={`flex-1 overflow-y-auto px-2 space-y-0.5 pb-4 ${searchHits !== null || searching ? 'hidden' : ''}`}>
                        {sessions.length === 0 && (
                            <p className="text-xs text-muted-foreground px-3 py-4 text-center">
                                No sessions yet. Start a new workspace!
                            </p>
                        )}
                        {sessions.map(session => (
                            <div
                                key={session.ID}
                                role="button"
                                tabIndex={0}
                                onClick={() => handleSelectSession(session.ID)}
                                onKeyDown={e => e.key === 'Enter' && handleSelectSession(session.ID)}
                                className={`flex items-center justify-between w-full px-3 py-2 text-sm rounded-md transition-colors group cursor-pointer
                                    ${activeSessionId === session.ID
                                        ? 'bg-muted text-foreground font-medium'
                                        : 'hover:bg-muted/50 text-muted-foreground hover:text-foreground'}`}
                            >
                                {editingSessionId === session.ID ? (
                                    <div className="flex items-center gap-1 w-full">
                                        <input
                                            autoFocus
                                            value={editTitle}
                                            onChange={e => setEditTitle(e.target.value)}
                                            onClick={e => e.stopPropagation()}
                                            onKeyDown={e => {
                                                e.stopPropagation();
                                                if (e.key === 'Enter') saveRename(e, session.ID);
                                                if (e.key === 'Escape') cancelRename(e as any);
                                            }}
                                            maxLength={100}
                                            className="flex-1 min-w-0 bg-background text-foreground border border-border rounded-sm px-2 py-1 text-xs outline-none"
                                        />
                                        <button onClick={e => saveRename(e, session.ID)} className="text-pass hover:text-pass p-0.5 shrink-0"><Check className="w-3.5 h-3.5" /></button>
                                        <button onClick={cancelRename} className="text-destructive hover:text-fail p-0.5 shrink-0"><X className="w-3.5 h-3.5" /></button>
                                    </div>
                                ) : (
                                    <>
                                        <div className="flex items-center gap-2 overflow-hidden flex-1 min-w-0">
                                            <MessageSquare className="w-3.5 h-3.5 shrink-0 opacity-70" />
                                            <span className="truncate text-xs">{session.title}</span>
                                            {/* Green dot for sessions with an active SAP connection */}
                                            {connectedSessionIds.has(session.ID) && (
                                                <span className="w-1.5 h-1.5 rounded-full bg-pass shrink-0" title="SAP Connected" />
                                            )}
                                        </div>
                                        <div className="flex items-center opacity-0 group-hover:opacity-100 transition-opacity shrink-0 ml-1">
                                            <button onClick={e => startRename(e, session)} title="Rename" className="hover:text-primary p-0.5"><Edit2 className="w-3.5 h-3.5" /></button>
                                            <button onClick={e => handleDeleteSession(e, session.ID)} title="Delete" className="hover:text-destructive p-0.5"><Trash2 className="w-3.5 h-3.5" /></button>
                                        </div>
                                    </>
                                )}
                            </div>
                        ))}
                    </div>

                    <div className="p-3 border-t border-border shrink-0">
                        <button
                            onClick={handleLogout}
                            className="flex items-center gap-2 w-full px-3 py-2 text-xs text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-md transition-colors"
                        >
                            <LogOut className="w-3.5 h-3.5" />
                            Sign Out ({getStoredUsername()?.split('@')[0]})
                        </button>
                    </div>
                </aside>

                {/* ── Main content ─────────────────────────────────────────── */}
                <main className="flex-1 flex flex-col min-w-0 bg-background overflow-hidden">
                    <header className="flex items-center justify-between px-4 py-3 short:py-1 border-b border-border h-14 short:h-10 shrink-0 bg-card z-10 shadow-sm">
                        <div className="flex items-center gap-3">
                            <button
                                onClick={() => setSidebarOpen(o => !o)}
                                aria-label={sidebarOpen ? 'Close sidebar' : 'Open sidebar'}
                                className="text-muted-foreground hover:text-foreground p-1 rounded-md hover:bg-muted transition-colors"
                            >
                                {sidebarOpen ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
                            </button>
                            <div className="h-4 w-px bg-border" />
                            <span className="text-sm font-medium text-foreground truncate max-w-[40ch]">
                                {appState === 'active-chat' && activeSession ? activeSession.title : appState === 'comparison' ? 'Compare answers' : 'New chat'}
                            </span>
                        </div>
                    </header>

                    <div className="flex-1 overflow-hidden relative">
                        {appState === 'input' && (
                            <div className="h-full flex flex-col overflow-y-auto">
                                <SapSystemBar connectionId={tempConnectionId} connected={!!tempConnectionId} />
                                <div className="m-auto w-full p-4 sm:p-8">
                                    <ChatInput
                                        onSubmit={handleInitialPrompt}
                                        isLoading={isLoading}
                                        sapSessionId={tempIdRef.current}
                                        isSapConnected={!!tempConnectionId}
                                        onSapConnected={handleSapConnected}
                                        recentChats={sessions}
                                        onOpenChat={handleSelectSession}
                                        isLimitReached={!!appStatus?.maintenance?.on}
                                        limitMessage={appStatus?.maintenance?.message}
                                        footerNote={maxChats > 0 && sessions.length >= maxChats ? `All ${maxChats} chats used: delete one to keep a new answer` : undefined}
                                        userName={getStoredUsername()}
                                    />
                                </div>
                            </div>
                        )}
                        {appState === 'comparison' && (
                            <div className="h-full p-4 sm:p-6 bg-muted/20 overflow-hidden">
                                <ComparisonGrid
                                    responses={responses}
                                    isLoading={isLoading}
                                    onAccept={handleAccept}
                                    prompt={currentPrompt}
                                    blind={blindMode}
                                    onToggleBlind={toggleBlind}
                                    order={comparisonOrder}
                                />
                            </div>
                        )}
                        {appState === 'active-chat' && activeSession && (
                            <div className="h-full overflow-hidden bg-muted/10 pb-2">
                                {/* key = session id so an attachment (and its PII choices) never leaks into another chat */}
                                <ActiveChat
                                    key={activeSession.ID}
                                    chatId={activeSession.ID}
                                    modelId={activeSession.selectedModel}
                                    messages={(activeSession.messages || []).map(m => ({
                                        ...m,
                                        timestamp: m.timestamp || new Date(m.createdAt || Date.now())
                                    }))}
                                    onSendMessage={handleChatMessage}
                                    onRegenerate={handleRegenerate}
                                    onEditMessage={handleEditMessage}
                                    title={activeSession.title}
                                    onBack={handleNewChatWithRefresh}
                                    isLoading={isLoading}
                                    isStreaming={isStreaming}
                                    isSapConnected={connectedSessionIds.has(activeSession.ID)}
                                    onSapConnected={handleSapConnected}
                                    onSapDisconnected={handleSapDisconnected}
                                />
                            </div>
                        )}
                    </div>
                </main>
            </div>
        </div>
    );
};

export default Index;
