import { Check } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { saveAppearance, useAppearance, type CodeColours, type Density, type TextSize, type ThemeChoice } from '@/lib/appearance';
import CodeHighlighter from './CodeHighlighter';

const THEMES: { id: ThemeChoice; label: string; hint: string; swatch: [string, string, string] }[] = [
    { id: 'navy', label: 'Dark navy', hint: 'Easy on the eyes for long sessions', swatch: ['#0B1320', '#101A29', '#F0B24A'] },
    { id: 'light', label: 'Light', hint: 'For daylight and projectors', swatch: ['#F5F7FA', '#FFFFFF', '#B36B0B'] },
    { id: 'contrast', label: 'High contrast', hint: 'Maximum legibility', swatch: ['#000000', '#0A0A0A', '#FFE11A'] },
    { id: 'system', label: 'Match my computer', hint: 'Light or dark, following your system setting', swatch: ['#F5F7FA', '#0B1320', '#F0B24A'] },
];

const SAMPLE = `SELECT FROM I_Product
  FIELDS Product, ProductType
  INTO TABLE @DATA(lt_products)
  UP TO 3 ROWS.`;

function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { id: T; label: string }[]; onChange: (v: T) => void }) {
    return (
        <div className="flex items-center justify-between gap-4">
            <span className="text-sm text-foreground">{label}</span>
            <div className="flex rounded-md border border-border p-0.5" role="radiogroup" aria-label={label}>
                {options.map(o => (
                    <button key={o.id} type="button" role="radio" aria-checked={value === o.id} onClick={() => onChange(o.id)}
                        className={`rounded px-3 py-1 text-xs ${value === o.id ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
                        {o.label}
                    </button>
                ))}
            </div>
        </div>
    );
}

const SIZES: { id: TextSize; label: string }[] = [{ id: 'small', label: 'Small' }, { id: 'medium', label: 'Medium' }, { id: 'large', label: 'Large' }];

/** Theme, density, text sizes and code colours. Changes apply at once and are remembered in this browser. */
export default function AppearanceDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
    const a = useAppearance();
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-xl lg:max-w-4xl">
                <DialogHeader>
                    <DialogTitle>Appearance</DialogTitle>
                    <DialogDescription>Changes apply right away and are remembered in this browser.</DialogDescription>
                </DialogHeader>

                <div className="grid gap-4 lg:grid-cols-2 lg:gap-6">
                <div className="grid grid-cols-2 gap-2 content-start" role="radiogroup" aria-label="Theme">
                    {THEMES.map(t => (
                        <button key={t.id} type="button" role="radio" aria-checked={a.theme === t.id} onClick={() => saveAppearance({ theme: t.id })}
                            className={`relative rounded-lg border p-3 text-left ${a.theme === t.id ? 'border-primary ring-1 ring-primary' : 'border-border hover:border-primary/50'}`}>
                            <span className="flex h-10 overflow-hidden rounded-md border border-border" aria-hidden>
                                <span className="w-1/3" style={{ background: t.swatch[0] }} />
                                <span className="flex-1 flex items-end p-1.5" style={{ background: t.swatch[1] }}>
                                    <span className="h-2 w-8 rounded-full" style={{ background: t.swatch[2] }} />
                                </span>
                            </span>
                            <span className="mt-2 block text-sm text-foreground">{t.label}</span>
                            <span className="block text-xs text-muted-foreground">{t.hint}</span>
                            {a.theme === t.id && <Check className="absolute right-2 top-2 w-4 h-4 text-primary" />}
                        </button>
                    ))}
                </div>

                <div className="space-y-4 min-w-0">
                <div className="space-y-3">
                    <Segmented<Density> label="Density" value={a.density} onChange={v => saveAppearance({ density: v })}
                        options={[{ id: 'comfortable', label: 'Comfortable' }, { id: 'compact', label: 'Compact' }]} />
                    <Segmented<TextSize> label="Chat text" value={a.chatText} onChange={v => saveAppearance({ chatText: v })} options={SIZES} />
                    <Segmented<TextSize> label="Code text" value={a.codeText} onChange={v => saveAppearance({ codeText: v })} options={SIZES} />
                    <Segmented<CodeColours> label="Code colours" value={a.codeColours} onChange={v => saveAppearance({ codeColours: v })}
                        options={[{ id: 'theme', label: 'Match theme' }, { id: 'dark', label: 'Dark' }, { id: 'light', label: 'Light' }]} />
                </div>

                <div className="rounded-md border border-border bg-code overflow-hidden" aria-label="Code preview">
                    <CodeHighlighter language="abap" padding="0.5rem 0">{SAMPLE}</CodeHighlighter>
                </div>
                </div>
                </div>
            </DialogContent>
        </Dialog>
    );
}
