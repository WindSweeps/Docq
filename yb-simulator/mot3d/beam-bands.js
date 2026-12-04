export function makeBand(model, wavelengthNM, transition) {
  const indices = model.params.beams.flatMap((beam, i) => beam.wavelengthNM === wavelengthNM ? [i] : []);
  return {
    transition, indices, directions:indices.map(i => model.directions[i]),
    helicities:indices.map(i => model.helicities[i]), profiles:indices.map(i => model.profiles[i]),
    peakS:indices.map(i => model.peakS[i]), fieldSlope:model.fieldSlope, bias:model.bias,
    sublevelRates:model.sublevelRates ? new Float64Array(3 * indices.length) : null,
    output:new Float64Array(3 + indices.length), saturation:new Float64Array(indices.length),
    rate:0,
  };
}

export function sumScatteringRates(output) {
  let total = 0;
  for (let j = 3; j < output.length; j += 2) total += output[j] + (output[j + 1] ?? 0);
  return total;
}

export function sharedGroundScales(blueFraction, greenFraction, scales) {
  // 保持各激发态与基态的单色布居比，统一归一化共同的基态。
  const norm = 1 - blueFraction * greenFraction;
  scales[0] = (1 - greenFraction) / norm;
  scales[1] = (1 - blueFraction) / norm;
}

export function evaluateBands(x, y, z, vx, vy, vz, bands, output, saturation, evaluateLine) {
  for (const band of bands.lines) {
    if (!band.indices.length) continue;
    evaluateLine(x, y, z, vx, vy, vz, band, band.output, band.saturation, band.transition);
    band.rate = sumScatteringRates(band.output);
  }
  const {blue, green, scales} = bands;
  sharedGroundScales(blue.rate / blue.transition.gamma, green.rate / green.transition.gamma, scales);
  for (let color=0; color<bands.lines.length; color++) {
    const band = bands.lines[color], scale = scales[color];
    band.rate *= scale;
    for (let j=0; j<band.output.length; j++) band.output[j] *= scale;
    for (let j=0; j<band.indices.length; j++) {
      const original = band.indices[j];
      output[3+original] = band.output[3+j];
      saturation[original] = band.saturation[j];
    }
  }
  for (let a=0; a<3; a++) output[a] = blue.output[a] + green.output[a];
  return output;
}

export function greenRecoilFluctuation(green, duration, rng, delta) {
  // 中点积分已包含平均吸收动量。逐事件采样窄线的吸收与各向同性发射。
  for (let axis=0; axis<3; axis++) delta[axis] = -duration * green.output[axis];
  const limit = Math.exp(-green.rate * duration);
  for (let product=rng.uniform(); product>limit; product*=rng.uniform()) {
    let j = 0, draw = green.rate * rng.uniform();
    while (j < green.directions.length - 1 && draw >= green.output[3+j]) draw -= green.output[3+j++];
    const z = 2*rng.uniform()-1, phi = 2*Math.PI*rng.uniform(), radial = Math.sqrt(1-z*z);
    const d = green.directions[j], recoil = green.transition.recoil;
    delta[0] += recoil * (d[0] - radial*Math.cos(phi));
    delta[1] += recoil * (d[1] - radial*Math.sin(phi));
    delta[2] += recoil * (d[2] - z);
  }
}
