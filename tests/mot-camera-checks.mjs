import assert from 'node:assert/strict';

function tab(inner, name) {
  return inner.locator('[role=tab][aria-controls="dock-panel-' + name + '"]');
}

async function electrons(inner) {
  await inner.locator('#camera-status[data-phase=ready]').waitFor({state: 'attached'});
  const value = await inner.locator('#camera-signal').getAttribute('data-electrons');
  assert.notEqual(value, null, '相机未给出电子数');
  assert.ok(Number.isFinite(Number(value)) && Number(value) >= 0, '相机读数必须是有限非负数');
  return Number(value);
}

async function changeCamera(inner, act) {
  const body = inner.locator('body');
  const old = await body.evaluateHandle(() => window.ybMotSnapshot);
  try {
    await act();
    await body.evaluate((_, previous) => {
      if (window.ybMotSnapshot !== previous) return;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          window.removeEventListener('yb-mot-result', receive);
          reject(new Error('相机或游标编辑后没有发布新的快照'));
        }, 9000);
        function receive() {
          clearTimeout(timer);
          resolve();
        }
        window.addEventListener('yb-mot-result', receive, {once: true});
      });
    }, old);
    await inner.locator('#camera-status[data-phase=ready]').waitFor({state: 'attached'});
  } finally {
    await old.dispose();
  }
}

async function enter(inner, id, value) {
  const input = inner.locator('#' + id);
  await input.fill(String(value));
  await input.press('Tab');
}

async function setCamera(inner, id, value) {
  await changeCamera(inner, () => enter(inner, id, value));
}

async function setBand(inner, band) {
  await changeCamera(inner, () => inner.locator('#camera-band').selectOption(band));
  return electrons(inner);
}

async function checkPlacement(inner) {
  const axes = ['x', 'y', 'z'];
  const read = mode => Promise.all(axes.map(axis => inner.locator('#camera-' + mode + '-' + axis).inputValue()));
  const reference = {position: await read('position'), target: await read('target')};
  await tab(inner, 'scene').click();
  const timeline = inner.locator('#timeline');
  await changeCamera(inner, () => timeline.press('Home'));
  assert.equal(await inner.locator('#camera-timeline').inputValue(), '0');
  await changeCamera(inner, () => timeline.press('End'));
  const before = await inner.locator('body').evaluateHandle(() => window.ybMotSnapshot);
  try {
    await inner.locator('#play').click();
    await timeline.evaluate(slider => new Promise(resolve => {
      function tick() {
        if (slider.valueAsNumber > 0 && slider.valueAsNumber < Number(slider.max)) resolve();
        else requestAnimationFrame(tick);
      }
      tick();
    }));
    assert.ok(await before.evaluate(saved => window.ybMotSnapshot === saved), '播放途中应保留上次停留时刻的快照');
    await changeCamera(inner, () => inner.locator('#play').click());
    assert.equal(await inner.locator('#camera-timeline').inputValue(), await timeline.inputValue());
  } finally {
    await before.dispose();
  }
  await changeCamera(inner, () => timeline.press('End'));
  const canvas = inner.locator('#beam-viewport canvas');
  for (const [view, normal] of [['xy', 'z'], ['xz', 'y'], ['yz', 'x']]) {
    for (const mode of ['position', 'target']) {
      await inner.locator('[data-view="' + view + '"]').click();
      await inner.locator('#camera-placement').selectOption(mode);
      const old = await read(mode);
      const box = await canvas.boundingBox();
      assert.ok(box && box.width > 0 && box.height > 0);
      const distance = mode === 'position' ? 0.78 : 0.52;
      await changeCamera(inner, () => canvas.click({position: {x: box.width * distance, y: box.height * distance}}));
      const now = await read(mode);
      assert.equal(now[axes.indexOf(normal)], old[axes.indexOf(normal)], view + ' 摆位应保持垂直坐标');
      assert.notDeepEqual(now, old);
    }
  }
  await inner.locator('#camera-placement').selectOption('none');
  await inner.locator('[data-view=iso]').click();
  await tab(inner, 'camera').click();
  for (const mode of ['position', 'target']) {
    const now = await read(mode);
    for (const [i, axis] of axes.entries()) {
      if (now[i] !== reference[mode][i]) await setCamera(inner, 'camera-' + mode + '-' + axis, reference[mode][i]);
    }
  }
}

export async function expectCameraImage(parent, inner, publishedResult) {
  await inner.locator('#camera-status[data-phase=ready]').waitFor({state: 'attached'});
  const snapshot = await publishedResult(parent, inner);
  const photo = snapshot.plots.find(plot => /荧光/.test(plot.name));
  assert.ok(photo?.src.startsWith('data:image/png;base64,'), '快照缺少荧光图像');
  const rows = new Map(snapshot.rows);
  for (const [kind, heading] of [['position', '相机位置'], ['target', '相机瞄准点']]) {
    const xyz = await Promise.all(['x', 'y', 'z'].map(axis => inner.locator('#camera-' + kind + '-' + axis).inputValue()));
    assert.equal(rows.get(heading + ' (X, Y, Z)'), xyz.join(', ') + ' mm');
  }
  const band = await inner.locator('#camera-band option:checked').textContent();
  assert.equal(rows.get('相机波段 / 期望光电子数'), band + ' / ' + await inner.locator('#camera-signal').textContent());
  assert.equal(rows.get('荧光图像白色对应峰值'), await inner.locator('#camera-peak').textContent() + ' e⁻/像素');
  assert.equal(rows.get('曝光设置 / 实际曝光区间'), await inner.locator('#camera-exposure').inputValue() +
    ' ms / ' + await inner.locator('#camera-window').textContent());
  return snapshot;
}

export async function checkCamera(page, parent, inner, publishedResult) {
  await tab(inner, 'camera').click();
  const initial = await expectCameraImage(parent, inner, publishedResult);
  const combined = await electrons(inner);
  assert.ok(combined > 0, '默认双色配置的曝光须收到荧光');
  assert.equal(await inner.locator('#camera-band').inputValue(), 'both');
  assert.ok(await inner.locator('#camera-image').isVisible());

  const stored = await inner.locator('#sim-status').evaluateHandle(status => {
    const changes = [];
    const observer = new MutationObserver(records => changes.push(...records.map(record => record.oldValue)));
    observer.observe(status, {attributes: true, attributeFilter: ['data-phase'], attributeOldValue: true});
    return {changes, observer};
  });
  const workers = [];
  const watchWorker = worker => workers.push(worker.url());
  page.on('worker', watchWorker);
  try {
    const blue = await setBand(inner, '399');
    const green = await setBand(inner, '556');
    assert.ok(Math.abs(blue + green - combined) < 1e-8 * Math.max(1, combined),
      '两种波长单独曝光的期望电子数之和应等于总电子数');
    assert.equal(await setBand(inner, 'both'), combined);
    const efficiency = Number(await inner.locator('#camera-efficiency').inputValue());
    await setCamera(inner, 'camera-efficiency', efficiency / 2);
    assert.ok(Math.abs(await electrons(inner) - combined / 2) < 1e-8 * Math.max(1, combined));
    await setCamera(inner, 'camera-efficiency', efficiency);
    const aperture = Number(await inner.locator('#camera-aperture').inputValue());
    await setCamera(inner, 'camera-aperture', aperture / 2);
    assert.ok(await electrons(inner) < combined);
    await setCamera(inner, 'camera-aperture', aperture);
    const fov = Number(await inner.locator('#camera-fov').inputValue());
    await setCamera(inner, 'camera-fov', fov + 4);
    await setCamera(inner, 'camera-fov', fov);
    const exposure = Number(await inner.locator('#camera-exposure').inputValue());
    const psf = await inner.locator('#camera-psf').inputValue();
    const position = await inner.locator('#camera-position-x').inputValue();
    const finalPosition = String(Number(position) + 1.25);
    await setCamera(inner, 'camera-position-x', finalPosition);
    const single = await expectCameraImage(parent, inner, publishedResult);
    const singleCount = await electrons(inner);
    await setCamera(inner, 'camera-position-x', position);
    await setCamera(inner, 'camera-psf', 20);
    const overlapping = await inner.locator('#camera-settings').evaluateHandle(panel => {
      const fields = [];
      const observe = event => {
        if (document.querySelector('#camera-status').dataset.phase === 'pending') fields.push(event.target.id);
      };
      panel.addEventListener('input', observe, true);
      return {fields, stop: () => panel.removeEventListener('input', observe, true)};
    });
    await inner.locator('#camera-exposure').fill('39');
    for (const [id, value] of [
      ['position-x', -5], ['target-y', 2], ['efficiency', efficiency / 2], ['fov', fov + 5],
      ['position-x', finalPosition], ['target-y', 0], ['efficiency', efficiency], ['fov', fov],
      ['psf', psf], ['exposure', exposure],
    ]) await inner.locator('#camera-' + id).fill(String(value));
    const busyFields = await overlapping.evaluate(({fields, stop}) => { stop(); return fields; });
    await overlapping.dispose();
    assert.ok(busyFields.some(id => /^camera-(position|target|fov|efficiency)/.test(id)),
      '应在前一曝光仍在执行时提交机位、瞄准点、效率或视场的编辑');
    const final = await expectCameraImage(parent, inner, publishedResult);
    assert.deepEqual(final, single, '连续编辑后，最后一组参数应生成与单次编辑相同的荧光图像和快照');
    assert.equal(await electrons(inner), singleCount);
    await setCamera(inner, 'camera-position-x', position);
    await setCamera(inner, 'camera-exposure', exposure * 2);
    assert.ok(await electrons(inner) >= combined, '相同末时刻的较长曝光不应减少电子数');
    await setCamera(inner, 'camera-exposure', exposure);
    for (const [axis, delta] of [['x', 3], ['y', -4], ['z', 5]]) {
      const id = 'camera-position-' + axis;
      await setCamera(inner, id, Number(await inner.locator('#' + id).inputValue()) + delta);
    }
    for (const [axis, offset] of [['x', 2], ['y', 1], ['z', -3]]) {
      await setCamera(inner, 'camera-target-' + axis, offset);
    }
    const changed = await expectCameraImage(parent, inner, publishedResult);
    assert.notEqual(changed.plots.find(plot => /荧光/.test(plot.name)).src,
      initial.plots.find(plot => /荧光/.test(plot.name)).src, '移动相机和瞄准点应改变荧光像');
    assert.notEqual(await electrons(inner), combined);
    await enter(inner, 'camera-exposure', -1);
    await inner.locator('#camera-status[data-phase=invalid]').waitFor({state: 'attached'});
    assert.equal(await inner.locator('#camera-signal').getAttribute('data-electrons'), null);
    assert.deepEqual(await publishedResult(parent, inner), changed);
    await enter(inner, 'camera-exposure', exposure);
    await inner.locator('#camera-status[data-phase=ready]').waitFor({state: 'attached'});
    const slider = inner.locator('#camera-timeline');
    await changeCamera(inner, () => slider.press('Home'));
    assert.equal(await slider.inputValue(), '0');
    assert.equal(await inner.locator('#timeline').inputValue(), '0');
    assert.equal(await electrons(inner), 0, '模拟起点之前没有散射光子');
    await changeCamera(inner, () => slider.press('End'));
    assert.equal(await slider.inputValue(), await slider.getAttribute('max'));
    assert.equal(await inner.locator('#timeline').inputValue(), await slider.inputValue());
    assert.ok(await electrons(inner) > 0);
    await checkPlacement(inner);
    assert.equal(await inner.locator('#retained').textContent(), '15 / 192');
    assert.deepEqual(await stored.evaluate(({changes}) => changes), [], '相机操作重新启动了轨迹计算');
    assert.equal(workers.length, 0, '相机操作新建了计算线程');
  } finally {
    page.off('worker', watchWorker);
    await stored.evaluate(({observer}) => observer.disconnect());
    await stored.dispose();
  }

  await tab(inner, 'editor').click();
  const buttons = inner.locator('#beam-list button');
  await enter(inner, 'power', -1);
  await inner.locator('#sim-status[data-phase=invalid]').waitFor({state: 'attached'});
  await inner.locator('#camera-status[data-phase=empty]').waitFor({state: 'attached'});
  assert.equal(await inner.locator('#camera-signal').getAttribute('data-electrons'), null);
  const count = await buttons.count();
  for (let i = 0; i < count; i++) {
    await buttons.nth(i).click();
    await enter(inner, 'power', 0);
  }
  await inner.locator('#sim-status[data-phase=ready]').waitFor({state: 'attached'});
  assert.equal(await electrons(inner), 0, '全部光束的功率为零时应得到零电子');
  await inner.locator('#reset-beams').click();
  await inner.locator('#sim-status[data-phase=ready]').waitFor({state: 'attached'});
  assert.equal(await inner.locator('#retained').textContent(), '15 / 192');
  assert.ok(await electrons(inner) > 0);
}

export async function checkNarrowCamera(page, inner) {
  const desktop = page.viewportSize();
  await page.setViewportSize({width: 390, height: 844});
  try {
    await tab(inner, 'camera').click();
    const exposure = inner.locator('#camera-exposure');
    await exposure.scrollIntoViewIfNeeded();
    assert.ok(await exposure.isVisible());
    assert.ok(await exposure.evaluate(input => {
      const rect = input.getBoundingClientRect();
      const bounds = document.documentElement;
      return bounds.scrollWidth <= innerWidth + 1 && rect.left >= -1 && rect.right <= innerWidth + 1;
    }), '窄屏相机参数应在屏宽内可操作');
    await setBand(inner, '556');
    await setBand(inner, 'both');
  } finally {
    await page.setViewportSize(desktop);
    await tab(inner, 'editor').click();
  }
}
