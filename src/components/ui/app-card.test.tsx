import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { AppCard, CardGroup, InfoTile } from './app-card';

describe('AppCard', () => {
  it('renders the thumbnail, title, meta, footer pill and primary action', () => {
    const onAction = vi.fn();
    render(
      <AppCard
        title="Detailing Basics"
        meta="8 lessons · 42 min"
        footerLabel="Jane Detailer"
        statusLabel="In progress"
        actionLabel="Continue"
        onAction={onAction}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Detailing Basics' })).toBeInTheDocument();
    expect(screen.getByText('8 lessons · 42 min')).toBeInTheDocument();
    expect(screen.getByText('Jane Detailer')).toBeInTheDocument();
    expect(screen.getByText('In progress')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Continue/ }));
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('renders a loading skeleton state', () => {
    render(<AppCard title="Hidden" loading />);
    expect(screen.getByText('Loading')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Hidden' })).not.toBeInTheDocument();
  });

  it('disables the action when disabled', () => {
    render(<AppCard title="Sold out item" actionLabel="Unavailable" onAction={vi.fn()} disabled />);
    expect(screen.getByRole('button', { name: /Unavailable/ })).toBeDisabled();
  });
});

describe('CardGroup and InfoTile', () => {
  it('renders group title and children', () => {
    render(
      <CardGroup title="Departments">
        <InfoTile icon={<span>i</span>} title="Lounge" subtext="Food and drinks" />
      </CardGroup>,
    );
    expect(screen.getByRole('heading', { name: 'Departments' })).toBeInTheDocument();
    expect(screen.getByText('Lounge')).toBeInTheDocument();
    expect(screen.getByText('Food and drinks')).toBeInTheDocument();
  });
});
