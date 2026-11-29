import { useEffect, useId, useState } from "react";
import { Code2, Download, Workflow } from "lucide-react";
import CodeBlock from "./CodeBlock";

/**
 * Renders a ```mermaid block (flowcharts, sequence/ER diagrams, gantt…).
 * mermaid is loaded on first use only (it is large). While an answer is still
 * streaming the diagram source is usually incomplete — render is debounced and
 * failures fall back to showing the source.
 */
const DIAGRAM_FONT = "Arial, Helvetica, sans-serif";

let mermaidPromise: Promise<typeof import("mermaid")["default"]> | null = null;
function loadMermaid() {
  if (!mermaidPromise) {
    mermaidPromise = import("mermaid").then(m => {
      // An explicit font: mermaid measures label widths with it, so "inherit" (the chat's
      // monospace/UI font) made labels wider than their boxes and clipped them.
      m.default.initialize({
        startOnLoad: false, securityLevel: "strict", theme: "default",
        fontFamily: DIAGRAM_FONT, themeVariables: { fontFamily: DIAGRAM_FONT },
        flowchart: { htmlLabels: false, padding: 12 },
      });
      return m.default;
    });
  }
  return mermaidPromise;
}

const MermaidBlock = ({ value }: { value: string }) => {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [svg, setSvg] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [showCode, setShowCode] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const mermaid = await loadMermaid();
        await mermaid.parse(value);
        const { svg: out } = await mermaid.render(`mmd-${id}-${Date.now()}`, value);
        if (!cancelled) { setSvg(out); setFailed(false); }
      } catch {
        if (!cancelled) setFailed(true);
      }
    }, 400);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [value, id]);

  const download = () => {
    if (!svg) return;
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    const a = document.createElement("a");
    a.href = url; a.download = "diagram.svg"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  if (failed && !svg) return <CodeBlock language="mermaid" value={value} />;
  if (!svg) {
    return (
      <div className="my-3 flex items-center gap-2 rounded-md border border-border bg-secondary/30 px-4 py-6 text-xs text-muted-foreground">
        <Workflow className="w-4 h-4 animate-pulse" /> Drawing diagram…
      </div>
    );
  }
  return (
    <div className="my-3 rounded-md border border-border bg-white">
      <div className="flex items-center justify-end gap-3 px-3 py-1.5 border-b border-border text-xs text-muted-foreground bg-card">
        <button type="button" onClick={download} className="flex items-center gap-1 hover:text-foreground"><Download className="w-3.5 h-3.5" /> SVG</button>
        <button type="button" onClick={() => setShowCode(v => !v)} className="flex items-center gap-1 hover:text-foreground"><Code2 className="w-3.5 h-3.5" /> {showCode ? "Diagram" : "Source"}</button>
      </div>
      {showCode
        ? <CodeBlock language="mermaid" value={value} />
        // securityLevel "strict" makes mermaid sanitise the SVG (no scripts / html labels)
        : <div className="overflow-x-auto p-3 [&_svg]:mx-auto [&_svg]:max-w-full" style={{ fontFamily: DIAGRAM_FONT }} dangerouslySetInnerHTML={{ __html: svg }} />}
    </div>
  );
};

export default MermaidBlock;
