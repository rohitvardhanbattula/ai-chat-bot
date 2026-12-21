/**
 * Splits an answer into the development objects it contains, so the code panel
 * can show one tab per object and export them (plain files or abapGit).
 */

export type AbapObjectType = 'CLAS' | 'INTF' | 'PROG' | 'DDLS' | 'BDEF' | 'SRVD' | 'DCLS' | 'SNIPPET';

export interface AbapObject {
    /** Unique within one answer. */
    key:    string;
    name:   string;
    type:   AbapObjectType;
    source: string;
}

export const TYPE_LABEL: Record<AbapObjectType, string> = {
    CLAS: 'Class', INTF: 'Interface', PROG: 'Program', DDLS: 'CDS view',
    BDEF: 'Behaviour definition', SRVD: 'Service definition', DCLS: 'Access control', SNIPPET: 'Snippet',
};

/** File extension used for plain downloads (abapGit naming where it exists). */
export const FILE_EXT: Record<AbapObjectType, string> = {
    CLAS: 'clas.abap', INTF: 'intf.abap', PROG: 'prog.abap', DDLS: 'ddls.asddls',
    BDEF: 'bdef.asbdef', SRVD: 'srvd.srvdsrv', DCLS: 'dcls.asdcls', SNIPPET: 'abap',
};

const RE_FENCE = /```([\w-]*)[^\n]*\n([\s\S]*?)```/g;
const CODE_LANGS = new Set(['abap', 'cds', 'bdef', 'ddl', 'ddls', 'abap-cds', '']);
const RE_LOOKS_ABAP = /\b(CLASS|METHOD|DATA|SELECT|REPORT|INTERFACE|define\s+(root\s+)?view|define\s+behavior|ENDCLASS)\b/i;

function classify(src: string): { type: AbapObjectType; name: string | null; part?: 'impl' } {
    let m = /^\s*CLASS\s+([\w/]+)\s+DEFINITION\b[^.]*\bPUBLIC\b/im.exec(src);
    if (m) return { type: 'CLAS', name: m[1] };
    m = /^\s*CLASS\s+([\w/]+)\s+IMPLEMENTATION\b/im.exec(src);
    if (m && !/^\s*CLASS\s+[\w/]+\s+DEFINITION\b/im.test(src)) return { type: 'CLAS', name: m[1], part: 'impl' };
    m = /^\s*INTERFACE\s+([\w/]+)\s+PUBLIC\b/im.exec(src);
    if (m) return { type: 'INTF', name: m[1] };
    m = /\bdefine\s+(?:root\s+)?(?:view\s+entity|view|abstract\s+entity|custom\s+entity|table\s+entity|transient\s+view\s+entity)\s+([\w/]+)/i.exec(src);
    if (m) return { type: 'DDLS', name: m[1] };
    m = /\bdefine\s+behavior\s+for\s+([\w/]+)/i.exec(src);
    if (m || /^\s*(managed|unmanaged|projection|interface)\b[^;]*;/im.test(src)) {
        return { type: 'BDEF', name: m ? m[1] : null };
    }
    m = /\bdefine\s+service\s+([\w/]+)/i.exec(src);
    if (m) return { type: 'SRVD', name: m[1] };
    m = /\bdefine\s+role\s+([\w/]+)/i.exec(src);
    if (m) return { type: 'DCLS', name: m[1] };
    m = /^\s*(?:REPORT|PROGRAM)\s+([\w/]+)/im.exec(src);
    if (m) return { type: 'PROG', name: m[1] };
    return { type: 'SNIPPET', name: null };
}

export function extractObjects(markdown: string): AbapObject[] {
    const out: AbapObject[] = [];
    const byName = new Map<string, AbapObject>();
    let snippet = 0;
    RE_FENCE.lastIndex = 0;
    let fm: RegExpExecArray | null;
    while ((fm = RE_FENCE.exec(markdown || '')) !== null) {
        const lang = fm[1].toLowerCase();
        const src = fm[2].replace(/\s+$/, '');
        if (!CODE_LANGS.has(lang) || !src.trim()) continue;
        if (lang === '' && !RE_LOOKS_ABAP.test(src)) continue;

        const c = classify(src);
        const name = (c.name || '').toUpperCase();
        if (name && byName.has(`${c.type}:${name}`)) {
            // Definition and implementation in separate blocks → one object.
            const obj = byName.get(`${c.type}:${name}`)!;
            obj.source = `${obj.source}\n\n${src}`;
            continue;
        }
        const obj: AbapObject = {
            key: `${c.type}:${name || `snippet-${++snippet}`}`,
            name: name || (c.type === 'SNIPPET' ? `Snippet ${snippet}` : `${TYPE_LABEL[c.type]} ${out.length + 1}`),
            type: c.type,
            source: src,
        };
        if (name) byName.set(`${c.type}:${name}`, obj);
        out.push(obj);
    }
    return out;
}

/** abapGit file name stem: lower case, namespaces / → #. */
export const fileStem = (name: string) => name.toLowerCase().replace(/\//g, '#');
