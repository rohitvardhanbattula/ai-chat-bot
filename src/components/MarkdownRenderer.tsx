import { lazy, memo, Suspense, useEffect, useState, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { PluggableList } from "unified";
import { Download, Loader2 } from "lucide-react";
import CodeBlock from "./CodeBlock";

// Charts (recharts), diagrams (mermaid) and math (KaTeX) are loaded only when an
// answer actually contains them, so the first page load stays small.
const ChartBlock = lazy(() => import("./ChartBlock"));
const MermaidBlock = lazy(() => import("./MermaidBlock"));

type MathPlugins = { remark: PluggableList; rehype: PluggableList };
let mathPlugins: MathPlugins | null = null;
let mathLoading: Promise<MathPlugins> | null = null;
function loadMath(): Promise<MathPlugins> {
  if (!mathLoading) {
    mathLoading = Promise.all([import("remark-math"), import("rehype-katex"), import("katex/dist/katex.min.css")]).then(([rm, rk]) => {
      mathPlugins = {
        remark: [[rm.default, { singleDollarTextMath: true }]],
        rehype: [[rk.default, { throwOnError: false, strict: "ignore" }]],
      };
      return mathPlugins;
    });
  }
  return mathLoading;
}
const HAS_MATH = /\$\$[\s\S]+?\$\$|(^|[^\\$\w])\$[^\s$][^$\n]*?\$(?!\d)|\\\(|\\\[/;

const BlockFallback = () => <div className="my-3 h-16 rounded-md border border-border bg-secondary/30 animate-pulse" />;
import { downloadFile, isDownloadPath } from "@/lib/api";

/** Download link produced by the dataset_export tool — fetched with the auth header. */
const DownloadLink = ({ href, children }: { href: string; children: ReactNode }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const label = String(Array.isArray(children) ? children.join("") : children ?? "");
  const fallbackName = (label.match(/[\w\-. ()]+\.(xlsx|csv)/i)?.[0] ?? "export.xlsx").trim();

  const onClick = async () => {
    setBusy(true);
    setError(null);
    try {
      await downloadFile(href, fallbackName);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Download failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="inline-flex flex-col">
      <button
        type="button"
        onClick={onClick}
        disabled={busy}
        className="inline-flex items-center gap-1.5 px-2.5 py-1 my-1 rounded border border-primary/40 bg-primary/10 text-primary text-xs font-medium hover:bg-primary/20 disabled:opacity-60"
      >
        {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
        {label.replace(/^⬇\s*/, "") || "Download"}
      </button>
      {error && <span className="text-[11px] text-destructive">{error}</span>}
    </span>
  );
};

interface MarkdownRendererProps {
  content: string;
}

const MarkdownRenderer = ({ content }: MarkdownRendererProps) => {
  const wantsMath = HAS_MATH.test(content);
  const [math, setMath] = useState<MathPlugins | null>(mathPlugins);
  useEffect(() => {
    if (wantsMath && !math) loadMath().then(setMath).catch(err => console.error("[math] load failed", err));
  }, [wantsMath, math]);

  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, ...(wantsMath && math ? math.remark : [])]}
      rehypePlugins={wantsMath && math ? math.rehype : []}
      components={{
        code({ className, children, ...props }: any) {
          const match = /language-(\w+)/.exec(className || "");
          const isInline = !match;
          const codeString = String(children).replace(/\n$/, "");

          if (isInline) {
            return (
              <code
                className="px-1.5 py-0.5 rounded bg-secondary text-primary font-mono text-sm"
                {...props}
              >
                {children}
              </code>
            );
          }

          if (match[1] === "chart") return <Suspense fallback={<BlockFallback />}><ChartBlock value={codeString} /></Suspense>;
          if (match[1] === "mermaid") return <Suspense fallback={<BlockFallback />}><MermaidBlock value={codeString} /></Suspense>;
          return (
            <CodeBlock
              language={match[1]}
              value={codeString}
            />
          );
        },
        h2: ({ children }: any) => (
          <h2 className="text-lg font-semibold text-foreground mt-4 mb-2">{children}</h2>
        ),
        h3: ({ children }: any) => (
          <h3 className="text-base font-semibold text-foreground mt-3 mb-1">{children}</h3>
        ),
        p: ({ children }: any) => (
          <p className="text-secondary-foreground leading-relaxed mb-2 text-sm">{children}</p>
        ),
        strong: ({ children }: any) => (
          <strong className="text-foreground font-semibold">{children}</strong>
        ),
        table: ({ children }: any) => (
          <div className="overflow-x-auto my-3">
            <table className="text-xs border-collapse w-full">{children}</table>
          </div>
        ),
        th: ({ children }: any) => (
          <th className="border border-border px-2 py-1 text-left font-semibold bg-secondary/50">{children}</th>
        ),
        td: ({ children }: any) => (
          <td className="border border-border px-2 py-1 align-top">{children}</td>
        ),
        a: ({ href, children }: { href?: string; children?: ReactNode }) =>
          isDownloadPath(href) ? (
            <DownloadLink href={href}>{children}</DownloadLink>
          ) : (
            <a href={href} target="_blank" rel="noopener noreferrer" className="text-primary underline">
              {children}
            </a>
          ),
        em: ({ children }: any) => (
          <em className="text-muted-foreground">{children}</em>
        ),
      }}
    >
      {content}
    </ReactMarkdown>
  );
};

// memo: during streaming only the growing message re-renders, not the whole history
export default memo(MarkdownRenderer);
