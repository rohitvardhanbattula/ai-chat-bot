import { useEffect, useState } from 'react';
import { MessageSquare, Plus, Search, TerminalSquare } from 'lucide-react';
import {
    CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator,
} from '@/components/ui/command';
import { searchChats } from '@/lib/api';
import { SLASH_COMMANDS, insertIntoComposer } from '@/lib/commands';
import type { ChatSearchResult, ChatSession } from '@/types/chat';

interface CommandPaletteProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    sessions: ChatSession[];
    onSelectSession: (id: string) => void;
    onNewChat: () => void;
}

/** Ctrl/Cmd + K: start a chat, jump to a chat, search messages, or start from a command. */
export default function CommandPalette({ open, onOpenChange, sessions, onSelectSession, onNewChat }: CommandPaletteProps) {
    const [query, setQuery] = useState('');
    const [hits, setHits] = useState<ChatSearchResult[]>([]);

    useEffect(() => { if (!open) { setQuery(''); setHits([]); } }, [open]);

    useEffect(() => {
        const q = query.trim();
        if (q.length < 2) { setHits([]); return; }
        let cancelled = false;
        const t = setTimeout(() => {
            searchChats(q).then(r => { if (!cancelled) setHits(r.slice(0, 8)); }).catch(() => { if (!cancelled) setHits([]); });
        }, 250);
        return () => { cancelled = true; clearTimeout(t); };
    }, [query]);

    const run = (fn: () => void) => { onOpenChange(false); setTimeout(fn, 0); };

    return (
        <CommandDialog open={open} onOpenChange={onOpenChange}>
            <CommandInput placeholder="Search chats or type a command…" value={query} onValueChange={setQuery} />
            <CommandList>
                <CommandEmpty>Nothing matches. Try another word.</CommandEmpty>
                {hits.length > 0 && (
                    <>
                        <CommandGroup heading="Found in your chats">
                            {hits.map((h, i) => (
                                <CommandItem key={`${h.sessionId}-${i}`} value={`${h.title} ${h.snippet || ''} ${query}`}
                                    onSelect={() => run(() => onSelectSession(h.sessionId))}>
                                    <Search className="mr-2" />
                                    <span className="min-w-0">
                                        <span className="block truncate text-sm">{h.title || 'Untitled chat'}</span>
                                        {h.snippet && <span className="block truncate text-xs text-muted-foreground">{h.snippet}</span>}
                                    </span>
                                </CommandItem>
                            ))}
                        </CommandGroup>
                        <CommandSeparator />
                    </>
                )}
                <CommandGroup heading="Actions">
                    <CommandItem value="new chat start" onSelect={() => run(onNewChat)}>
                        <Plus className="mr-2" /> New chat
                    </CommandItem>
                </CommandGroup>
                <CommandGroup heading="Start with a command">
                    {SLASH_COMMANDS.map(c => (
                        <CommandItem key={c.cmd} value={`${c.cmd} ${c.label} ${c.description}`}
                            onSelect={() => run(() => insertIntoComposer(c.template, c.category))}>
                            <TerminalSquare className="mr-2" />
                            <span className="font-mono text-xs mr-2 text-muted-foreground">{c.cmd}</span>
                            {c.label}
                        </CommandItem>
                    ))}
                </CommandGroup>
                <CommandSeparator />
                <CommandGroup heading="Recent chats">
                    {sessions.slice(0, 8).map(s => (
                        <CommandItem key={s.ID} value={`chat ${s.title} ${s.ID}`} onSelect={() => run(() => onSelectSession(s.ID))}>
                            <MessageSquare className="mr-2" />
                            <span className="truncate">{s.title}</span>
                        </CommandItem>
                    ))}
                </CommandGroup>
            </CommandList>
        </CommandDialog>
    );
}
