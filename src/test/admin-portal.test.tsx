import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import DataTable, { type Column } from '@/pages/admin/DataTable';
import Admin from '@/pages/Admin';
import AppBanner from '@/components/AppBanner';
import { _setAppStatus, commandTemplate } from '@/lib/appStatus';
import type { AppStatus } from '@/lib/api';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
afterEach(() => { vi.restoreAllMocks(); _setAppStatus(null); });

const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));

interface Row { id: string; name: string; n: number; blocked: boolean }
const rows: Row[] = [
    { id: '1', name: 'asha', n: 3, blocked: false },
    { id: '2', name: 'rohit', n: 10, blocked: true },
    { id: '3', name: 'meera', n: 7, blocked: false },
];
const cols: Column<Row>[] = [
    { key: 'name', label: 'Name', value: r => r.name },
    { key: 'n', label: 'Chats', value: r => r.n, align: 'right' },
];

describe('DataTable', () => {
    it('searches, filters, sorts and selects', () => {
        const onSel = vi.fn();
        render(<DataTable rows={rows} columns={cols} rowKey={r => r.id} label="T" selectable selected={new Set()} onSelectedChange={onSel}
            filters={[{ id: 'blocked', label: 'Blocked', test: r => r.blocked }]} />);
        const names = () => within(screen.getByRole('table')).getAllByRole('row').slice(1).map(r => r.textContent);
        expect(names().map(t => t?.replace(/\d+/g, ''))).toEqual(['asha', 'meera', 'rohit']);
        fireEvent.click(screen.getByRole('button', { name: /Chats/ }));
        expect(names()[0]).toContain('asha');
        fireEvent.click(screen.getByRole('button', { name: /Chats/ }));
        expect(names()[0]).toContain('rohit');
        fireEvent.click(screen.getByRole('button', { name: /Blocked/ }));
        expect(names()).toHaveLength(1);
        fireEvent.click(screen.getByRole('button', { name: /^All/ }));
        fireEvent.change(screen.getByPlaceholderText('Search'), { target: { value: 'mee' } });
        expect(names()).toHaveLength(1);
        fireEvent.click(screen.getByLabelText('Select row'));
        expect([...onSel.mock.calls[0][0]]).toEqual(['3']);
    });
});

describe('Admin portal', () => {
    const user = {
        id: 'u1', username: 'rohit@answerthink.com', joined: '2026-11-01T00:00:00Z', verified: true, status: 'active', blockedNote: null, lockedUntil: null,
        own: { maxChats: null, maxMessages: null, plan: null, limitsUntil: null }, limits: { maxChats: 10, maxMessages: 20, source: 'default' },
        chats: 10, messages: 40, fullestChat: 20, atChatLimit: true, lastActive: new Date().toISOString(), requestsToday: 3, tokensToday: 900, requests30: 40, tokens30: 12000, promptsTotal: 41,
    };

    it('lists users with their limits and opens the edit panel', async () => {
        vi.spyOn(globalThis, 'fetch').mockImplementation(u => {
            const url = String(u);
            if (url.includes('whoami')) return json({ admin: true, email: 'admin@answerthink.com' });
            if (url.endsWith('/users')) return json({ users: [user], plans: [{ name: 'Power', maxChats: 50, maxMessages: 100 }], defaults: { maxChats: 10, maxMessages: 20 } });
            if (url.includes('/users/u1')) return json({ id: 'u1', username: user.username, perDay: [], models: [], checks: { abapAnswers: 0, clean: 0, fixed: 0, issues: 0 }, chats: [], history: [] });
            return json({});
        });
        render(<MemoryRouter initialEntries={['/admin?page=users']}><Admin /></MemoryRouter>);
        expect((await screen.findByText('rohit')).getAttribute('title')).toBe('rohit@answerthink.com');
        expect(screen.getByText('10 / 10')).toBeTruthy();
        expect(screen.getByRole('button', { name: /At chat limit 1/ })).toBeTruthy();
        fireEvent.click(screen.getByText('rohit'));
        expect(await screen.findByRole('button', { name: 'Save limits' })).toBeTruthy();
        expect(screen.getByRole('option', { name: /Power \(50 chats, 100 messages\)/ })).toBeTruthy();
        expect(screen.getByText(/What users write is not shown here/)).toBeTruthy();
    });
});

describe('Chat app: admin settings for the user', () => {
    const status: AppStatus = {
        banner: { text: 'New: /rap command', tone: 'success' }, maintenance: null, disabledModels: ['gemini'],
        limits: { maxChats: 10, maxMessages: 20, chatsUsed: 4, until: null }, commands: { '/review': 'Edited review text' },
    };
    it('shows the announcement, can dismiss it, and maintenance replaces it', () => {
        vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}));
        render(<AppBanner />);
        act(() => _setAppStatus(status));
        expect(screen.getByText('New: /rap command')).toBeTruthy();
        fireEvent.click(screen.getByLabelText('Dismiss announcement'));
        expect(screen.queryByText('New: /rap command')).toBeNull();
        act(() => _setAppStatus({ ...status, maintenance: { on: true, message: 'Back at 18:00' } }));
        expect(screen.getByRole('alert').textContent).toContain('Back at 18:00');
    });
    it('uses edited slash commands', () => {
        expect(commandTemplate(status, '/review', 'built-in')).toBe('Edited review text');
        expect(commandTemplate(status, '/test', 'built-in')).toBe('built-in');
    });
});
