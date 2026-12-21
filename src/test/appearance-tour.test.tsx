import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { applyAppearance, loadAppearance, saveAppearance } from '@/lib/appearance';
import { rememberSystem, tierOf } from '@/lib/sapSystems';
import SapSystemBar from '@/components/SapSystemBar';
import OnboardingTour, { TOUR_KEY } from '@/components/OnboardingTour';

beforeEach(() => { localStorage.clear(); document.documentElement.className = ''; });

describe('appearance', () => {
    it('applies theme, dark class, density and text sizes to <html>, and remembers them', () => {
        applyAppearance();
        expect(document.documentElement.dataset.theme).toBe('navy');
        expect(document.documentElement.classList.contains('dark')).toBe(true);

        saveAppearance({ theme: 'light', density: 'compact', chatText: 'large', codeText: 'small' });
        const root = document.documentElement;
        expect(root.dataset.theme).toBe('light');
        expect(root.classList.contains('dark')).toBe(false);
        expect(root.dataset.density).toBe('compact');
        expect(root.style.getPropertyValue('--chat-scale')).toBe('1.12');
        expect(root.style.getPropertyValue('--code-size')).toBe('0.75rem');
        expect(loadAppearance().theme).toBe('light');

        saveAppearance({ theme: 'contrast' });
        expect(root.dataset.theme).toBe('contrast');
        expect(root.classList.contains('dark')).toBe(true);
    });
    it('survives broken stored data', () => {
        localStorage.setItem('appearance', '{not json');
        expect(loadAppearance().theme).toBe('navy');
    });
});

describe('SAP system bar', () => {
    it('guesses the landscape tier from the destination name', () => {
        expect(tierOf('S4P_PRD')).toBe('production');
        expect(tierOf('S4H-PROD-100')).toBe('production');
        expect(tierOf('S4Q_QAS')).toBe('quality');
        expect(tierOf('S4D_DEV')).toBe('development');
        expect(tierOf('SANDBOX')).toBe('development');
    });
    it('shows system details and a read-only note for production', () => {
        rememberSystem('c1', { destinationName: 'S4P_PRD', user: 'dev1', client: '100', language: 'en' });
        render(<SapSystemBar connectionId="c1" connected />);
        expect(screen.getByText('S4P_PRD')).toBeTruthy();
        expect(screen.getByText('User DEV1')).toBeTruthy();
        expect(screen.getByText(/only reads, it never changes anything/)).toBeTruthy();
    });
    it('renders nothing when not connected', () => {
        const { container } = render(<SapSystemBar connectionId="c1" connected={false} />);
        expect(container.innerHTML).toBe('');
    });
});

describe('onboarding tour', () => {
    const Page = () => (<><div data-tour="composer">box</div><div data-tour="search">search</div><OnboardingTour autoStart /></>);
    it('runs once over the targets on the page, then remembers it was done', async () => {
        const { unmount } = render(<Page />);
        await act(async () => { await new Promise(r => setTimeout(r, 700)); });
        expect(screen.getByText('Step 1 of 2')).toBeTruthy();
        fireEvent.click(screen.getByText('Next'));
        expect(screen.getByText('Step 2 of 2')).toBeTruthy();
        fireEvent.click(screen.getByText('Done'));
        expect(localStorage.getItem(TOUR_KEY)).toBe('1');
        unmount();
        render(<Page />);
        await act(async () => { await new Promise(r => setTimeout(r, 700)); });
        expect(screen.queryByText(/Step 1 of/)).toBeNull();
    });
});
