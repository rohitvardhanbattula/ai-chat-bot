import { useEffect, useRef } from "react";
import { ModelId, ModelResponse } from "@/types/chat";
import ModelCard from "./ModelCard";
import { EyeOff, Trophy } from "lucide-react";
import { openLeaderboard } from "@/lib/commands";

interface ComparisonGridProps {
  responses: ModelResponse[];
  isLoading: boolean;
  onAccept: (modelId: ModelId) => void;
  prompt: string;
  /** Hide model names until the user keeps an answer. */
  blind?: boolean;
  onToggleBlind?: () => void;
  /** Card order (random in blind mode). */
  order?: ModelId[];
}

const ComparisonGrid = ({ responses, isLoading, onAccept, prompt, blind = false, onToggleBlind, order = ["claude", "gpt4o"] }: ComparisonGridProps) => {
  const modelsStartRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Give the DOM a tiny moment to render the potentially large prompt text,
    // then smoothly scroll down to the models section automatically.
    const timer = setTimeout(() => {
      modelsStartRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 150);
    return () => clearTimeout(timer);
  }, []);

  return (
    // Replaced the dual-scrollbar split with a single unified scrollable container
    <div className="w-full max-w-7xl mx-auto h-full overflow-y-auto custom-scrollbar pr-2 pb-8">
      
      {/* PROMPT SECTION */}
      {/* Allowed to expand to its full natural height without inner scrollbars */}
      <div className="mb-8 flex flex-col items-center w-full px-2 pt-4">
        <p className="text-xs text-muted-foreground mb-2 w-full max-w-4xl">Your prompt</p>
        <div className="w-full max-w-4xl glass rounded-xl shadow-sm border border-border/50 bg-background/50 p-5 text-sm text-foreground text-left whitespace-pre-wrap leading-relaxed">
          {prompt}
        </div>
      </div>

      {/* INVISIBLE SCROLL ANCHOR - This is what the page jumps to */}
      <div ref={modelsStartRef} className="scroll-mt-4" />

      <div className="flex items-center justify-between gap-3 mb-3 px-0.5">
        <p className="text-xs text-muted-foreground">
          {blind ? "Model names are hidden. Keep the answer you think is better." : "Keep the better answer to continue the chat with that model."}
        </p>
        <div className="flex items-center gap-2">
          {onToggleBlind && (
            <button type="button" onClick={onToggleBlind} aria-pressed={blind}
              className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs ${blind ? "border-primary/60 bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}>
              <EyeOff className="w-3.5 h-3.5" /> Blind mode {blind ? "on" : "off"}
            </button>
          )}
          <button type="button" onClick={openLeaderboard}
            className="flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground">
            <Trophy className="w-3.5 h-3.5" /> Leaderboard
          </button>
        </div>
      </div>

      {/* MODELS SECTION */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {order.map((modelId, idx) => {
          const response = responses.find((r) => r.modelId === modelId);
          // Each card tracks its OWN loading state (no response yet for
          // THIS modelId) rather than the shared `isLoading` flag, which
          // flips to false as soon as the fastest model's first chunk
          // arrives — that was hiding the "Thinking..." indicator for
          // slower models (e.g. Claude) even while they were still
          // actively streaming/running tool calls.
          return (
            <ModelCard
              key={modelId}
              modelId={modelId}
              response={response}
              isLoading={!response}
              onAccept={onAccept}
              displayName={blind ? `Answer ${idx === 0 ? "A" : "B"}` : undefined}
            />
          );
        })}
      </div>
    </div>
  );
};

export default ComparisonGrid;