import { useMemo, useRef, useState } from "react";
import {
  ResponsiveContainer, BarChart, Bar, LineChart, Line, AreaChart, Area, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend,
} from "recharts";
import { BarChart3, Code2, Download } from "lucide-react";
import CodeBlock from "./CodeBlock";

/**
 * Renders a ```chart block written by the model:
 *   { "type": "bar"|"line"|"area"|"pie", "title": "…", "xKey": "month",
 *     "series": [{ "key": "amount", "label": "Amount" }], "data": [{…}], "stacked": false }
 * Invalid or still-streaming JSON falls back to a placeholder / the raw code.
 */
interface ChartSpec {
  type: "bar" | "line" | "area" | "pie";
  title?: string;
  xKey: string;
  series: { key: string; label?: string; color?: string }[];
  data: Record<string, unknown>[];
  stacked?: boolean;
}

const PALETTE = ["#2563eb", "#16a34a", "#f59e0b", "#dc2626", "#7c3aed", "#0891b2", "#db2777", "#65a30d", "#ea580c", "#475569"];
const MAX_POINTS = 500;

function parseSpec(raw: string): { spec?: ChartSpec; error?: string } {
  let obj: unknown;
  try { obj = JSON.parse(raw); } catch { return { error: "incomplete" }; }
  const s = obj as Partial<ChartSpec>;
  if (!s || typeof s !== "object" || !Array.isArray(s.data) || s.data.length === 0) return { error: "The chart has no data." };
  const type = (["bar", "line", "area", "pie"] as const).includes(s.type as ChartSpec["type"]) ? s.type! : "bar";
  const first = s.data[0] as Record<string, unknown>;
  const xKey = typeof s.xKey === "string" && s.xKey in first ? s.xKey : Object.keys(first).find(k => typeof first[k] === "string") || Object.keys(first)[0];
  let series = Array.isArray(s.series) ? s.series.filter(x => x && typeof x.key === "string") : [];
  if (series.length === 0) series = Object.keys(first).filter(k => k !== xKey && typeof first[k] === "number").map(key => ({ key }));
  if (series.length === 0) return { error: "The chart has no numeric series." };
  const data = s.data.slice(0, MAX_POINTS).map(row => {
    const r: Record<string, unknown> = { ...row };
    for (const { key } of series) if (typeof r[key] === "string" && r[key] !== "") r[key] = Number(String(r[key]).replace(/,/g, ""));
    return r;
  });
  return { spec: { type, title: s.title, xKey, series, data, stacked: !!s.stacked } };
}

const fmt = (v: unknown) => (typeof v === "number" ? v.toLocaleString("en-IN", { maximumFractionDigits: 2 }) : String(v ?? ""));

const ChartBlock = ({ value }: { value: string }) => {
  const { spec, error } = useMemo(() => parseSpec(value), [value]);
  const [showCode, setShowCode] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  if (!spec) {
    if (error === "incomplete") {
      return (
        <div className="my-3 flex items-center gap-2 rounded-md border border-border bg-secondary/30 px-4 py-6 text-xs text-muted-foreground">
          <BarChart3 className="w-4 h-4 animate-pulse" /> Drawing chart…
        </div>
      );
    }
    return <CodeBlock language="json" value={value} />;
  }

  const downloadPng = async () => {
    const svg = boxRef.current?.querySelector("svg");
    if (!svg) return;
    const xml = new XMLSerializer().serializeToString(svg);
    const img = new Image();
    const { width, height } = svg.getBoundingClientRect();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = width * 2; canvas.height = height * 2;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.scale(2, 2); ctx.drawImage(img, 0, 0, width, height);
      const a = document.createElement("a");
      a.href = canvas.toDataURL("image/png");
      a.download = `${(spec.title || "chart").replace(/[^\w\- ]/g, "_")}.png`;
      a.click();
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
  };

  const colorOf = (i: number, c?: string) => c || PALETTE[i % PALETTE.length];
  const common = { data: spec.data, margin: { top: 8, right: 16, left: 8, bottom: 8 } };
  const axes = (
    <>
      <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
      <XAxis dataKey={spec.xKey} tick={{ fontSize: 11 }} stroke="hsl(var(--muted-foreground))" />
      <YAxis tick={{ fontSize: 11 }} tickFormatter={fmt} stroke="hsl(var(--muted-foreground))" width={70} />
      <Tooltip formatter={(v: unknown) => fmt(v)} contentStyle={{ fontSize: 12 }} />
      {spec.series.length > 1 && <Legend wrapperStyle={{ fontSize: 12 }} />}
    </>
  );

  let chart: JSX.Element;
  if (spec.type === "pie") {
    const s0 = spec.series[0];
    chart = (
      <PieChart>
        <Pie data={spec.data} dataKey={s0.key} nameKey={spec.xKey} outerRadius="75%" label={(e: { name?: string }) => e.name ?? ""} labelLine={false}>
          {spec.data.map((_, i) => <Cell key={i} fill={colorOf(i)} />)}
        </Pie>
        <Tooltip formatter={(v: unknown) => fmt(v)} contentStyle={{ fontSize: 12 }} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
      </PieChart>
    );
  } else if (spec.type === "line") {
    chart = <LineChart {...common}>{axes}{spec.series.map((s, i) => <Line key={s.key} type="monotone" dataKey={s.key} name={s.label || s.key} stroke={colorOf(i, s.color)} strokeWidth={2} dot={spec.data.length <= 40} />)}</LineChart>;
  } else if (spec.type === "area") {
    chart = <AreaChart {...common}>{axes}{spec.series.map((s, i) => <Area key={s.key} type="monotone" dataKey={s.key} name={s.label || s.key} stroke={colorOf(i, s.color)} fill={colorOf(i, s.color)} fillOpacity={0.25} stackId={spec.stacked ? "a" : undefined} />)}</AreaChart>;
  } else {
    chart = <BarChart {...common}>{axes}{spec.series.map((s, i) => <Bar key={s.key} dataKey={s.key} name={s.label || s.key} fill={colorOf(i, s.color)} stackId={spec.stacked ? "a" : undefined} radius={[3, 3, 0, 0]} />)}</BarChart>;
  }

  return (
    <div className="my-3 rounded-md border border-border bg-card">
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-border text-xs text-muted-foreground">
        <span className="font-medium text-foreground">{spec.title || "Chart"}</span>
        <div className="flex items-center gap-3">
          <button type="button" onClick={downloadPng} className="flex items-center gap-1 hover:text-foreground"><Download className="w-3.5 h-3.5" /> PNG</button>
          <button type="button" onClick={() => setShowCode(v => !v)} className="flex items-center gap-1 hover:text-foreground"><Code2 className="w-3.5 h-3.5" /> {showCode ? "Chart" : "Data"}</button>
        </div>
      </div>
      {showCode ? (
        <CodeBlock language="json" value={value} />
      ) : (
        <div ref={boxRef} className="h-72 w-full p-2">
          <ResponsiveContainer width="100%" height="100%">{chart}</ResponsiveContainer>
        </div>
      )}
    </div>
  );
};

export default ChartBlock;
