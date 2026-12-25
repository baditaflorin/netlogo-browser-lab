import type { LibraryModel } from '../library/modelSchema';

export type AgentKind = 'sheep' | 'wolf' | 'red' | 'blue' | 'car' | 'ant' | 'buyer' | 'seller';

export type Agent = {
  id: number;
  kind: AgentKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  energy: number;
  satisfied?: boolean;
  sameColor?: number;
};

export type FieldCell = {
  x: number;
  y: number;
  value: number;
};

export type SimulationState = {
  kind: LibraryModel['simulationKind'];
  tick: number;
  width: number;
  height: number;
  agents: Agent[];
  fields: FieldCell[];
  metrics: Record<string, number>;
  parameters: Record<string, number>;
  seed: number;
};

type Start = Omit<SimulationState, 'parameters' | 'seed'>;
type Rng = () => number;

/** The same seed and the same settings always give the same run. */
export function createSimulation(
  model: LibraryModel,
  seed = 42,
  settings: Record<string, number> = {},
): SimulationState {
  const defaults = Object.fromEntries(
    model.defaultParameters.map((parameter) => [parameter.name, parameter.default]),
  );
  const parameters = { ...defaults, ...settings };
  return { ...createStart(model.simulationKind, parameters, mulberry32(seed)), parameters, seed };
}

function createStart(
  kind: SimulationState['kind'],
  parameters: Record<string, number>,
  rng: Rng,
): Start {
  switch (kind) {
    case 'wolf-sheep':
      return createWolfSheep(parameters, rng);
    case 'segregation':
      return createSegregation(parameters, rng);
    case 'traffic':
      return createTraffic(parameters, rng);
    case 'ants':
      return createAnts(parameters, rng);
    case 'market':
      return createMarket(parameters, rng);
  }
}

export function stepSimulation(state: SimulationState): SimulationState {
  switch (state.kind) {
    case 'wolf-sheep':
      return stepWolfSheep(state);
    case 'segregation':
      return stepSegregation(state);
    case 'traffic':
      return stepTraffic(state);
    case 'ants':
      return stepAnts(state);
    case 'market':
      return stepMarket(state);
  }
}

function createWolfSheep(params: Record<string, number>, rng: Rng): Start {
  const fields = grid(28, 20, () => 0.35 + rng() * 0.65);
  const sheep = agents(params.initialSheep ?? 90, 'sheep', rng, 100, 70);
  const wolves = agents(params.initialWolves ?? 35, 'wolf', rng, 100, 70);
  return metrics({
    kind: 'wolf-sheep',
    tick: 0,
    width: 100,
    height: 70,
    fields,
    agents: [...sheep, ...wolves],
    metrics: {},
  });
}

function stepWolfSheep(state: SimulationState): SimulationState {
  // Eaten grass (0.05) can be eaten again (above 0.5) after about this many ticks.
  const growth = 0.45 / (state.parameters.grassRegrowth ?? 8);
  const fields = state.fields.map((cell) => ({ ...cell, value: Math.min(1, cell.value + growth) }));
  const agents = state.agents
    .map((agent) => {
      const nearest = nearestOther(agent, state.agents, agent.kind === 'wolf' ? 'sheep' : 'wolf');
      const chase =
        agent.kind === 'wolf' && nearest
          ? direction(agent, nearest, 0.8)
          : randomDrift(agent.id + state.tick);
      const avoid =
        agent.kind === 'sheep' && nearest ? direction(nearest, agent, 0.6) : { x: 0, y: 0 };
      const next = wrap(
        {
          ...agent,
          x: agent.x + agent.vx + chase.x + avoid.x,
          y: agent.y + agent.vy + chase.y + avoid.y,
        },
        state,
      );
      next.energy -= agent.kind === 'wolf' ? 0.55 : 0.2;
      if (agent.kind === 'sheep') {
        const cell = fields[Math.abs(Math.floor(next.x + next.y * 3)) % fields.length];
        if (cell.value > 0.5) {
          next.energy += 2.2;
          cell.value = 0.05;
        }
      }
      if (agent.kind === 'wolf' && nearest && distance(next, nearest) < 3.2) {
        next.energy += 8;
      }
      return next;
    })
    .filter((agent) => agent.energy > 0);

  const eaten = new Set<number>();
  agents.forEach((wolf) => {
    if (wolf.kind !== 'wolf') return;
    const sheep = nearestOther(wolf, agents, 'sheep');
    if (sheep && distance(wolf, sheep) < 3.2) eaten.add(sheep.id);
  });
  const survivors = agents.filter((agent) => !eaten.has(agent.id));
  const born = survivors.flatMap((agent) =>
    agent.energy > 13 && (agent.id + state.tick) % 17 === 0
      ? [{ ...agent, id: agent.id + 10000 + state.tick, energy: agent.energy / 2 }]
      : [],
  );
  return metrics({ ...state, tick: state.tick + 1, fields, agents: [...survivors, ...born] });
}

const neighborDistance = 9;
const freeDistance = 1.5;

function createSegregation(params: Record<string, number>, rng: Rng): Start {
  const count = Math.round(((params.density ?? 78) / 100) * 560);
  const dots = agents(count, 'red', rng, 100, 70).map(
    (agent, index): Agent => ({
      ...agent,
      kind: index % 2 === 0 ? 'red' : 'blue',
    }),
  );
  return metrics({
    kind: 'segregation',
    tick: 0,
    width: 100,
    height: 70,
    fields: [],
    agents: askNeighbors(dots, params.similarWanted ?? 35),
    metrics: {},
  });
}

function stepSegregation(state: SimulationState): SimulationState {
  const rng = stepRng(state);
  const agents = [...state.agents];
  agents.forEach((agent, index) => {
    if (agent.satisfied === false) {
      agents[index] = { ...agent, ...freePlace(agent, agents, state, rng) };
    }
  });
  return metrics({
    ...state,
    tick: state.tick + 1,
    agents: askNeighbors(agents, state.parameters.similarWanted ?? 35),
  });
}

/** A dot is satisfied when at least the wanted percentage of its neighbors has its color. */
function askNeighbors(agents: Agent[], similarWanted: number): Agent[] {
  return agents.map((agent) => {
    const neighbors = agents.filter(
      (other) => other.id !== agent.id && distance(agent, other) < neighborDistance,
    );
    const similar = neighbors.filter((other) => other.kind === agent.kind).length;
    return {
      ...agent,
      satisfied: similar * 100 >= similarWanted * neighbors.length,
      sameColor: neighbors.length === 0 ? undefined : similar / neighbors.length,
    };
  });
}

/** A place drawn by lot where no other dot is. If 200 draws find none, the dot stays. */
function freePlace(agent: Agent, agents: Agent[], state: SimulationState, rng: Rng) {
  for (let draw = 0; draw < 200; draw += 1) {
    const place = { x: rng() * state.width, y: rng() * state.height };
    if (agents.every((other) => distance(place, other) >= freeDistance)) return place;
  }
  return { x: agent.x, y: agent.y };
}

function createTraffic(params: Record<string, number>, rng: Rng): Start {
  const count = Math.round(params.cars ?? 38);
  const cars = agents(count, 'car', rng, 100, 70).map((agent, index) => ({
    ...agent,
    x: (index / count) * 100,
    y: 35 + Math.sin(index) * 2,
    vx: 0.4 + rng() * 0.8,
  }));
  return metrics({
    kind: 'traffic',
    tick: 0,
    width: 100,
    height: 70,
    fields: [],
    agents: cars,
    metrics: {},
  });
}

function stepTraffic(state: SimulationState): SimulationState {
  const sorted = [...state.agents].sort((a, b) => a.x - b.x);
  const acceleration = state.parameters.acceleration ?? 0.06;
  const agents = sorted.map((car, index) => {
    const next = sorted[(index + 1) % sorted.length];
    const gap = next.x > car.x ? next.x - car.x : state.width - car.x + next.x;
    const speed = gap < 8 ? Math.max(0.15, car.vx - 0.18) : Math.min(1.8, car.vx + acceleration);
    return { ...car, vx: speed, x: (car.x + speed) % state.width };
  });
  return metrics({ ...state, tick: state.tick + 1, agents });
}

function createAnts(params: Record<string, number>, rng: Rng): Start {
  return metrics({
    kind: 'ants',
    tick: 0,
    width: 100,
    height: 70,
    fields: grid(34, 22, () => 0),
    agents: agents(params.ants ?? 75, 'ant', rng, 100, 70).map((agent) => ({
      ...agent,
      x: 50,
      y: 35,
      energy: rng() > 0.5 ? 1 : 0,
    })),
    metrics: {},
  });
}

function stepAnts(state: SimulationState): SimulationState {
  const food = { x: 84, y: 18 };
  const home = { x: 50, y: 35 };
  const kept = 1 - (state.parameters.evaporation ?? 7) / 100;
  const fields = state.fields.map((cell) => ({ ...cell, value: cell.value * kept }));
  const ants = state.agents.map((ant) => {
    const target = ant.energy > 0.8 ? home : food;
    const pull = direction(ant, target, 0.45);
    const jitter = randomDrift(ant.id + state.tick);
    const next = wrap(
      { ...ant, x: ant.x + pull.x + jitter.x, y: ant.y + pull.y + jitter.y },
      state,
    );
    const cell = fields[Math.abs(Math.floor(next.x / 3 + next.y / 3)) % fields.length];
    cell.value = Math.min(1, cell.value + (ant.energy > 0.8 ? 0.12 : 0.02));
    if (distance(next, food) < 4) next.energy = 1;
    if (distance(next, home) < 4) next.energy = 0;
    return next;
  });
  return metrics({ ...state, tick: state.tick + 1, fields, agents: ants });
}

function createMarket(params: Record<string, number>, rng: Rng): Start {
  const buyers = agents(params.buyers ?? 50, 'buyer', rng, 100, 70);
  const sellers = agents(params.sellers ?? 45, 'seller', rng, 100, 70);
  return metrics({
    kind: 'market',
    tick: 0,
    width: 100,
    height: 70,
    fields: [],
    agents: [...buyers, ...sellers],
    metrics: { price: 50 },
  });
}

function stepMarket(state: SimulationState): SimulationState {
  const price = state.metrics.price ?? 50;
  const pressure =
    state.agents.filter((agent) => agent.kind === 'buyer').length -
    state.agents.filter((agent) => agent.kind === 'seller').length;
  const volatility = (state.parameters.volatility ?? 6) / 100;
  const swing = price * volatility * (stepRng(state)() * 2 - 1);
  const nextPrice = Math.max(5, Math.min(95, price + pressure * 0.01 + swing));
  const agents = state.agents.map((agent) => {
    const center = agent.kind === 'buyer' ? nextPrice : 100 - nextPrice;
    return wrap(
      {
        ...agent,
        x: agent.x + (center - agent.x) * 0.02 + randomDrift(agent.id + state.tick).x,
        y: agent.y + randomDrift(agent.id).y,
      },
      state,
    );
  });
  return metrics({
    ...state,
    tick: state.tick + 1,
    agents,
    metrics: { ...state.metrics, price: nextPrice },
  });
}

function agents(count: number, kind: AgentKind, rng: Rng, width: number, height: number): Agent[] {
  return Array.from({ length: Math.max(0, Math.round(count)) }, (_, index) => ({
    id: index + 1,
    kind,
    x: rng() * width,
    y: rng() * height,
    vx: rng() - 0.5,
    vy: rng() - 0.5,
    energy: 6 + rng() * 8,
  }));
}

function grid(cols: number, rows: number, value: () => number): FieldCell[] {
  return Array.from({ length: cols * rows }, (_, index) => ({
    x: index % cols,
    y: Math.floor(index / cols),
    value: value(),
  }));
}

function metrics<State extends Start>(state: State): State {
  const counts = state.agents.reduce<Record<string, number>>((acc, agent) => {
    acc[agent.kind] = (acc[agent.kind] ?? 0) + 1;
    return acc;
  }, {});
  const sameColor = state.agents.flatMap((agent) => agent.sameColor ?? []);
  const own =
    state.kind === 'segregation'
      ? { sameColorNeighbors: average(sameColor) }
      : { averageSpeed: average(state.agents.map((agent) => Math.abs(agent.vx))) };
  const satisfaction =
    state.agents.filter((agent) => agent.satisfied).length / Math.max(1, state.agents.length);
  return { ...state, metrics: { ...state.metrics, ...counts, ...own, satisfaction } };
}

function average(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
}

/** Chance for one step, the same again for the same seed and tick. */
function stepRng(state: SimulationState): Rng {
  return mulberry32(Math.imul(state.seed + 1, 0x9e3779b1) + state.tick);
}

function mulberry32(seed: number): Rng {
  return () => {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function wrap(agent: Agent, state: SimulationState): Agent {
  return {
    ...agent,
    x: (agent.x + state.width) % state.width,
    y: (agent.y + state.height) % state.height,
  };
}

function distance(a: Pick<Agent, 'x' | 'y'>, b: Pick<Agent, 'x' | 'y'>): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function nearestOther(agent: Agent, agents: Agent[], kind: AgentKind): Agent | undefined {
  return agents
    .filter((other) => other.kind === kind)
    .sort((a, b) => distance(agent, a) - distance(agent, b))[0];
}

function direction(from: Pick<Agent, 'x' | 'y'>, to: Pick<Agent, 'x' | 'y'>, scale: number) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.max(1, Math.hypot(dx, dy));
  return { x: (dx / length) * scale, y: (dy / length) * scale };
}

function randomDrift(seed: number) {
  const rng = mulberry32(seed);
  return { x: rng() - 0.5, y: rng() - 0.5 };
}
