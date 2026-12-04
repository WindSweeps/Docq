import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {checkCamera, checkNarrowCamera, expectCameraImage} from './mot-camera-checks.mjs';

const base = new URL(process.env.DOCQ_TEST_URL || 'http://127.0.0.1:4173/');
const runtime = fileURLToPath(new URL('../artifacts/mot-beams-browser/', import.meta.url));
await mkdir(runtime, {recursive: true});
for (const key of ['TMPDIR', 'TEMP', 'TMP']) process.env[key] = runtime;
const playwright = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const engine = process.env.DOCQ_TEST_ENGINE || 'chromium';
const browser = await playwright[engine].launch(engine === 'chromium' ? {
  channel: process.env.DOCQ_BROWSER_CHANNEL || 'chrome', chromiumSandbox: true,
} : {});
const browserFailures = [];

async function openPage(url) {
  const page = await browser.newPage({viewport: {width: 1512, height: 950}});
  page.setDefaultTimeout(20000);
  page.on('pageerror', error => browserFailures.push(error.message));
  page.on('response', response => {
    if (response.status() >= 400) browserFailures.push(response.status() + ' ' + response.url());
  });
  if (url.protocol === 'file:') {
    page.on('request', request => {
      if (/^https?:/.test(request.url())) browserFailures.push('离线页面发起网络请求 ' + request.url());
    });
  }
  await page.goto(url.href);
  return page;
}

function panelTab(scope, id) {
  return scope.locator('[role=tab][aria-controls$="-' + id + '"]');
}

async function complete(inner, retained, count, preset) {
  const status = inner.locator('#sim-status:is([data-phase=ready],[data-phase=error])');
  await status.waitFor({state: 'attached', timeout: 90000});
  assert.equal(await status.getAttribute('data-phase'), 'ready', await status.textContent());
  assert.equal(await inner.locator('#beam-config').inputValue(), preset);
  assert.equal(await inner.locator('#beam-list button').count(), count);
  assert.equal(await inner.locator('#retained').textContent(), retained);
  await inner.locator('#camera-status[data-phase=ready]').waitFor({state: 'attached'});
}

async function publishedResult(parent, inner) {
  const snapshot = await inner.locator('body').evaluate(() => window.ybMotSnapshot);
  assert.ok(snapshot.title && snapshot.stats.length && snapshot.rows.length);
  const result = parent.locator('#mot-results');
  await result.locator('h2').filter({hasText: snapshot.title}).waitFor({state: 'attached'});
  await result.evaluate((element, expected) => new Promise((resolve, reject) => {
    function match() {
      const rows = [...element.querySelectorAll('tr')].map(row => [...row.cells].map(cell => cell.textContent));
      const plots = [...element.querySelectorAll('figure img')].map(image => image.getAttribute('src'));
      if (JSON.stringify(rows) !== JSON.stringify(expected.rows) ||
          JSON.stringify(plots) !== JSON.stringify(expected.plots)) return;
      clearTimeout(timer);
      observer.disconnect();
      resolve();
    }
    const observer = new MutationObserver(match);
    const timer = setTimeout(() => {
      observer.disconnect();
      reject(new Error('父面板未显示当前运行的参数和图像'));
    }, 10000);
    observer.observe(element, {childList: true, subtree: true, attributes: true});
    match();
  }), {rows: snapshot.rows, plots: snapshot.plots.map(plot => plot.src)});
  assert.deepEqual(await result.locator('.mot-summary span').allTextContents(), snapshot.stats);
  assert.deepEqual(await result.locator('tr').evaluateAll(rows =>
    rows.map(row => [...row.cells].map(cell => cell.textContent))), snapshot.rows);
  return snapshot;
}

async function testStandalone(url, direct) {
  const page = await openPage(url);
  try {
    const beamsTab = panelTab(page, 'motBeams');
    if (direct) {
      await page.locator('[role=tab][aria-controls$="-motBeams"][aria-selected=true]').waitFor();
    } else {
      assert.equal(await panelTab(page, 'motBlue').getAttribute('aria-selected'), 'true');
      await beamsTab.click();
    }
    const title = await beamsTab.textContent();
    const inner = page.frameLocator('iframe[name="atom-yb-beams"]');
    await complete(inner, '15 / 192', 8, 'angled-slower-green');
    assert.equal(await inner.locator('#condition-engine').inputValue(), 'rate-equations');
    if (direct || url.protocol === 'file:') {
      await checkCamera(page, page, inner, publishedResult);
      await checkNarrowCamera(page, inner);
    } else await expectCameraImage(page, inner, publishedResult);
    await inner.locator('#beam-config').selectOption('blue-mot');
    await complete(inner, '39 / 192', 6, 'blue-mot');
    await inner.locator('#beam-config').selectOption('angled-slower-green');
    await complete(inner, '15 / 192', 8, 'angled-slower-green');

    await inner.locator('#beam-list button').nth(6).click();
    assert.equal(await inner.locator('#wavelength').inputValue(), '399');
    assert.equal(await inner.locator('#center-x').inputValue(), '-18');
    await inner.locator('#center-x').fill('-17.25');
    await inner.locator('#center-x').press('Tab');
    await inner.locator('#sim-status[data-phase=ready]').waitFor({state: 'attached'});
    const saved = await expectCameraImage(page, inner, publishedResult);
    assert.ok(JSON.stringify(saved.rows).includes('-17.25'), '快照缺少修改后的减速光束腰中心');
    if (url.protocol !== 'file:') {
      await page.goto(new URL('index.html', base).href);
      await page.locator('#focus h3').filter({hasText: saved.title}).waitFor();
      assert.deepEqual(await page.locator('#focus .stats span').allTextContents(), saved.stats);
      assert.ok((await page.locator('#focus table').textContent()).includes('-17.25'));
      const image = saved.plots.find(plot => /荧光/.test(plot.name));
      assert.ok((await page.locator('#focus img').evaluateAll(items => items.map(item => item.getAttribute('src')))).includes(image.src));
    }
    return title;
  } finally {
    await page.close();
  }
}

async function testWorkspace(url, title) {
  const page = await openPage(url);
  try {
    await page.locator('#views [data-view="mot"]').click();
    await page.locator('#add-panel').click();
    await page.getByRole('textbox', {name: '搜索面板'}).fill(title);
    await page.locator('.panel-picker').getByRole('button', {name: title, exact: true}).click();
    assert.equal(await panelTab(page, 'motBeams').getAttribute('aria-selected'), 'true');
    const mot = page.frameLocator('iframe[name="atom-workspace-mot"]');
    const inner = mot.frameLocator('iframe[name="atom-yb-beams"]');
    await complete(inner, '15 / 192', 8, 'angled-slower-green');
    await expectCameraImage(mot, inner, publishedResult);
    await inner.locator('#beam-config').selectOption('blue-mot');
    await complete(inner, '39 / 192', 6, 'blue-mot');
  } finally {
    await page.close();
  }
}

try {
  const title = await testStandalone(new URL('mot.html', base), false);
  await testStandalone(new URL('mot.html?mode=beams', base), true);
  await testWorkspace(new URL('workspace.html', base), title);
  await testStandalone(new URL('../Yb-MOT-3D.html', import.meta.url), false);
  await testWorkspace(new URL('../Workspace.html', import.meta.url), title);
  assert.deepEqual(browserFailures, []);
  console.log('在线和离线 Docq 通过荧光相机、八束配置 15/192、蓝 MOT 39/192、快照与联合工作区检查。');
} finally {
  await browser.close();
}
