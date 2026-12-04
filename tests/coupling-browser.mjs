import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {chromium} from 'playwright';

const base = new URL(process.env.DOCQ_TEST_URL ?? 'http://127.0.0.1:4181/');
const server = process.env.DOCQ_TEST_URL ? null : spawn(process.execPath, ['server.mjs'], {
  env: {...process.env, DOCQ_PORT: base.port},
  stdio: ['ignore', 'pipe', 'inherit']
});
let browser;
try {
  if (server) {
    await Promise.race([once(server.stdout, 'data'), once(server, 'exit').then(() => {
      throw new Error('Docq 预览服务已退出');
    })]);
  }
  const channel = process.env.DOCQ_BROWSER_CHANNEL;
  browser = await chromium.launch(channel ? {channel} : {});
  const page = await browser.newPage({viewport: {width: 1360, height: 920}});
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));

  await page.goto(base.href);
  await page.getByRole('link', {name: '联合工作区', exact: true}).click();
  await page.getByRole('button', {name: '光纤耦合强化学习', exact: true}).click();
  const feature = page.frameLocator('iframe[name="atom-workspace-coupling"]');
  await feature.getByRole('button', {name: '开始训练'}).click();
  await feature.getByText('训练完成，模型已保存', {exact: true}).waitFor();

  // Reload the workspace to apply the stored network from the original, misaligned start.
  await page.reload();
  await feature.getByText('训练完成，模型已保存', {exact: true}).waitFor();
  const model = feature.getByLabel('模型', {exact: true});
  await model.waitFor();
  const modelNames = await model.locator('option').allTextContents();
  assert.match(modelNames[0] ?? '', /^光纤耦合模型 · 双轴光纤耦合仿真/);
  await model.selectOption({index: 0});
  await feature.getByRole('button', {name: '应用模型'}).click();
  await feature.getByText('应用完成', {exact: true}).waitFor();
  const before = Number.parseFloat(await feature.locator('#coupling-before-power').textContent());
  const after = Number.parseFloat(await feature.locator('#coupling-after-power').textContent());
  assert.ok(before < 0.1 && after - before > 0.55, '默认失调起点的传输功率应有明显提升，' + before + ' → ' + after + ' mW');
  assert.ok(Number(await feature.getByLabel('X 起点（步）').inputValue()) > 0);
  assert.ok(Number(await feature.getByLabel('Y 起点（步）').inputValue()) < 0);

  if (server && !process.env.DOCQ_COUPLING_DRIVER) {
    await feature.getByLabel('电机与功率计').selectOption('hardware');
    await feature.getByText('本地服务尚未配置电机和功率计驱动', {exact: true}).waitFor();
    assert.ok(await feature.getByRole('button', {name: '开始训练'}).isDisabled());
    assert.ok(await feature.getByRole('button', {name: '应用模型'}).isDisabled());
  }
  await page.goto(base.href);
  await page.getByRole('heading', {name: '应用模型 · 光纤耦合模型'}).waitFor();
  assert.ok((await page.locator('#focus').textContent()).includes('调参奖励 +'));

  await page.goto(new URL('../Workspace.html?feature=coupling', import.meta.url).href);
  const offlineStart = feature.getByLabel('X 起点（步）');
  await offlineStart.waitFor();
  assert.equal(await offlineStart.inputValue(), '-14');
  assert.deepEqual(errors, []);
  console.log('PASS 工作区训练、重载后应用模型、调参和总览快照，' + before + ' → ' + after + ' mW');
} finally {
  await browser?.close();
  server?.kill();
}
