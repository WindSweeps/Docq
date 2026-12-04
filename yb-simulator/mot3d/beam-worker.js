import { simulate } from './beam-physics.js';

self.onmessage = ({data: params}) => {
  const result = simulate(params);
  const transfer = Object.values(result).filter(ArrayBuffer.isView).map(view => view.buffer);
  self.postMessage(result, transfer);
};
