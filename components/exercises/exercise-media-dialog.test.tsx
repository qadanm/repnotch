// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { ExerciseMediaDialog } from './exercise-media-dialog';

function renderDialog(compact = false) {
  return render(
    <ExerciseMediaDialog
      exerciseName="Barbell bench press"
      displayName="Barbell bench press"
      equipmentType="BARBELL"
      compact={compact}
    />,
  );
}

describe('ExerciseMediaDialog', () => {
  it('opens a setup viewer with a neutral equipment glyph and no shared images', async () => {
    const user = userEvent.setup();
    const { container } = renderDialog();

    await user.click(
      screen.getByRole('button', { name: 'View technique for Barbell bench press' }),
    );
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('Setup notes')).toBeInTheDocument();
    expect(screen.getByText(/joint lines up with the pivot/i)).toBeInTheDocument();
    expect(screen.getByText(/required equipment: barbell/i)).toBeInTheDocument();
    expect(screen.getByText(/no shared demonstration image/i)).toBeInTheDocument();
    const commons = screen.getByRole('link', { name: /search wikimedia commons/i });
    expect(commons).toHaveAttribute('href', expect.stringContaining('commons.wikimedia.org'));
    expect(commons).toHaveAttribute('target', '_blank');
  });

  it('renders a fixed neutral glyph for the compact catalog slot, never a frame image', () => {
    const { container } = renderDialog(true);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('svg')).not.toBeNull();
    expect(
      screen.getByRole('button', { name: 'View technique for Barbell bench press' }),
    ).toHaveClass('size-16');
  });

  it('closes with Escape and can be reopened', async () => {
    const user = userEvent.setup();
    renderDialog();
    const open = () =>
      user.click(screen.getByRole('button', { name: 'View technique for Barbell bench press' }));
    await open();
    expect(screen.getByText('Setup notes')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByText('Setup notes')).not.toBeInTheDocument();
    await open();
    expect(screen.getByText('Setup notes')).toBeInTheDocument();
  });
});
