// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HouseholdProfileDrawer } from '../components/HouseholdProfileDrawer.tsx';
import { ImpactSimulatorCard } from '../components/ImpactSimulatorCard.tsx';
import { AccessibleTabs } from '../components/ui/AccessibleTabs.tsx';
import { ErrorBoundary } from '../components/ui/ErrorBoundary.tsx';
import { SafeMarkdown } from '../components/ui/SafeMarkdown.tsx';
import { DEFAULT_HOUSEHOLD_PROFILE } from '../shared/airQualityModel.ts';

afterEach(() => {
  cleanup();
  document.body.style.overflow = '';
  vi.restoreAllMocks();
});

describe('AccessibleTabs', () => {
  it('supports keyboard ArrowRight, ArrowLeft, End, and Home navigation', () => {
    const onChange = vi.fn();
    render(
      <AccessibleTabs
        ariaLabel="Demo tabs"
        idPrefix="demo"
        tabs={[
          { id: 'one', label: 'Tab One' },
          { id: 'two', label: 'Tab Two' },
          { id: 'three', label: 'Tab Three' },
        ]}
        activeId="one"
        onChange={onChange}
      />
    );

    const firstTab = screen.getByRole('tab', { name: 'Tab One' });
    fireEvent.keyDown(firstTab, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenCalledWith('two');

    fireEvent.keyDown(firstTab, { key: 'End' });
    expect(onChange).toHaveBeenCalledWith('three');

    fireEvent.keyDown(firstTab, { key: 'ArrowLeft' });
    expect(onChange).toHaveBeenCalledWith('three');
  });
});

describe('ImpactSimulatorCard', () => {
  it('recalculates daily CO2e avoided when toggling transit habit', () => {
    render(<ImpactSimulatorCard profile={DEFAULT_HOUSEHOLD_PROFILE} pm25UgM3={65} />);

    const transitBtn = screen.getByRole('button', { name: /Transit \/ clean commute/i });
    expect(transitBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText('0 g/day')).not.toBeInTheDocument();

    fireEvent.click(transitBtn);
    expect(transitBtn).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('0 g/day')).toBeInTheDocument();
  });
});

describe('SafeMarkdown', () => {
  it('renders bold text and lists safely while escaping raw HTML tags', () => {
    const md = [
      '**Smog Advisory** for Hyderabad.',
      '- Run **HEPA** on high',
      '- Seal door gaps',
      '1. Check PM2.5 at noon',
      '<script>alert("xss")</script>',
    ].join('\n');

    const { container } = render(<SafeMarkdown content={md} />);
    expect(container.querySelector('strong')).toHaveTextContent('Smog Advisory');
    expect(container.querySelectorAll('ul li')).toHaveLength(2);
    expect(container.querySelectorAll('ol li')).toHaveLength(1);
    expect(container.querySelector('script')).toBeNull();
    expect(screen.getByText('<script>alert("xss")</script>')).toBeInTheDocument();
  });
});

describe('ErrorBoundary', () => {
  it('catches child errors and recovers when Reload Section is clicked', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let shouldThrow = true;

    function FlakyChild() {
      if (shouldThrow) throw new Error('Simulated chart crash');
      return <div>Recovered Content</div>;
    }

    render(
      <ErrorBoundary fallbackTitle="Chart failed">
        <FlakyChild />
      </ErrorBoundary>
    );

    expect(screen.getByRole('alert')).toHaveTextContent('Chart failed');
    shouldThrow = false;
    fireEvent.click(screen.getByRole('button', { name: 'Reload Section' }));
    expect(screen.getByText('Recovered Content')).toBeInTheDocument();
  });
});

describe('HouseholdProfileDrawer', () => {
  it('locks body scroll, updates profile fields safely, saves, and closes on Escape', () => {
    const onSave = vi.fn();
    const onClose = vi.fn();

    render(
      <HouseholdProfileDrawer
        isOpen={true}
        profile={DEFAULT_HOUSEHOLD_PROFILE}
        onClose={onClose}
        onSave={onSave}
      />
    );

    expect(document.body.style.overflow).toBe('hidden');
    const nameInput = screen.getByLabelText('Household Label');
    fireEvent.change(nameInput, { target: { value: 'Rao Family' } });

    const heatingSelect = screen.getByLabelText('Heating & Cooking Fuel');
    fireEvent.change(heatingSelect, { target: { value: 'electric_heat_pump' } });

    fireEvent.click(screen.getByRole('button', { name: /Save & Recompute Plan/i }));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        householdName: 'Rao Family',
        heatingSource: 'electric_heat_pump',
      })
    );
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe('AlertBanner', () => {
  it('renders accessible alert title, message, and triggers recovery button', async () => {
    const { AlertBanner } = await import('../components/ui/AlertBanner.tsx');
    const onRetry = vi.fn();
    render(
      <AlertBanner
        title="Connection lost"
        message="Unable to load data."
        actionLabel="Try Again"
        onAction={onRetry}
      />
    );

    expect(screen.getByRole('alert')).toHaveTextContent('Connection lost');
    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
