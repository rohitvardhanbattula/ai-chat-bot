import { X, FileText, FileSpreadsheet, Loader2, AlertTriangle, Info } from 'lucide-react';
import type { Attachment, UploadResult } from '@/types/chat';
import {
    describeAttachment, formatBytes, isSpreadsheetName, LARGE_ATTACHMENT_CHARS
} from '@/lib/attachments';

interface AttachmentChipProps {
    attachment: Attachment;
    onRemove: () => void;
}

/** An attached file as a small pill (or an image thumbnail): name, size, what was read, remove button. */
export const AttachmentChip = ({ attachment, onRemove }: AttachmentChipProps) => {
    const { file, result, isUploading, previewUrl } = attachment;
    const name = file.name || 'Pasted image';
    const summary = describeAttachment(result?.meta);

    if (previewUrl) {
        return (
            <div className="relative group h-12 w-12 rounded border border-primary/30 overflow-hidden shrink-0" title={`${name} · ${formatBytes(file.size)}`}>
                <img src={previewUrl} alt={name} className="h-full w-full object-cover" />
                {isUploading ? (
                    <div className="absolute inset-0 bg-background/60 flex items-center justify-center">
                        <Loader2 className="w-4 h-4 animate-spin text-primary" aria-label="Uploading image" />
                    </div>
                ) : (
                    <button
                        type="button"
                        onClick={onRemove}
                        aria-label={`Remove ${name}`}
                        className="absolute top-0.5 right-0.5 rounded-full bg-background/90 p-0.5 opacity-0 group-hover:opacity-100 focus:opacity-100"
                    >
                        <X className="w-3 h-3 hover:text-destructive" />
                    </button>
                )}
            </div>
        );
    }

    const Icon = isSpreadsheetName(name) ? FileSpreadsheet : FileText;
    return (
        <div className="flex items-center gap-1.5 bg-primary/10 text-primary px-2 py-0.5 rounded text-xs max-w-full">
            <Icon className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate max-w-[160px]" title={name}>{name}</span>
            <span className="text-[10px] text-primary/70 shrink-0">
                {isUploading ? 'Reading…' : [formatBytes(file.size), summary].filter(Boolean).join(' · ')}
            </span>
            {isUploading ? (
                <Loader2 className="w-3 h-3 animate-spin shrink-0" aria-label="Reading file" />
            ) : (
                <button type="button" onClick={onRemove} aria-label={`Remove ${name}`}>
                    <X className="w-3 h-3 hover:text-destructive" />
                </button>
            )}
        </div>
    );
};

function noticesFor(result: UploadResult, label: string | null) {
    const { meta } = result;
    const prefix = label ? `${label}: ` : '';
    const warnings: string[] = [];
    const infos: string[] = [];
    if (meta?.dataset) {
        if (meta.truncated) warnings.push(`${prefix}this file exceeds the size limit; only the first rows of each sheet were stored.`);
        if (!meta.dataset.inline) {
            infos.push(
                `${prefix}all ${meta.dataset.rows.toLocaleString('en-IN')} rows are stored securely on the server. ` +
                'The AI computes exact counts, totals, filters and exports over every row, and can create downloadable Excel files.'
            );
        }
    } else if (meta?.truncated) {
        warnings.push(`${prefix}this file is very large, so only the first part was read.`);
    } else if (result.text.length > LARGE_ATTACHMENT_CHARS && meta?.kind !== 'image') {
        warnings.push(`${prefix}large attachment — some models only read roughly the first ${LARGE_ATTACHMENT_CHARS.toLocaleString()} characters.`);
    }
    if (meta?.hiddenSheets) {
        infos.push(`${prefix}${meta.hiddenSheets} hidden sheet${meta.hiddenSheets > 1 ? 's were' : ' was'} skipped.`);
    }
    if (result.piiOverflow) {
        infos.push(`${prefix}${result.piiOverflow.toLocaleString()} more sensitive value${result.piiOverflow > 1 ? 's were' : ' was'} redacted automatically.`);
    }
    return { warnings, infos };
}

/** Heads-up lines about what the model will (not) see — partial reads, hidden sheets, auto-redactions. */
export const AttachmentNotices = ({ attachments }: { attachments: Attachment[] }) => {
    const done = attachments.filter(a => a.result);
    if (done.length === 0) return null;
    const many = done.length > 1;
    const warnings: string[] = [];
    const infos: string[] = [];
    for (const a of done) {
        const n = noticesFor(a.result!, many ? a.file.name : null);
        warnings.push(...n.warnings);
        infos.push(...n.infos);
    }
    if (warnings.length === 0 && infos.length === 0) return null;

    return (
        <div className="flex flex-col gap-1 w-full px-3 py-1" role="status">
            {warnings.map(w => (
                <span key={w} className="flex items-start gap-1.5 text-[11px] text-amber-600">
                    <AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" />{w}
                </span>
            ))}
            {infos.map(i => (
                <span key={i} className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
                    <Info className="w-3 h-3 mt-0.5 shrink-0" />{i}
                </span>
            ))}
        </div>
    );
};
