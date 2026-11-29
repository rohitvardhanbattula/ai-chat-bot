/**
 * Attachment rules shared by the chat input — what can be attached, how it is
 * validated before upload, and how the user's PII choices are applied.
 *
 * Keep MAX_FILE_SIZE and the extension list in sync with the backend
 * (srv/lib/utils/constants.js and srv/lib/files/file-types.js). The backend
 * re-validates everything; these checks only give faster, friendlier feedback.
 */
import type { PiiItem, UploadMeta } from '@/types/chat';

export const MAX_FILE_SIZE = 100 * 1024 * 1024; // 100 MB — spreadsheets with lakhs of rows are processed server-side
export const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp', '.gif'] as const;
export const ACCEPTED_EXTENSIONS = ['.pdf', '.docx', '.xlsx', '.csv', ...IMAGE_EXTENSIONS] as const;
export const ACCEPT_ATTR = ACCEPTED_EXTENSIONS.join(',');
export const ACCEPTED_LABEL = 'PDF, DOCX, XLSX, CSV or images';

/** Files that can be attached to one message. */
export const MAX_ATTACHMENTS = 5;
/** Raw images up to this size are accepted; they are downscaled in the browser before upload. */
export const MAX_RAW_IMAGE_SIZE = 25 * 1024 * 1024;
/** What the backend accepts per image after downscaling (GenAI Hub / Bedrock limit). */
const MAX_UPLOAD_IMAGE_BYTES = 3_700_000;
/** Longest edge the vision models use anyway (larger images only cost tokens). */
const MAX_IMAGE_EDGE = 1568;

export const isImageName = (name: string): boolean => /\.(png|jpe?g|webp|gif)$/i.test(name);
export const isImageFile = (file: File): boolean => file.type.startsWith('image/') || isImageName(file.name);

/** Some models only read roughly this many characters of an attachment (GPT: ~10k tokens). */
export const LARGE_ATTACHMENT_CHARS = 40_000;

/** Prompt length the backend accepts. */
export const MAX_PROMPT_CHARS = 50_000;

export const isSpreadsheetName = (name: string): boolean => /\.(xlsx|csv)$/i.test(name);

export function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Returns an error message, or null when the file may be uploaded. */
export function validateAttachment(file: File): string | null {
    const lower = file.name.toLowerCase();

    if (lower.endsWith('.xls')) {
        return 'Legacy .xls files are not supported. Open it in Excel, choose Save As → .xlsx, and attach that file.';
    }
    const pastedImage = !lower.includes('.') && file.type.startsWith('image/');   // clipboard screenshots have no extension
    if (!pastedImage && !ACCEPTED_EXTENSIONS.some(ext => lower.endsWith(ext))) {
        return `Unsupported file type. Please attach a ${ACCEPTED_LABEL} file.`;
    }
    if (file.size === 0) return 'This file is empty.';
    if (isImageFile(file)) {
        return file.size > MAX_RAW_IMAGE_SIZE
            ? `Image is ${formatBytes(file.size)} — the limit is ${formatBytes(MAX_RAW_IMAGE_SIZE)}.`
            : null;
    }
    if (file.size > MAX_FILE_SIZE) {
        return `File is ${formatBytes(file.size)} — the limit is ${formatBytes(MAX_FILE_SIZE)}. Please attach a smaller file.`;
    }
    return null;
}

/** One-line summary for the attachment chip, e.g. "2 sheets · 1,204 rows". */
export function describeAttachment(meta?: UploadMeta): string {
    if (!meta) return '';
    if (meta.kind === 'xlsx' || meta.kind === 'csv') {
        const sheets = meta.sheets ?? [];
        const rows   = meta.dataset?.rows ?? sheets.reduce((n, s) => n + s.rows, 0);
        const rowText = `${rows.toLocaleString('en-IN')} ${rows === 1 ? 'row' : 'rows'}`;
        return meta.kind === 'csv' || sheets.length <= 1
            ? rowText
            : `${sheets.length} sheets · ${rowText}`;
    }
    if (meta.kind === 'image') return 'image';
    if (meta.kind === 'pdf' && meta.pages) return `${meta.pages} ${meta.pages === 1 ? 'page' : 'pages'}`;
    return '';
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Replace every PII value the user did NOT choose to keep with [REDACTED_<TYPE>].
 * Single pass over the text (longest values first), so it stays fast even when a
 * spreadsheet yields hundreds of findings.
 */
export function redactPii(text: string, items: PiiItem[]): string {
    const typeByValue = new Map<string, string>();
    for (const item of items) {
        if (!item.keep && item.value) typeByValue.set(item.value, item.type);
    }
    if (typeByValue.size === 0) return text;

    const pattern = [...typeByValue.keys()]
        .sort((a, b) => b.length - a.length)
        .map(escapeRegExp)
        .join('|');
    return text.replace(new RegExp(pattern, 'g'), m => `[REDACTED_${(typeByValue.get(m) ?? 'PII').toUpperCase()}]`);
}

/**
 * Downscale / re-encode an image so it stays within what the vision models
 * accept and doesn't waste tokens. GIFs and already-small images pass through.
 */
export async function prepareImage(file: File): Promise<File> {
    const named = file.name && file.name.includes('.') ? file.name : `screenshot-${new Date().toISOString().replace(/[:.]/g, '-')}.png`;
    if (file.type === 'image/gif') return file;
    const bitmap = await createImageBitmap(file).catch(() => null);
    if (!bitmap) return file;                                   // let the server reject it with a clear message
    const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size <= MAX_UPLOAD_IMAGE_BYTES) {
        bitmap.close();
        return named === file.name ? file : new File([file], named, { type: file.type });
    }
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    // Screenshots stay crisp as PNG; fall back to JPEG when PNG is still too large.
    const toBlob = (type: string, q?: number) => new Promise<Blob | null>(r => canvas.toBlob(r, type, q));
    let blob = await toBlob('image/png');
    let ext = 'png';
    if (!blob || blob.size > MAX_UPLOAD_IMAGE_BYTES) { blob = await toBlob('image/jpeg', 0.88); ext = 'jpg'; }
    if (!blob) return file;
    return new File([blob], named.replace(/\.[^.]+$/, `.${ext}`), { type: blob.type });
}

/** Text sent to the model for several attachments (each one labelled). */
export function combineAttachmentTexts(parts: { name: string; text: string }[]): string | null {
    if (parts.length === 0) return null;
    if (parts.length === 1) return parts[0].text;
    return parts.map(p => `===== Attached file: ${p.name} =====\n${p.text}`).join('\n\n');
}
