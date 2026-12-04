import { cameraExposure } from './beam-camera-model.js';

let result = null;
self.onmessage = ({data}) => {
  if (data.type === 'trajectories') {
    result = data.result;
    return;
  }
  const {size, startMS, endMS, counts, peak, images} = cameraExposure(result, data.endMS, data.camera);
  self.postMessage({id: data.id, revision: data.revision, size, startMS, endMS, counts, peak, signal: images.signal}, [images.signal.buffer]);
};
