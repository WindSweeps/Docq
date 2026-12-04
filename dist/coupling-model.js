const COUPLING_POLICY = 'docq/coupling-policy/v1';
const COUPLING_HIDDEN = 24;

export const fiberDemo = {
  id: 'fiber-demo',
  label: '双轴光纤耦合仿真',
  referenceMw: 1,
  axes: ['x', 'y'].map(id => ({id, label: id.toUpperCase(), unit: '步', min: -24, max: 24, step: 2})),
  start: [-14, 14]
};

export function validCouplingSetup(setup) {
  return typeof setup?.id === 'string' && setup.id.length > 0 &&
    typeof setup.label === 'string' && setup.label.length > 0 &&
    Number.isFinite(setup.referenceMw) && setup.referenceMw > 0 &&
    Array.isArray(setup.axes) && setup.axes.length > 0 &&
    new Set(setup.axes.map(axis => axis?.id)).size === setup.axes.length &&
    setup.axes.every(axis => typeof axis?.id === 'string' && typeof axis.label === 'string' &&
      typeof axis.unit === 'string' && [axis.min, axis.max, axis.step].every(Number.isFinite) &&
      axis.step > 0 && axis.max - axis.min >= axis.step);
}

export function validCouplingObservation(setup, observation) {
  return Number.isFinite(observation?.powerMw) && observation.powerMw >= 0 &&
    Number.isFinite(observation.powerMw / setup.referenceMw) &&
    Array.isArray(observation.position) && observation.position.length === setup.axes.length &&
    setup.axes.every(({min, max}, index) => {
      const value = observation.position[index];
      return Number.isFinite(value) && value >= min && value <= max;
    });
}

export function simulateCoupling(start = fiberDemo.start) {
  let position = [...start];
  function sample() {
    const [x, y] = position;
    // Gaussian mode overlap for two independently driven alignment axes.
    const powerMw = 0.86 * Math.exp(-0.5 * (((x - 8) / 12) ** 2 + ((y + 8) / 14) ** 2));
    return {position: [...position], powerMw};
  }
  return {
    setup: fiberDemo,
    sample,
    move(axis, target) {
      position[axis] = target;
      return sample();
    },
    restart(random) {
      position = fiberDemo.axes.map(({min, max, step}) =>
        min + step * Math.floor(random() * (1 + (max - min) / step)));
      return sample();
    }
  };
}

function couplingRandom(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function couplingMoves(setup, position) {
  return setup.axes.flatMap(({step, min, max}, axis) =>
    [-1, 1].flatMap((direction, offset) => {
      const target = position[axis] + step * direction;
      const tolerance = step * 1e-8;
      return target >= min - tolerance && target <= max + tolerance
        ? [{action: axis * 2 + offset, axis, target: Math.max(min, Math.min(max, target))}]
        : [];
    }));
}

function couplingInput(setup, observation) {
  return [
    ...setup.axes.map(({min, max}, axis) => 2 * (observation.position[axis] - min) / (max - min) - 1),
    Math.min(2, observation.powerMw / setup.referenceMw),
    1
  ];
}

function createCouplingPolicy(setup, random) {
  const axes = setup.axes.map(axis => axis.id);
  const weights = (rows, columns) => Array.from({length: rows}, () =>
    Array.from({length: columns}, () => (random() * 2 - 1) * 0.12));
  return {
    type: COUPLING_POLICY,
    axes,
    hidden: weights(COUPLING_HIDDEN, axes.length + 2),
    output: weights(axes.length * 2, COUPLING_HIDDEN + 1)
  };
}

export function compatibleCouplingPolicy(policy, setup) {
  const axes = setup.axes.map(axis => axis.id);
  const validWeights = (weights, rows, columns) => Array.isArray(weights) && weights.length === rows &&
    weights.every(row => Array.isArray(row) && row.length === columns && row.every(Number.isFinite));
  return policy?.type === COUPLING_POLICY && Array.isArray(policy.axes) &&
    policy.axes.length === axes.length && axes.every((id, index) => policy.axes[index] === id) &&
    validWeights(policy.hidden, COUPLING_HIDDEN, axes.length + 2) &&
    validWeights(policy.output, axes.length * 2, COUPLING_HIDDEN + 1);
}

function couplingPrediction(policy, input) {
  const dot = (weights, values) => weights.reduce((sum, weight, index) => sum + weight * values[index], 0);
  const hidden = [...policy.hidden.map(row => Math.tanh(dot(row, input))), 1];
  return {hidden, values: policy.output.map(row => dot(row, hidden))};
}

function learnCouplingTransition(policy, targetPolicy, transition) {
  const {input, action, reward, nextInput, nextActions} = transition;
  const {hidden, values} = couplingPrediction(policy, input);
  const nextValues = nextActions.length ? couplingPrediction(targetPolicy, nextInput).values : [];
  const future = nextActions.length ? Math.max(...nextActions.map(index => nextValues[index])) : 0;
  const error = Math.max(-1, Math.min(1, reward + 0.92 * future - values[action]));
  const output = policy.output[action];
  for (const [index, row] of policy.hidden.entries()) {
    const gradient = error * output[index] * (1 - hidden[index] ** 2);
    for (let column = 0; column < row.length; column++) row[column] += 0.012 * gradient * input[column];
  }
  for (let index = 0; index < output.length; index++) output[index] += 0.012 * error * hidden[index];
}

function bestCouplingMove(policy, setup, observation, moves) {
  const {values} = couplingPrediction(policy, couplingInput(setup, observation));
  return moves.reduce((best, move) => values[move.action] > values[best.action] ? move : best);
}

function couplingMeasure(setup, observation) {
  if (!validCouplingObservation(setup, observation)) throw new Error('电机位置或光功率读数无效');
  return {position: [...observation.position], powerMw: observation.powerMw};
}

function couplingPositionKey(setup, position) {
  return setup.axes.map(({min, step}, index) => Math.round((position[index] - min) / step)).join(',');
}

export async function runCoupling(environment, {policy, steps, seed = 42, onProgress = () => {}, signal}) {
  const {setup} = environment;
  const training = !policy;
  const random = couplingRandom(seed);
  const network = policy ?? createCouplingPolicy(setup, random);
  if (!compatibleCouplingPolicy(network, setup)) throw new Error('模型的电机轴与当前装置不兼容');
  const cancelled = () => signal?.throwIfAborted();
  const observe = async operation => {
    cancelled();
    const observation = couplingMeasure(setup, await operation());
    cancelled();
    return observation;
  };
  const before = await observe(() => environment.sample());
  let current = before;
  let best = before;
  let usedSteps = 0;
  const trace = [before.powerMw];
  const visited = new Set([couplingPositionKey(setup, before.position)]);
  const replay = [];
  let targetPolicy = training ? structuredClone(network) : null;
  onProgress({usedSteps, current, best, trace});

  for (let index = 0; index < steps; index++) {
    const episodeEnd = training && environment.restart && (index + 1) % 24 === 0;
    let moves = couplingMoves(setup, current.position);
    if (!training) {
      moves = moves.filter(({axis, target}) => {
        const position = [...current.position];
        position[axis] = target;
        return !visited.has(couplingPositionKey(setup, position));
      });
    }
    if (!moves.length) break;
    const exploration = 0.82 - 0.70 * index / steps;
    const move = training && random() < exploration
      ? moves[Math.floor(random() * moves.length)]
      : bestCouplingMove(network, setup, current, moves);
    const next = await observe(() => environment.move(move.axis, move.target));
    if (training) {
      const nextActions = episodeEnd || index + 1 === steps
        ? [] : couplingMoves(setup, next.position).map(item => item.action);
      replay[index % 768] = {
        input: couplingInput(setup, current),
        action: move.action,
        reward: (next.powerMw - current.powerMw) / setup.referenceMw,
        nextInput: couplingInput(setup, next),
        nextActions
      };
      for (let sample = 0; sample < 12; sample++) {
        learnCouplingTransition(network, targetPolicy, replay[Math.floor(random() * replay.length)]);
      }
      if ((index + 1) % 48 === 0) targetPolicy = structuredClone(network);
    }
    current = next;
    usedSteps++;
    if (current.powerMw > best.powerMw) best = current;
    if (!training) visited.add(couplingPositionKey(setup, current.position));
    trace.push(current.powerMw);
    if (!environment.restart || usedSteps % 32 === 0 || usedSteps === steps) {
      onProgress({usedSteps, current, best, trace});
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    if (episodeEnd && usedSteps < steps) {
      current = await observe(() => environment.restart(random));
      if (current.powerMw > best.powerMw) best = current;
    }
  }

  if (!usedSteps) throw new Error('当前位置没有在行程内的可用单步动作');

  // Return to the best measured point using the same bounded motor increments.
  for (const [axis, {step, min, max}] of setup.axes.entries()) {
    const tolerance = step * 0.05;
    for (let attempt = 0; attempt <= Math.ceil((max - min) / step); attempt++) {
      const delta = best.position[axis] - current.position[axis];
      if (Math.abs(delta) <= tolerance) break;
      const target = current.position[axis] + Math.max(-step, Math.min(step, delta));
      const next = await observe(() => environment.move(axis, target));
      if (Math.abs(best.position[axis] - next.position[axis]) >= Math.abs(delta)) {
        throw new Error('电机未能回到最佳实测位置');
      }
      current = next;
    }
    if (Math.abs(best.position[axis] - current.position[axis]) > tolerance) {
      throw new Error('电机未能回到最佳实测位置');
    }
  }
  const after = await observe(() => environment.sample());
  onProgress({usedSteps, current: after, best, trace});
  return {policy: network, before, after, best, usedSteps, trace, reward: (after.powerMw - before.powerMw) / setup.referenceMw};
}
