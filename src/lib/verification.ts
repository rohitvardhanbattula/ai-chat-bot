/**
 * The backend ends every checked ABAP answer with a markdown footer:
 *
 *   ---
 *   **Verification**[ — issues remained after all fix attempts]
 *   - ✅ **Compiled on the connected SAP system:** ZCL_X: compiles
 *   - ✅ **ABAP Cloud check:** no unreleased or deprecated objects …
 *   …
 *   **Remaining issues** (review before using this code)
 *   …
 *
 * It stays in the stored message (exports, history), and the UI turns it into chips.
 */

export type CheckStatus = 'pass' | 'fail' | 'unverified';

export interface CheckItem {
    status: CheckStatus;
    /** Short chip text, e.g. "Compiles on SAP". */
    title:  string;
    /** Full sentence from the backend. */
    text:   string;
}

export interface Verification {
    items:     CheckItem[];
    /** All fix passes were used and issues remain. */
    exhausted: boolean;
    /** Markdown with the remaining issues (only when exhausted). */
    remaining: string | null;
}

const RE_FOOTER = /\n---\n\*\*Verification\*\*( — issues remained after all fix attempts)?\n([\s\S]*)$/;
const RE_ITEM = /^- (✅|❌|⚠️|⚠|⚪)\s*\*\*(.+?):\*\*\s*(.*)$/;

function shortTitle(label: string, status: CheckStatus): string {
    const l = label.toLowerCase();
    if (l.startsWith('compiled on the connected sap system')) return 'Compiles on SAP';
    if (l === 'sap compiler') return 'SAP compile errors';
    if (l.startsWith('sap compile check unavailable')) return 'SAP check unavailable';
    if (l.startsWith('not compiled on sap')) return 'Not compiled on SAP';
    if (l.includes('abap cloud check') || l === 'api check') return 'Released APIs only';
    if (l.startsWith('sap released-api list')) return 'Unreleased APIs';
    if (l.startsWith('offline parser')) return 'Syntax errors';
    return status === 'pass' ? label : label;
}

function statusOf(icon: string): CheckStatus {
    if (icon === '✅') return 'pass';
    if (icon === '❌') return 'fail';
    return 'unverified';
}

export function splitVerification(content: string): { body: string; verification: Verification | null } {
    const text = content || '';
    const m = RE_FOOTER.exec(text);
    if (!m) return { body: text, verification: null };

    const body = text.slice(0, m.index);
    const rest = m[2];
    const [checksPart, ...remainingParts] = rest.split(/\n\*\*Remaining issues\*\*[^\n]*\n/);
    const items: CheckItem[] = [];
    for (const line of checksPart.split('\n')) {
        const im = RE_ITEM.exec(line.trim());
        if (!im) continue;
        const status = statusOf(im[1]);
        items.push({ status, title: shortTitle(im[2].trim(), status), text: `${im[2].trim()}: ${im[3].trim()}` });
    }
    const remaining = remainingParts.length ? remainingParts.join('\n').trim() || null : null;
    return { body, verification: { items, exhausted: !!m[1], remaining } };
}

/** Overall state for a compact badge. */
export function overallStatus(v: Verification | null): CheckStatus | null {
    if (!v || v.items.length === 0) return null;
    if (v.items.some(i => i.status === 'fail')) return 'fail';
    if (v.items.every(i => i.status === 'pass')) return 'pass';
    return v.items.some(i => i.status === 'pass') ? 'pass' : 'unverified';
}
