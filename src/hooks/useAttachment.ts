import { useState, useRef, useCallback, useMemo, useEffect } from 'react';
import { uploadDocument } from '@/lib/api';
import {
    validateAttachment, redactPii, isImageFile, prepareImage, combineAttachmentTexts, MAX_ATTACHMENTS
} from '@/lib/attachments';
import type { Attachment, PiiItem } from '@/types/chat';

/**
 * Files attached to the chat input (up to MAX_ATTACHMENTS): validate → upload /
 * extract (all in parallel) → let the user review sensitive values → expose the
 * combined text to send.
 *
 * Each upload has its own AbortController, so removing one file cancels only
 * that upload; results that arrive for a removed file are ignored.
 */
export function useAttachment() {
    const [attachments, setAttachments] = useState<Attachment[]>([]);
    const [piiList,     setPiiList]     = useState<PiiItem[]>([]);
    const [error,       setError]       = useState<string | null>(null);

    const controllers = useRef(new Map<string, AbortController>());
    const countRef = useRef(0);

    // Cancel uploads and free image previews when the input unmounts.
    useEffect(() => () => {
        controllers.current.forEach(c => c.abort());
        controllers.current.clear();
    }, []);
    useEffect(() => { countRef.current = attachments.length; }, [attachments.length]);

    const revoke = (a?: Attachment) => { if (a?.previewUrl) URL.revokeObjectURL(a.previewUrl); };

    /** Merge newly found PII into the review list (default: redacted). */
    const mergePii = useCallback((found: { type: string; value: string }[] = []) => {
        if (found.length === 0) return;
        setPiiList(prev => {
            const seen = new Set(prev.map(p => p.value));
            return [...prev, ...found.filter(p => !seen.has(p.value)).map(p => ({ ...p, keep: false }))];
        });
    }, []);

    const uploadOne = useCallback(async (key: string, original: File) => {
        const controller = new AbortController();
        controllers.current.set(key, controller);
        try {
            const file = isImageFile(original) ? await prepareImage(original) : original;
            const data = await uploadDocument(file, controller.signal);
            if (!controllers.current.has(key)) return;           // removed meanwhile
            setAttachments(prev => prev.map(a => (a.key === key ? { ...a, result: data, isUploading: false } : a)));
            mergePii(data.piiList);
        } catch (err: unknown) {
            if (!controllers.current.has(key)) return;
            console.error('[useAttachment] upload failed:', err);
            setError(`${original.name || 'File'}: ${(err instanceof Error && err.message) || 'File extraction failed.'}`);
            setAttachments(prev => { revoke(prev.find(a => a.key === key)); return prev.filter(a => a.key !== key); });
        } finally {
            controllers.current.delete(key);
        }
    }, [mergePii]);

    /** Attach one or more files (from the picker, drag & drop or a pasted screenshot). */
    const attach = useCallback((files: File[] | FileList) => {
        const list = Array.from(files);
        if (list.length === 0) return;
        const free = MAX_ATTACHMENTS - countRef.current;
        if (free <= 0) { setError(`You can attach up to ${MAX_ATTACHMENTS} files per message.`); return; }

        const accepted: Attachment[] = [];
        const problems: string[] = [];
        for (const file of list.slice(0, free)) {
            const v = validateAttachment(file);
            if (v) { problems.push(`${file.name || 'Pasted image'}: ${v}`); continue; }
            accepted.push({
                key: crypto.randomUUID(), file, result: null, isUploading: true,
                previewUrl: isImageFile(file) ? URL.createObjectURL(file) : undefined
            });
        }
        if (list.length > free) problems.push(`Only ${MAX_ATTACHMENTS} files per message — ${list.length - free} were skipped.`);
        setError(problems.length ? problems.join(' ') : null);
        if (accepted.length === 0) return;

        countRef.current += accepted.length;
        setAttachments(prev => [...prev, ...accepted]);
        accepted.forEach(a => { void uploadOne(a.key, a.file); });
    }, [uploadOne]);

    const remove = useCallback((key: string) => {
        controllers.current.get(key)?.abort();
        controllers.current.delete(key);
        setAttachments(prev => { revoke(prev.find(a => a.key === key)); return prev.filter(a => a.key !== key); });
    }, []);

    // Drop PII entries that only belonged to a removed file.
    useEffect(() => {
        const present = new Set(attachments.flatMap(a => (a.result?.piiList ?? []).map(p => p.value)));
        setPiiList(list => (list.every(p => present.has(p.value)) ? list : list.filter(p => present.has(p.value))));
    }, [attachments]);

    const clear = useCallback(() => {
        controllers.current.forEach(c => c.abort());
        controllers.current.clear();
        setAttachments(prev => { prev.forEach(revoke); return []; });
        setPiiList([]);
        setError(null);
    }, []);

    const togglePii = useCallback((index: number) => {
        setPiiList(prev => prev.map((p, i) => (i === index ? { ...p, keep: !p.keep } : p)));
    }, []);

    const setAllPii = useCallback((keep: boolean) => {
        setPiiList(prev => prev.map(p => ({ ...p, keep })));
    }, []);

    const isUploading = attachments.some(a => a.isUploading);

    /** All attachment texts with the user's redaction choices applied — what gets sent to the model. */
    const textToSend = useMemo(() => combineAttachmentTexts(
        attachments
            .filter(a => a.result)
            .map(a => ({ name: a.file.name || 'image', text: redactPii(a.result!.text, piiList) }))
    ), [attachments, piiList]);

    return {
        attachments, piiList, isUploading, error,
        textToSend,
        attach, remove, clear, togglePii, setAllPii,
        dismissError: useCallback(() => setError(null), [])
    };
}
