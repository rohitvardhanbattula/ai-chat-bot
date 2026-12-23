import { useRef, useEffect, useState, useMemo } from "react";
import { isModelOff, useAppStatus } from '@/lib/appStatus';
import { ArrowLeft, Star, Copy, Check, Download, FileSpreadsheet, RefreshCw, Pencil, FileText, FileType2, ChevronDown, PanelRightOpen } from "lucide-react";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import CodePanel from "./CodePanel";
import StepTrail from "./StepTrail";
import VerificationBar from "./VerificationBar";
import SapSystemBar from "./SapSystemBar";
import { extractObjects, type AbapObject } from "@/lib/abapObjects";
import { splitVerification } from "@/lib/verification";
import { ABAP_QUICK_ACTIONS } from "@/lib/commands";
import { ChatMessage, ModelId, MODELS, SendOptions } from "@/types/chat";
import { exportChatAsPdf, exportChatAsWord } from "@/lib/exportChat";
import MarkdownRenderer from "./MarkdownRenderer";
import ChatInput from "./ChatInput";
import RatingPopup from "./RatingPopup";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { checkConnection } from "@/lib/api";
import { parseMarkdownTables } from "@/lib/markdownTables";
import { downloadTablesAsExcel } from "@/lib/exportExcel";

// How often to ping the SAP connection (ms)
const SAP_POLL_INTERVAL_MS = 45_000;

interface ActiveChatProps {
  modelId: ModelId;
  chatId: string;
  messages: ChatMessage[];
  onSendMessage: (prompt: string, category: string, extractedText: string | null, options: SendOptions) => void;
  /** Re-answer the last user message. */
  onRegenerate: () => void;
  /** Replace a sent user message (and everything after it) and answer again. */
  onEditMessage: (messageId: string, newPrompt: string) => void;
  /** Chat title, used for exports. */
  title?: string;
  onBack: () => void;
  isLoading: boolean;
  /** An answer is still streaming in (send / regenerate / edit wait for it). */
  isStreaming?: boolean;
  /** Whether a SAP connection was established for this session (lifted from Index). */
  isSapConnected: boolean;
  /** Called when a (re-)connection succeeds so Index can update its state. */
  onSapConnected: (sessionId: string) => void;
  /** Called when the poll detects the connection has dropped. */
  onSapDisconnected: () => void;
}

const ActiveChat = ({
  modelId,
  chatId,
  messages,
  onSendMessage,
  onBack,
  isLoading,
  isSapConnected,
  onSapConnected,
  onSapDisconnected,
  onRegenerate,
  onEditMessage,
  title,
  isStreaming = false,
}: ActiveChatProps) => {
  const isBusy = isLoading || isStreaming;
  const model = MODELS[modelId];
  const bottomRef = useRef<HTMLDivElement>(null);
  const [ratingModal, setRatingModal] = useState<{ isOpen: boolean; modelId: string; messageId?: string }>({ isOpen: false, modelId: '' });
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);

  const lastAssistantIndex = (() => {
    for (let k = messages.length - 1; k >= 0; k--) if (messages[k].role === "assistant") return k;
    return -1;
  })();
  const lastUserIndex = (() => {
    for (let k = messages.length - 1; k >= 0; k--) if (messages[k].role === "user") return k;
    return -1;
  })();

  // ── Code panel ───────────────────────────────────────────────────────────
  // Each assistant answer: text without the verification footer, the parsed checks,
  // and the development objects it contains.
  // Limits from the admin portal (0 = unlimited).
  const appStatus = useAppStatus();
  const maxMessages = appStatus?.limits?.maxMessages ?? 0;
  const userMessages = useMemo(() => messages.filter(m => m.role === 'user').length, [messages]);
  const limitReached = !!maxMessages && userMessages >= maxMessages;

  const parsed = useMemo(() => messages.map(m => {
    if (m.role !== "assistant") return null;
    const { body, verification } = splitVerification(m.content);
    return { body, verification, objects: extractObjects(body) };
  }), [messages]);

  const [panelIndex, setPanelIndex] = useState<number | null>(null);
  const userClosedPanel = useRef(false);
  const autoOpenedFor = useRef<number>(-1);

  // Open the panel by itself when a new answer with code has finished (wide screens only),
  // unless the user closed it in this chat.
  useEffect(() => {
    if (isStreaming || lastAssistantIndex < 0) return;
    if (userClosedPanel.current || autoOpenedFor.current === lastAssistantIndex) return;
    if ((parsed[lastAssistantIndex]?.objects.length || 0) === 0) return;
    if (typeof window !== "undefined" && window.innerWidth < 1280) return;
    autoOpenedFor.current = lastAssistantIndex;
    setPanelIndex(lastAssistantIndex);
  }, [isStreaming, lastAssistantIndex, parsed]);

  // When a newer answer with code arrives while the panel is open, follow it.
  useEffect(() => {
    if (panelIndex === null || isStreaming) return;
    if (lastAssistantIndex > panelIndex && (parsed[lastAssistantIndex]?.objects.length || 0) > 0) setPanelIndex(lastAssistantIndex);
  }, [lastAssistantIndex, isStreaming, parsed, panelIndex]);

  const panelData = panelIndex !== null ? parsed[panelIndex] : null;
  const previousObjects = useMemo(() => {
    const map = new Map<string, AbapObject>();
    if (panelIndex === null) return map;
    for (let k = panelIndex - 1; k >= 0; k--) {
      const p = parsed[k];
      if (!p || p.objects.length === 0) continue;
      for (const o of p.objects) if (!map.has(o.key)) map.set(o.key, o);
      break;
    }
    return map;
  }, [panelIndex, parsed]);

  const closePanel = () => { userClosedPanel.current = true; setPanelIndex(null); };

  const runExport = async (kind: "pdf" | "word") => {
    setExportOpen(false);
    setExporting(true);
    try {
      const input = { title: title || "Chat", modelName: model?.name || "AI Assistant", messages };
      if (kind === "pdf") await exportChatAsPdf(input); else await exportChatAsWord(input);
    } catch (err) {
      console.error("[Export chat] failed", err);
    } finally {
      setExporting(false);
    }
  };

  const submitEdit = () => {
    const text = editText.trim();
    if (!editingId || !text) return;
    onEditMessage(editingId, text);
    setEditingId(null);
    setEditText("");
  };

  // ── Auto-scroll ──────────────────────────────────────────────────────────
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isLoading]);

  // ── SAP connection polling ───────────────────────────────────────────────
  useEffect(() => {
    if (!isSapConnected) return; // nothing to poll if not connected

    const poll = async () => {
      try {
        const status = await checkConnection(chatId);
        if (!status.connected) {
          console.warn(`[ActiveChat] SAP connection lost for ${chatId}:`, status.message);
          onSapDisconnected();
        }
      } catch (err) {
        // Network error — don't flip the indicator, it's probably a transient glitch
        console.warn('[ActiveChat] SAP poll network error:', err);
      }
    };

    const timer = setInterval(poll, SAP_POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [isSapConnected, chatId, onSapDisconnected]);

  // ── Helpers ──────────────────────────────────────────────────────────────
  const formatTime = (dateStr?: string | Date) => {
    if (!dateStr) return '';
    try {
      return new Date(dateStr).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  };

  const handleCopy = (content: string, index: number) => {
    navigator.clipboard.writeText(content);
    setCopiedIndex(index);
    setTimeout(() => setCopiedIndex(null), 2000);
  };

  /**
   * Strip markdown syntax from a prose block so jsPDF renders clean plain text.
   * Handles: bold/italic, inline code, links, images, headings, horizontal rules,
   * bullet/numbered lists, blockquotes, HTML entities, trailing whitespace,
   * and emoji/non-Latin-1 Unicode characters that corrupt jsPDF's default font.
   */
  const stripMarkdown = (text: string): string => {
    return text
      // HTML entities → real characters (fixes &*&S&t&a&t&u&s&:& style corruption)
      .replace(/&amp;/g,  '&')
      .replace(/&lt;/g,   '<')
      .replace(/&gt;/g,   '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g,  "'")
      .replace(/&nbsp;/g, ' ')
      // Headings (### Heading → Heading)
      .replace(/^#{1,6}\s+/gm, '')
      // Bold + italic (***text*** or ___text___)
      .replace(/\*{3}(.+?)\*{3}/g, '$1')
      .replace(/_{3}(.+?)_{3}/g,   '$1')
      // Bold (**text** or __text__)
      .replace(/\*{2}(.+?)\*{2}/g, '$1')
      .replace(/_{2}(.+?)_{2}/g,   '$1')
      // Italic (*text* or _text_) — only when surrounded by word boundaries to
      // avoid stripping lone * used as bullet points
      .replace(/(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)/g, '$1')
      .replace(/(?<!_)_(?!_)(.+?)(?<!_)_(?!_)/g,       '$1')
      // Inline code (`code`)
      .replace(/`([^`]+)`/g, '$1')
      // Images ![alt](url) → alt text
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      // Links [text](url) → text
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      // Blockquotes (> quote)
      .replace(/^>\s?/gm, '')
      // Horizontal rules
      .replace(/^[-*_]{3,}\s*$/gm, '─────────────────────')
      // Bullet lists (* item  /  - item  /  + item)
      .replace(/^[\s]*[-*+]\s+/gm, '• ')
      // Numbered lists (1. item)
      .replace(/^[\s]*\d+\.\s+/gm, (match) => match.trimStart())
      // Strikethrough (~~text~~)
      .replace(/~~(.+?)~~/g, '$1')
      // Trailing spaces on each line
      .replace(/[ \t]+$/gm, '')
      // Collapse 3+ blank lines to 2
      .replace(/\n{3,}/g, '\n\n')
      .trim()
      // ── Strip emoji and non-Latin-1 Unicode ──────────────────────────────
      // jsPDF's built-in helvetica font uses single-byte Latin-1 encoding.
      // Multi-byte Unicode codepoints (emoji, special symbols) corrupt the byte
      // stream and garble all surrounding text in the PDF output.
      // Emoji ranges
      .replace(/[\u{1F000}-\u{1FFFF}]/gu, '')
      // Miscellaneous symbols (☀ ☁ ★ etc.)
      .replace(/[\u{2600}-\u{26FF}]/gu, '')
      // Dingbats (✂ ✈ ✉ etc.)
      .replace(/[\u{2700}-\u{27BF}]/gu, '')
      // Supplemental symbols and pictographs
      .replace(/[\u{1F900}-\u{1F9FF}]/gu, '')
      // Symbols and pictographs extended-A
      .replace(/[\u{1FA00}-\u{1FAFF}]/gu, '')
      // Any remaining non-Latin-1 character (catch-all)
      .replace(/[^\x00-\xFF]/gu, '');
  };

  const handleDownloadPDF = (content: string, dateStr?: string | Date) => {
    const doc = new jsPDF();
    const time = formatTime(dateStr);
    const fileName = `SAP_AI_Code_Gen_${new Date().getTime()}.pdf`;
    const PAGE_WIDTH   = 182; // printable width (210 – 14 margin × 2)
    const PAGE_BOTTOM  = 280; // leave room for footer
    const FOOTER_Y     = 290;

    // ── Header ──────────────────────────────────────────────────────────────
    doc.setFontSize(16);
    doc.setFont("helvetica", "bold");
    doc.text("AnswerThink AI Code Generation", 14, 20);

    doc.setFontSize(10);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(100);
    doc.text(`Model: ${model?.name || "AI Assistant"} | Time: ${time}`, 14, 28);
    doc.setTextColor(0);

    let yOffset = 38;

    // ── Split on code fences, alternate prose / code ─────────────────────
    const parts = content.split("```");

    parts.forEach((part, index) => {
      if (index % 2 !== 0) {
        // ── Code block ────────────────────────────────────────────────────
        const codeLines   = part.split("\n");
        // First line is often the language tag (e.g. "abap", "js") — strip it
        const codeContent = (codeLines.length > 1 && !codeLines[0].trim().includes(" "))
          ? codeLines.slice(1).join("\n").trimEnd()
          : part.trimEnd();

        autoTable(doc, {
          startY: yOffset,
          head:   [],
          body:   [[codeContent]],
          theme:  'plain',
          styles: {
            font:        "courier",
            fontSize:    9,
            fillColor:   [240, 240, 240],
            textColor:   [40, 40, 40],
            cellPadding: 4,
          },
          margin: { left: 14, right: 14 },
          didDrawPage: (data: any) => {
            yOffset = (data.cursor?.y ?? yOffset) + 10;
          },
        });
        // didDrawPage gives us the final cursor; add a small gap after the table
        yOffset += 6;

      } else {
        // ── Prose block — strip markdown before rendering ─────────────────
        const cleanText = stripMarkdown(part);
        if (!cleanText) return;

        doc.setFont("helvetica", "normal");
        doc.setFontSize(10);
        doc.setTextColor(0);

        // Split long prose into lines that fit the page width
        const lines: string[] = doc.splitTextToSize(cleanText, PAGE_WIDTH);

        for (const line of lines) {
          if (yOffset > PAGE_BOTTOM) {
            doc.addPage();
            yOffset = 20;
          }
          doc.text(line, 14, yOffset);
          yOffset += 6; // line height
        }
        yOffset += 4; // paragraph gap after prose block
      }
    });

    // ── Footer on every page ──────────────────────────────────────────────
    const pageCount = (doc.internal as any).getNumberOfPages();
    doc.setFontSize(8);
    doc.setTextColor(150);
    for (let i = 1; i <= pageCount; i++) {
      doc.setPage(i);
      doc.text(
        `Generated by AnswerThink Enterprise AI Hub | Page ${i} of ${pageCount}`,
        14,
        FOOTER_Y
      );
    }

    doc.save(fileName);
  };

  // ── SAP connection badge ─────────────────────────────────────────────────

  const chatColumn = (
    <div className={`flex flex-col h-full w-full bg-card relative ${panelData ? "" : "max-w-5xl mx-auto border-x border-border"}`}>
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-3 short:py-1.5 border-b border-border bg-card mb-2 short:mb-0">
        <div className="flex items-center gap-3">
          <button
            onClick={onBack}
            className="p-1.5 rounded hover:bg-muted transition-colors border border-transparent hover:border-border"
          >
            <ArrowLeft className="w-4 h-4 text-muted-foreground" />
          </button>
          <div className="h-4 w-[1px] bg-border" />
          <div className="w-2 h-2 rounded-full bg-primary" />
          <span className="font-semibold text-sm text-foreground">{model?.name || "AI Assistant"}</span>
        </div>

        <div className="flex items-center gap-2">

          <div className="relative">
            <button
              type="button"
              disabled={exporting || messages.length === 0}
              onClick={() => setExportOpen(o => !o)}
              onBlur={() => setTimeout(() => setExportOpen(false), 150)}
              className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground border border-border rounded px-2 py-1 disabled:opacity-50"
              aria-haspopup="menu"
              aria-expanded={exportOpen}
            >
              <Download className="w-3.5 h-3.5" /> {exporting ? "Exporting…" : "Export chat"} <ChevronDown className="w-3 h-3" />
            </button>
            {exportOpen && (
              <div role="menu" className="absolute right-0 mt-1 w-40 rounded-md border border-border bg-popover shadow-md z-20 py-1 text-xs">
                <button role="menuitem" type="button" onMouseDown={e => e.preventDefault()} onClick={() => runExport("pdf")} className="flex w-full items-center gap-2 px-3 py-1.5 hover:bg-muted">
                  <FileText className="w-3.5 h-3.5" /> PDF document
                </button>
                <button role="menuitem" type="button" onMouseDown={e => e.preventDefault()} onClick={() => runExport("word")} className="flex w-full items-center gap-2 px-3 py-1.5 hover:bg-muted">
                  <FileType2 className="w-3.5 h-3.5" /> Word document
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <SapSystemBar connectionId={chatId} connected={isSapConnected} />

      {/* Messages */}
      <div className="flex-1 overflow-auto px-6 py-4 short:py-3 space-y-6 short:space-y-4">
        {messages.map((msg, i) => (
          <div key={i} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
            <div className={msg.role === "user"
              ? "max-w-[80%] rounded-lg px-4 py-3 bg-muted border border-border text-foreground"
              : `w-full text-foreground ${panelIndex === i ? "border-l-2 border-primary pl-4" : "pl-[18px]"}`}>
              <div className="flex items-center gap-2 mb-2">
                <span className="text-xs font-medium text-muted-foreground">
                  {msg.role === "user" ? "You" : model?.name || "Assistant"}
                </span>
              </div>

              {msg.role === "assistant" ? (
                <>
                  <StepTrail steps={msg.steps} live={isStreaming && i === messages.length - 1} />
                  <div className="chat-text prose dark:prose-invert max-w-none">
                    <MarkdownRenderer content={parsed[i]?.body ?? msg.content} />
                  </div>
                  {parsed[i]?.verification && <VerificationBar verification={parsed[i]!.verification!} animate={!!msg.steps?.length && i === lastAssistantIndex} />}
                </>
              ) : editingId && editingId === msg.ID ? (
                <div className="flex flex-col gap-2 min-w-[18rem]">
                  <textarea
                    autoFocus
                    value={editText}
                    onChange={e => setEditText(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submitEdit(); }
                      if (e.key === "Escape") setEditingId(null);
                    }}
                    rows={Math.min(10, Math.max(2, editText.split("\n").length))}
                    className="w-full rounded border border-border bg-background p-2 text-sm text-foreground outline-none focus:border-primary"
                    aria-label="Edit message"
                  />
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setEditingId(null)} className="text-xs px-2 py-1 rounded border border-border hover:bg-muted">Cancel</button>
                    <button type="button" onClick={submitEdit} disabled={!editText.trim() || isBusy} className="text-xs px-2 py-1 rounded bg-primary text-primary-foreground disabled:opacity-50">Save &amp; send</button>
                  </div>
                  <span className="text-[10px] text-muted-foreground">Everything after this message will be replaced by the new answer.</span>
                </div>
              ) : (
                <p className="chat-text leading-relaxed whitespace-pre-wrap">{msg.content}</p>
              )}

              <div className="flex justify-between items-center mt-3 pt-2 border-t border-border/30">
                {msg.role === "assistant" ? (
                  <div className="flex items-center gap-4">
                    <button
                      onClick={() => setRatingModal({ isOpen: true, modelId: modelId, messageId: msg.ID })}
                      className="text-[10px] text-muted-foreground hover:text-primary flex items-center gap-1 transition-colors"
                    >
                      <Star className="w-3 h-3" /> Rate answer
                    </button>
                    {(parsed[i]?.objects.length || 0) > 0 && (
                      <button
                        onClick={() => { userClosedPanel.current = false; setPanelIndex(panelIndex === i ? null : i); }}
                        className={`text-[10px] flex items-center gap-1 transition-colors ${panelIndex === i ? "text-primary" : "text-muted-foreground hover:text-foreground"}`}
                      >
                        <PanelRightOpen className="w-3 h-3" />
                        {panelIndex === i ? "Showing in code panel" : `Open code (${parsed[i]!.objects.length})`}
                      </button>
                    )}
                    <button
                      onClick={() => handleCopy(parsed[i]?.body ?? msg.content, i)}
                      className="text-[10px] text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors"
                    >
                      {copiedIndex === i ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      {copiedIndex === i ? "Copied!" : "Copy"}
                    </button>
                    <button
                      onClick={() => handleDownloadPDF(msg.content, msg.createdAt || msg.timestamp)}
                      className="text-[10px] text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors"
                    >
                      <Download className="w-3 h-3" />
                      Save as PDF
                    </button>
                    {i === lastAssistantIndex && !isBusy && lastUserIndex !== -1 && (
                      <button
                        onClick={onRegenerate}
                        className="text-[10px] text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors"
                        title="Generate a new answer to the last message"
                      >
                        <RefreshCw className="w-3 h-3" />
                        Regenerate
                      </button>
                    )}
                    {parseMarkdownTables(msg.content).length > 0 && (
                      <button
                        onClick={() => downloadTablesAsExcel(msg.content).catch(err => console.error("[Excel export] failed", err))}
                        className="text-[10px] text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors"
                      >
                        <FileSpreadsheet className="w-3 h-3" />
                        Download as Excel
                      </button>
                    )}
                  </div>
                ) : msg.ID && !isBusy && editingId !== msg.ID ? (
                  <button
                    onClick={() => { setEditingId(msg.ID!); setEditText(msg.content); }}
                    className="text-[10px] text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors"
                    title="Edit and resend"
                  >
                    <Pencil className="w-3 h-3" /> Edit
                  </button>
                ) : (
                  <div />
                )}
                <p className="text-[10px] text-muted-foreground ml-auto">
                  {formatTime(msg.createdAt || msg.timestamp)}
                </p>
              </div>
              {msg.role === "assistant" && i === lastAssistantIndex && !isBusy && (parsed[i]?.objects.length || 0) > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Suggested follow-ups">
                  {ABAP_QUICK_ACTIONS.map(a => (
                    <button
                      key={a.label}
                      type="button"
                      onClick={() => onSendMessage(a.prompt, "abap-simple", null, {})}
                      className="rounded-full border border-border px-3 py-1 text-xs text-muted-foreground hover:border-primary/60 hover:text-foreground"
                    >
                      {a.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}

        {isLoading && (
          <div className="flex justify-start">
            <div className="bg-muted border border-border rounded-md px-5 py-4 shadow-sm flex items-center gap-2">
              <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mr-2">
                Thinking...
              </span>
              <div className="flex items-center gap-1">
                <div className="w-1.5 h-1.5 rounded-full bg-muted-foreground animate-pulse" />
                <div className="w-1.5 h-1.5 rounded-full bg-muted-foreground animate-pulse" style={{ animationDelay: "0.2s" }} />
                <div className="w-1.5 h-1.5 rounded-full bg-muted-foreground animate-pulse" style={{ animationDelay: "0.4s" }} />
              </div>
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      <div className="p-4 border-t border-border bg-card">
        <ChatInput
          onSubmit={onSendMessage}
          isLoading={isBusy}
          isLimitReached={limitReached || !!appStatus?.maintenance?.on || isModelOff(appStatus, modelId)}
          limitMessage={appStatus?.maintenance?.on ? appStatus.maintenance.message
            : isModelOff(appStatus, modelId) ? `${model?.name || 'This model'} is temporarily switched off by your administrator. Start a new chat with another model.`
            : `This chat has reached its limit of ${maxMessages} messages. Start a new chat to continue, or ask your admin for more.`}
          footerNote={maxMessages ? `${userMessages} of ${maxMessages} messages` : undefined}
          minimal
          placeholder={`Message ${model?.name || 'AI Assistant'}...`}
          sapSessionId={chatId}
          isSapConnected={isSapConnected}
          onSapConnected={onSapConnected}
        />
      </div>

    </div>
  );

  return (
    <div className="h-full w-full">
      {panelData && panelData.objects.length > 0 ? (
        <ResizablePanelGroup direction="horizontal" className="h-full">
          <ResizablePanel defaultSize={52} minSize={32}>{chatColumn}</ResizablePanel>
          <ResizableHandle withHandle />
          <ResizablePanel defaultSize={48} minSize={28}>
            <CodePanel
              objects={panelData.objects}
              previous={previousObjects}
              verification={panelData.verification}
              caption={`Answer from ${formatTime(messages[panelIndex!]?.createdAt || messages[panelIndex!]?.timestamp)}`}
              onClose={closePanel}
            />
          </ResizablePanel>
        </ResizablePanelGroup>
      ) : chatColumn}

      {ratingModal.isOpen && (
        <RatingPopup
          isOpen={ratingModal.isOpen}
          onClose={() => setRatingModal({ isOpen: false, modelId: '' })}
          modelId={ratingModal.modelId}
          messageId={ratingModal.messageId}
        />
      )}
    </div>
  );
};

export default ActiveChat;
