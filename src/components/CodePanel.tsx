import { useEffect, useMemo, useState } from 'react';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { vscDarkPlus } from 'react-syntax-highlighter/dist/esm/styles/prism';
import { diffLines } from 'diff';
import { BookmarkPlus, Check, Copy, Download, FileArchive, GitCompare, PackageOpen, X } from 'lucide-react';
import { SaveSnippetDialog } from './SnippetLibrary';
import type { AbapObject } from '@/lib/abapObjects';
import { TYPE_LABEL } from '@/lib/abapObjects';
import { downloadAbapGitZip, downloadPlainZip, downloadText, fileNameFor } from '@/lib/abapgit';
import type { Verification } from '@/lib/verification';
import VerificationBar from './VerificationBar';

interface CodePanelProps {
    objects: AbapObject[];
    /** Same-named objects from the previous answer, for "Compare with previous". */
    previous: Map<string, AbapObject>;
    verification: Verification | null;
    /** e.g. "Answer from 14:32" */
    caption: string;
    onClose: () => void;
}

const highlighterStyle = {
    margin: 0, borderRadius: 0, background: 'transparent',
    fontSize: '0.8rem', lineHeight: '1.55', padding: '0.75rem 0',
};

function DiffView({ before, after }: { before: string; after: string }) {
    const parts = useMemo(() => diffLines(before, after), [before, after]);
    const added = parts.filter(p => p.added).reduce((n, p) => n + (p.count || 0), 0);
    const removed = parts.filter(p => p.removed).reduce((n, p) => n + (p.count || 0), 0);
    return (
        <div className="font-mono text-[0.8rem] leading-[1.55] py-3">
            <p className="px-4 pb-2 text-xs text-muted-foreground font-sans">
                <span className="text-pass">{added} line{added === 1 ? '' : 's'} added</span>,{' '}
                <span className="text-fail">{removed} removed</span> compared with the previous answer
            </p>
            {parts.map((p, i) => p.value.replace(/\n$/, '').split('\n').map((line, j) => (
                <div
                    key={`${i}-${j}`}
                    className={`px-4 whitespace-pre ${p.added ? 'bg-pass/15 text-foreground' : p.removed ? 'bg-fail/15 text-muted-foreground line-through decoration-fail/40' : 'text-muted-foreground'}`}
                >
                    <span className="select-none inline-block w-4 opacity-60">{p.added ? '+' : p.removed ? '−' : ' '}</span>{line}
                </div>
            )))}
        </div>
    );
}

export default function CodePanel({ objects, previous, verification, caption, onClose }: CodePanelProps) {
    const [activeKey, setActiveKey] = useState(objects[0]?.key);
    const [showDiff, setShowDiff] = useState(false);
    const [copied, setCopied] = useState(false);
    const [zipMenu, setZipMenu] = useState(false);
    const [notice, setNotice] = useState<string | null>(null);
    const [saving, setSaving] = useState<AbapObject | null>(null);

    useEffect(() => {
        if (!objects.some(o => o.key === activeKey)) setActiveKey(objects[0]?.key);
    }, [objects, activeKey]);

    const active = objects.find(o => o.key === activeKey) || objects[0];
    const prev = active ? previous.get(active.key) : undefined;
    const canDiff = !!prev && prev.source !== active?.source;
    useEffect(() => { if (!canDiff) setShowDiff(false); }, [canDiff]);

    if (!active) return null;

    const copy = async () => {
        await navigator.clipboard.writeText(active.source);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
    };

    const abapGit = async () => {
        setZipMenu(false);
        const skipped = await downloadAbapGitZip(objects);
        setNotice(skipped.length
            ? `${skipped.join(', ')} ${skipped.length === 1 ? 'is' : 'are'} in other/ as plain source: abapGit format covers classes, interfaces, programs and CDS views.`
            : 'Import in abapGit with New Offline, then Import zip.');
    };

    return (
        <section className="flex h-full flex-col bg-card" aria-label="Code panel">
            <header className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5">
                <div className="min-w-0">
                    <h2 className="text-sm font-semibold text-foreground">Code</h2>
                    <p className="text-[11px] text-muted-foreground truncate">{caption}</p>
                </div>
                <div className="flex items-center gap-1">
                    <div className="relative">
                        <button
                            type="button"
                            onClick={() => setZipMenu(o => !o)}
                            onBlur={() => setTimeout(() => setZipMenu(false), 150)}
                            aria-haspopup="menu"
                            aria-expanded={zipMenu}
                            className="flex items-center gap-1.5 rounded-md border border-border px-2 py-1 text-xs text-muted-foreground hover:text-foreground hover:border-primary/50"
                        >
                            <FileArchive className="w-3.5 h-3.5" /> Download all
                        </button>
                        {zipMenu && (
                            <div role="menu" className="absolute right-0 z-30 mt-1 w-52 rounded-md border border-border bg-popover py-1 text-xs shadow-lg">
                                <button role="menuitem" type="button" onMouseDown={e => e.preventDefault()}
                                    onClick={() => { setZipMenu(false); downloadPlainZip(objects); }}
                                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-muted">
                                    <FileArchive className="w-3.5 h-3.5" /> Source files (.zip)
                                </button>
                                <button role="menuitem" type="button" onMouseDown={e => e.preventDefault()} onClick={abapGit}
                                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-muted">
                                    <PackageOpen className="w-3.5 h-3.5" /> abapGit repository (.zip)
                                </button>
                            </div>
                        )}
                    </div>
                    <button type="button" onClick={onClose} aria-label="Close code panel"
                        className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground">
                        <X className="w-4 h-4" />
                    </button>
                </div>
            </header>

            {verification && (
                <div className="border-b border-border px-4 py-2.5">
                    <VerificationBar verification={verification} compact />
                </div>
            )}
            {notice && (
                <p className="border-b border-border px-4 py-2 text-[11px] text-muted-foreground" role="status">
                    {notice}
                    <button type="button" onClick={() => setNotice(null)} className="ml-2 underline">Dismiss</button>
                </p>
            )}

            <nav className="flex gap-0.5 overflow-x-auto border-b border-border px-2" aria-label="Objects">
                {objects.map(o => (
                    <button
                        key={o.key}
                        type="button"
                        onClick={() => setActiveKey(o.key)}
                        aria-current={o.key === active.key}
                        className={`shrink-0 border-b-2 px-3 py-2 text-left ${o.key === active.key
                            ? 'border-primary text-foreground'
                            : 'border-transparent text-muted-foreground hover:text-foreground'}`}
                    >
                        <span className="block font-mono text-xs">{o.name}</span>
                        <span className="block text-[10px] opacity-70">{TYPE_LABEL[o.type]}</span>
                    </button>
                ))}
            </nav>

            <div className="flex items-center justify-between gap-2 px-4 py-1.5 text-xs border-b border-border/60">
                <span className="font-mono text-muted-foreground truncate">{fileNameFor(active)}</span>
                <div className="flex items-center gap-1">
                    {canDiff && (
                        <button type="button" onClick={() => setShowDiff(v => !v)} aria-pressed={showDiff}
                            className={`flex items-center gap-1 rounded px-2 py-1 ${showDiff ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:text-foreground'}`}>
                            <GitCompare className="w-3.5 h-3.5" /> Compare with previous
                        </button>
                    )}
                    <button type="button" onClick={copy} className="flex items-center gap-1 rounded px-2 py-1 text-muted-foreground hover:text-foreground">
                        {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} {copied ? 'Copied' : 'Copy'}
                    </button>
                    <button type="button" onClick={() => downloadText(active.source + '\n', fileNameFor(active))}
                        className="flex items-center gap-1 rounded px-2 py-1 text-muted-foreground hover:text-foreground">
                        <Download className="w-3.5 h-3.5" /> Download
                    </button>
                    <button type="button" onClick={() => setSaving(active)}
                        className="flex items-center gap-1 rounded px-2 py-1 text-muted-foreground hover:text-foreground">
                        <BookmarkPlus className="w-3.5 h-3.5" /> Save to library
                    </button>
                </div>
            </div>

            <div className="flex-1 overflow-auto bg-code custom-scrollbar">
                {showDiff && prev ? (
                    <DiffView before={prev.source} after={active.source} />
                ) : (
                    <SyntaxHighlighter
                        language="abap"
                        style={vscDarkPlus}
                        customStyle={highlighterStyle}
                        showLineNumbers
                        lineNumberStyle={{ color: 'hsl(215 20% 38%)', fontSize: '0.7rem', minWidth: '2.75em' }}
                    >
                        {active.source}
                    </SyntaxHighlighter>
                )}
            </div>
            <SaveSnippetDialog object={saving} onClose={() => setSaving(null)} />
        </section>
    );
}
