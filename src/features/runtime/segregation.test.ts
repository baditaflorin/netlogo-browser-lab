import { describe, expect, it } from 'vitest';
import seed from '../../../data/source/models.seed.json';
import type { LibraryModel } from '../library/modelSchema';
import { createSimulation, stepSimulation, type SimulationState } from './simulation';

const model = seed.models.find((item) => item.id === 'segregation') as unknown as LibraryModel;

function run(steps: number, settings?: Record<string, number>, start = 42): SimulationState {
  let state = createSimulation(model, start, settings);
  for (let step = 0; step < steps; step += 1) state = stepSimulation(state);
  return state;
}

describe('segregation', () => {
  it('gives the same run for the same seed and settings', () => {
    expect(run(12, { density: 60 }, 7)).toEqual(run(12, { density: 60 }, 7));
    expect(run(12, { density: 60 }, 7).agents).not.toEqual(run(12, { density: 60 }, 8).agents);
  });

  it('follows both sliders', () => {
    expect(run(0).agents).toHaveLength(437);
    expect(run(0, { density: 40 }).agents).toHaveLength(224);
    expect(run(40, { similarWanted: 5 }).metrics.sameColorNeighbors).toBeLessThan(0.55);
    expect(run(40, { similarWanted: 70 }).metrics.sameColorNeighbors).toBeGreaterThan(0.95);
  });

  it('moves only dots that are not satisfied, to places where no other dot is', () => {
    const before = run(0);
    const after = stepSimulation(before);
    const moved = after.agents.filter(
      (agent, index) => agent.x !== before.agents[index].x || agent.y !== before.agents[index].y,
    );
    const unhappy = before.agents.filter((agent) => !agent.satisfied);

    expect(unhappy.length).toBeGreaterThan(20);
    expect(moved.map((agent) => agent.id)).toEqual(unhappy.map((agent) => agent.id));
    for (const agent of moved) {
      const nearest = Math.min(
        ...after.agents
          .filter((other) => other.id !== agent.id)
          .map((other) => Math.hypot(other.x - agent.x, other.y - agent.y)),
      );
      expect(nearest).toBeGreaterThanOrEqual(1.5);
    }
  });

  it('splits a mixed town when every dot wants only 35 percent', () => {
    for (let start = 42; start < 47; start += 1) {
      const end = run(20, undefined, start);
      expect(createSimulation(model, start).metrics.sameColorNeighbors).toBeLessThan(0.52);
      expect(end.metrics.satisfaction).toBe(1);
      expect(end.metrics.sameColorNeighbors).toBeGreaterThan(0.65);
    }
  });
});

describe('settings of the other models', () => {
  it.each(seed.models.filter((item) => item.id !== 'segregation').map((item) => item.id))(
    'every slider of %s changes the run',
    (id) => {
      const other = seed.models.find((item) => item.id === id) as unknown as LibraryModel;
      // Twelve cars: on a full road all cars crawl, whatever their acceleration is.
      const base: Record<string, number> = id === 'traffic-basic' ? { cars: 12 } : {};
      const after = (settings: Record<string, number>) => {
        let state = createSimulation(other, 42, { ...base, ...settings });
        for (let step = 0; step < 30; step += 1) state = stepSimulation(state);
        return { agents: state.agents, fields: state.fields, metrics: state.metrics };
      };
      for (const { name, min, max } of other.defaultParameters) {
        expect(after({ [name]: min })).not.toEqual(after({ [name]: max }));
      }
    },
  );
});
