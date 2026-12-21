import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ChatInput from '@/components/ChatInput';
import * as api from '@/lib/api';
import { insertIntoComposer } from '@/lib/commands';

vi.mock('@/lib/api', async () => {
    const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
    return { ...actual, searchSapObjects: vi.fn(), fetchSapDumps: vi.fn() };
});

const SID = '11111111-2222-3333-4444-555555555555';
const box = () => screen.getByLabelText('Message input') as HTMLTextAreaElement;
const type = (text: string) => {
    const el = box();
    fireEvent.change(el, { target: { value: text, selectionStart: text.length } });
};

describe('ChatInput commands and mentions', () => {
    beforeEach(() => {
        vi.mocked(api.searchSapObjects).mockReset();
        vi.mocked(api.fetchSapDumps).mockReset();
    });

    it('slash command fills the box and sets the category', () => {
        render(<ChatInput onSubmit={vi.fn()} minimal />);
        type('/rev');
        fireEvent.keyDown(box(), { key: 'Enter' });
        expect(box().value).toMatch(/^Review this code for ABAP Cloud/);
        expect((screen.getByLabelText('Prompt category') as HTMLSelectElement).value).toBe('abap-simple');
    });

    it('@ autocompletes objects from the connected system and inserts the name', async () => {
        vi.mocked(api.searchSapObjects).mockResolvedValue([
            { name: 'ZCL_SALES_UTIL', type: 'CLAS/OC', uri: '/sap/bc/adt/oo/classes/zcl_sales_util', packageName: 'ZSALES', description: 'Sales helpers' },
        ]);
        render(<ChatInput onSubmit={vi.fn()} minimal sapSessionId={SID} isSapConnected />);
        type('Explain @ZCL_SA');
        await screen.findByText('ZCL_SALES_UTIL', {}, { timeout: 2000 });
        expect(api.searchSapObjects).toHaveBeenCalledWith(SID, 'ZCL_SA');
        fireEvent.keyDown(box(), { key: 'Enter' });
        expect(box().value).toBe('Explain @ZCL_SALES_UTIL ');
    });

    it('no SAP connection: @ does not search', async () => {
        render(<ChatInput onSubmit={vi.fn()} minimal sapSessionId={SID} isSapConnected={false} />);
        type('Explain @ZCL_SA');
        await new Promise(r => setTimeout(r, 300));
        expect(api.searchSapObjects).not.toHaveBeenCalled();
    });

    it('short dump turns into an analysis prompt', async () => {
        vi.mocked(api.fetchSapDumps).mockResolvedValue([
            { id: 'd1', author: 'DEV', error: 'COMPUTE_INT_ZERODIVIDE', categories: [], summary: 'Runtime error COMPUTE_INT_ZERODIVIDE\nProgram ZSALES_REPORT' },
        ]);
        render(<ChatInput onSubmit={vi.fn()} minimal sapSessionId={SID} isSapConnected />);
        fireEvent.click(screen.getByText('Short dumps'));
        fireEvent.click(await screen.findByText('COMPUTE_INT_ZERODIVIDE'));
        expect(box().value).toMatch(/^Analyse this short dump/);
        expect(box().value).toContain('Program ZSALES_REPORT');
    });

    it('text from the command palette lands in the box', async () => {
        render(<ChatInput onSubmit={vi.fn()} minimal />);
        insertIntoComposer('Generate a RAP business object for: ', 'abap-complex');
        await waitFor(() => expect(box().value).toBe('Generate a RAP business object for: '));
        expect((screen.getByLabelText('Prompt category') as HTMLSelectElement).value).toBe('abap-complex');
    });
});
