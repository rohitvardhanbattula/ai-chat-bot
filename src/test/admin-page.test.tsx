import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Admin from '@/pages/Admin';

const reply = (body: string, type: string, status = 200) =>
    Promise.resolve(new Response(body, { status, headers: { 'content-type': type } }));

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
afterEach(() => vi.restoreAllMocks());

describe('Admin page', () => {
    it('explains instead of crashing when the admin service is not behind this address', async () => {
        vi.spyOn(globalThis, 'fetch').mockImplementation(() => reply('<!doctype html><html></html>', 'text/html'));
        render(<MemoryRouter><Admin /></MemoryRouter>);
        expect(await screen.findByText('The admin service is not reachable from this address.')).toBeTruthy();
        expect(screen.getByText(/only works through the deployed app/)).toBeTruthy();
    });

    it('renders when the eval answer has no runs', async () => {
        const overview = { days: 30, totals: { requests: 0, tokens: 0, estCost: null, avgLatencyMs: 0, errors: 0, abapAnswers: 0, cleanFirstTry: 0, fixed: 0, issuesRemained: 0, compiledOnSap: 0, activeUsers: 0, registeredUsers: 1 } };
        vi.spyOn(globalThis, 'fetch').mockImplementation((u) =>
            reply(JSON.stringify(String(u).includes('overview') ? overview : {}), 'application/json'));
        render(<MemoryRouter><Admin /></MemoryRouter>);
        expect(await screen.findByText('Usage')).toBeTruthy();
        expect(screen.getByText('No usage in this period.')).toBeTruthy();
    });
});
