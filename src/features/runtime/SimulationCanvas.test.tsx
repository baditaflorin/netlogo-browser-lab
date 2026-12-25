import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import seed from '../../../data/source/models.seed.json';
import type { LibraryModel } from '../library/modelSchema';
import { SimulationCanvas } from './SimulationCanvas';

it('shows a slider for every setting of the model and starts again when one is moved', () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  const model = seed.models.find((item) => item.id === 'segregation') as unknown as LibraryModel;
  render(<SimulationCanvas model={model} />);

  expect(screen.getByText('35%')).toBeInTheDocument();
  expect(screen.getByText('219')).toBeInTheDocument();
  fireEvent.click(screen.getByTitle('Step'));
  expect(screen.getByText('tick 1')).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText('Density'), { target: { value: '40' } });
  expect(screen.getByText('40%')).toBeInTheDocument();
  expect(screen.getAllByText('112')).toHaveLength(2);
  expect(screen.getByText('tick 0')).toBeInTheDocument();
});
