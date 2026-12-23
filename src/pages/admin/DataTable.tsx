import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Download, Search } from 'lucide-react';
import { downloadCsv } from './adminApi';

/**
 * One table for every admin page: search, sortable columns, quick filters, paging,
 * optional row selection, row click, and CSV export of exactly what is filtered.
 */
export interface Column<T> {
    key: string;
    label: string;
    /** Value used for sorting, searching and CSV. */
    value: (row: T) => string | number | boolean | null | undefined;
    render?: (row: T) => ReactNode;
    align?: 'left' | 'right';
    className?: string;
    /** Hide on narrow screens. */
    optional?: boolean;
}
export interface Filter<T> { id: string; label: string; test: (row: T) => boolean }

interface Props<T> {
    rows: T[];
    columns: Column<T>[];
    rowKey: (row: T) => string;
    label: string;
    csvName?: string;
    filters?: Filter<T>[];
    initialFilter?: string;
    initialSort?: { key: string; dir: 'asc' | 'desc' };
    searchPlaceholder?: string;
    onRowClick?: (row: T) => void;
    selectable?: boolean;
    selected?: Set<string>;
    onSelectedChange?: (ids: Set<string>) => void;
    pageSize?: number;
    empty?: ReactNode;
    toolbar?: ReactNode;
}

export default function DataTable<T>({
    rows, columns, rowKey, label, csvName, filters = [], initialFilter = 'all', initialSort, searchPlaceholder = 'Search',
    onRowClick, selectable, selected, onSelectedChange, pageSize = 25, empty, toolbar,
}: Props<T>) {
    const [q, setQ] = useState('');
    const [filter, setFilter] = useState(initialFilter);
    const [sort, setSort] = useState(initialSort ?? { key: columns[0]?.key, dir: 'asc' as const });
    const [page, setPage] = useState(0);

    useEffect(() => { setPage(0); }, [q, filter, rows]);

    const visible = useMemo(() => {
        const f = filters.find(x => x.id === filter);
        const needle = q.trim().toLowerCase();
        let out = rows.filter(r => (!f || f.test(r)) && (!needle || columns.some(c => String(c.value(r) ?? '').toLowerCase().includes(needle))));
        const col = columns.find(c => c.key === sort.key);
        if (col) {
            const dir = sort.dir === 'asc' ? 1 : -1;
            out = [...out].sort((a, b) => {
                const x = col.value(a), y = col.value(b);
                if (x === y) return 0;
                if (x === null || x === undefined || x === '') return 1;
                if (y === null || y === undefined || y === '') return -1;
                return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))) * dir;
            });
        }
        return out;
    }, [rows, columns, filters, filter, q, sort]);

    const pages = Math.max(1, Math.ceil(visible.length / pageSize));
    const shown = visible.slice(page * pageSize, page * pageSize + pageSize);
    const allShownSelected = selectable && shown.length > 0 && shown.every(r => selected?.has(rowKey(r)));

    const toggleSort = (key: string) => setSort(s => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }));
    const toggle = (id: string) => {
        const next = new Set(selected);
        if (next.has(id)) next.delete(id); else next.add(id);
        onSelectedChange?.(next);
    };
    const toggleAll = () => {
        const next = new Set(selected);
        shown.forEach(r => (allShownSelected ? next.delete(rowKey(r)) : next.add(rowKey(r))));
        onSelectedChange?.(next);
    };

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
                <label className="relative">
                    <span className="sr-only">{searchPlaceholder}</span>
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" aria-hidden />
                    <input value={q} onChange={e => setQ(e.target.value)} placeholder={searchPlaceholder}
                        className="h-8 w-56 rounded-md border border-input bg-background pl-8 pr-2 text-sm" />
                </label>
                {filters.length > 0 && (
                    <div className="flex flex-wrap gap-1" role="group" aria-label="Filter">
                        {[{ id: 'all', label: 'All' }, ...filters].map(f => {
                            const n = f.id === 'all' ? rows.length : rows.filter((filters.find(x => x.id === f.id) as Filter<T>).test).length;
                            return (
                                <button key={f.id} onClick={() => setFilter(f.id)} aria-pressed={filter === f.id}
                                    className={`h-8 rounded-md px-2.5 text-xs border ${filter === f.id ? 'border-primary bg-primary/10 text-foreground' : 'border-border text-muted-foreground hover:text-foreground'}`}>
                                    {f.label} <span className="tabular-nums opacity-70">{n}</span>
                                </button>
                            );
                        })}
                    </div>
                )}
                <div className="ml-auto flex items-center gap-2">
                    {toolbar}
                    {csvName && (
                        <button onClick={() => downloadCsv(csvName, columns.map(c => ({ label: c.label, value: c.value as (r: never) => unknown })), visible)}
                            className="flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-xs text-muted-foreground hover:text-foreground">
                            <Download className="w-3.5 h-3.5" /> Export CSV
                        </button>
                    )}
                </div>
            </div>

            <div className="overflow-x-auto rounded-md border border-border">
                <table className="w-full text-sm" aria-label={label}>
                    <thead className="bg-muted/40 text-xs text-muted-foreground">
                        <tr>
                            {selectable && (
                                <th className="w-9 px-3 py-2">
                                    <input type="checkbox" aria-label="Select all on this page" checked={!!allShownSelected} onChange={toggleAll} className="accent-primary" />
                                </th>
                            )}
                            {columns.map(c => (
                                <th key={c.key} scope="col" aria-sort={sort.key === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                                    className={`px-3 py-2 font-normal whitespace-nowrap ${c.align === 'right' ? 'text-right' : 'text-left'} ${c.optional ? 'hidden lg:table-cell' : ''}`}>
                                    <button onClick={() => toggleSort(c.key)} className="inline-flex items-center gap-1 hover:text-foreground">
                                        {c.label}
                                        {sort.key === c.key && (sort.dir === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />)}
                                    </button>
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody className="tabular-nums">
                        {shown.map(r => {
                            const id = rowKey(r);
                            return (
                                <tr key={id} onClick={onRowClick ? () => onRowClick(r) : undefined}
                                    className={`border-t border-border/70 ${onRowClick ? 'cursor-pointer hover:bg-muted/40' : ''} ${selected?.has(id) ? 'bg-primary/5' : ''}`}>
                                    {selectable && (
                                        <td className="px-3 py-2" onClick={e => e.stopPropagation()}>
                                            <input type="checkbox" aria-label="Select row" checked={!!selected?.has(id)} onChange={() => toggle(id)} className="accent-primary" />
                                        </td>
                                    )}
                                    {columns.map(c => (
                                        <td key={c.key} className={`px-3 py-2 ${c.align === 'right' ? 'text-right' : ''} ${c.optional ? 'hidden lg:table-cell' : ''} ${c.className || ''}`}>
                                            {c.render ? c.render(r) : String(c.value(r) ?? '–')}
                                        </td>
                                    ))}
                                </tr>
                            );
                        })}
                        {shown.length === 0 && (
                            <tr><td colSpan={columns.length + (selectable ? 1 : 0)} className="px-3 py-8 text-center text-sm text-muted-foreground">
                                {rows.length === 0 ? (empty || 'Nothing here yet.') : 'Nothing matches the search or filter.'}
                            </td></tr>
                        )}
                    </tbody>
                </table>
            </div>

            {visible.length > pageSize && (
                <div className="flex items-center justify-end gap-2 text-xs text-muted-foreground">
                    <span className="tabular-nums">{page * pageSize + 1}–{Math.min(visible.length, (page + 1) * pageSize)} of {visible.length}</span>
                    <button onClick={() => setPage(p => Math.max(0, p - 1))} disabled={page === 0} aria-label="Previous page"
                        className="rounded-md border border-border p-1 disabled:opacity-40"><ChevronLeft className="w-3.5 h-3.5" /></button>
                    <button onClick={() => setPage(p => Math.min(pages - 1, p + 1))} disabled={page >= pages - 1} aria-label="Next page"
                        className="rounded-md border border-border p-1 disabled:opacity-40"><ChevronRight className="w-3.5 h-3.5" /></button>
                </div>
            )}
        </div>
    );
}
