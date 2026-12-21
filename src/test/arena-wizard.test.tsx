import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ComparisonGrid from '@/components/ComparisonGrid';
import { buildGenerationPrompt } from '@/components/SpecWizard';
import { MAX_PROMPT_CHARS } from '@/lib/attachments';

const responses = [
    { modelId: 'claude' as const, content: 'Answer from Claude', latency: 0, streaming: false },
    { modelId: 'gpt4o' as const, content: 'Answer from GPT', latency: 0, streaming: false },
];

describe('comparison blind mode', () => {
    it('hides model names, keeps the order given, and accepts the right model', () => {
        const onAccept = vi.fn();
        render(<ComparisonGrid responses={responses} isLoading={false} onAccept={onAccept} prompt="p" blind order={['gpt4o', 'claude']} onToggleBlind={() => {}} />);
        expect(screen.queryByText('Claude')).toBeNull();
        expect(screen.queryByText('GPT')).toBeNull();
        expect(screen.getByText('Answer A')).toBeTruthy();
        fireEvent.click(screen.getByText('Keep Answer A'));
        expect(onAccept).toHaveBeenCalledWith('gpt4o');
    });
    it('shows model names when blind mode is off', () => {
        render(<ComparisonGrid responses={responses} isLoading={false} onAccept={vi.fn()} prompt="p" />);
        expect(screen.getByText('Claude')).toBeTruthy();
        expect(screen.getAllByText('Accept & Continue').length).toBe(2);
    });
});

describe('spec wizard prompt', () => {
    it('lists the agreed objects and the spec, within the prompt limit', () => {
        const p = buildGenerationPrompt('Travels with bookings.', [
            { name: 'ZI_TRAVEL', type: 'DDLS', purpose: 'Root view' },
            { name: 'ZBP_I_TRAVEL', type: 'CLAS', purpose: '' },
        ]);
        expect(p).toContain('- ZI_TRAVEL (CDS view): Root view\n- ZBP_I_TRAVEL (Class)');
        expect(p.endsWith('Travels with bookings.')).toBe(true);
        const long = buildGenerationPrompt('x'.repeat(MAX_PROMPT_CHARS * 2), [{ name: 'ZX', type: 'CLAS', purpose: '' }]);
        expect(long.length).toBeLessThanOrEqual(MAX_PROMPT_CHARS);
        expect(long).toContain('(Specification shortened to fit.)');
    });
});
