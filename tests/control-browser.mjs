import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import {once} from 'node:events';

const {chromium} = createRequire(import.meta.url)('playwright');
const base = process.env.DOCQ_TEST_URL ?? 'http://127.0.0.1:4178/';
const server = process.env.DOCQ_TEST_URL ? null : spawn(process.execPath,['server.mjs'],{
  env:{...process.env,DOCQ_PORT:new URL(base).port},stdio:['ignore','pipe','inherit']
});
let browser;
const failures=[];
async function check(name,fn) {
  try {await fn();console.log('PASS '+name);}
  catch (error) {failures.push(error);console.error('FAIL '+name+'\n'+error.stack);}
}
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
try {
  if (server) await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw new Error('Preview server exited');})]);
  browser=await chromium.launch(process.env.DOCQ_BROWSER_CHANNEL?{channel:process.env.DOCQ_BROWSER_CHANNEL}:undefined);
  const context=await browser.newContext({viewport:{width:1512,height:950}});
  const page=await context.newPage();
  page.setDefaultTimeout(7000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error));
  await page.goto(base);
  await page.getByRole('link',{name:'打开 Docq 控制台',exact:true}).click();
  await page.locator('#epoch[data-active="1"]').waitFor();
  const rowFor=id=>page.locator('.row[data-channel="'+id+'"]');
  const probe=page.locator('.handle[data-node="probe"][data-edge="start"]');
  const sampleTime=async()=>page.locator('#cursor').textContent();
  const circuit=page.locator('#pdh-circuit');

  await check('窄视口拖动脉冲不改变画布视口或弹出输入框',async()=>{
    await page.setViewportSize({width:930,height:680});
    const timeline=page.locator('#timeline');
    await rowFor('probe').scrollIntoViewIfNeeded();
    await probe.waitFor();
    const geometry=()=>timeline.evaluate(node=>({
      scrollTop:node.scrollTop,scrollLeft:node.scrollLeft,width:node.clientWidth,height:node.clientHeight,
      ruler:node.querySelector('.stage').getBoundingClientRect().left
    }));
    const before=await geometry();
    const box=await probe.boundingBox();
    await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
    await page.mouse.down();
    await page.mouse.move(box.x+box.width/2+5,box.y+box.height/2,{steps:5});
    await page.mouse.up();
    await page.locator('#queue:not([disabled])').waitFor();
    await wait(280);
    assert.deepEqual(await geometry(),before);
    assert.equal(await page.locator('#inspector').isVisible(),false);
  });

  await page.setViewportSize({width:1512,height:950});
  await page.reload();

  await check('数字框拒绝指数、非数字和不对齐的硬件时间',async()=>{
    await rowFor('probe').scrollIntoViewIfNeeded();
    await probe.click();
    const form=page.locator('#inspector'), duration=form.locator('[name="duration"]');
    const submit=form.getByRole('button',{name:'更新草稿'});
    for (const badValue of ['1e1','—','0.003','-2','']) {
      await duration.fill(badValue);
      await submit.click();
      assert.equal(await duration.inputValue(),badValue);
      assert.equal(await duration.getAttribute('aria-invalid'),'true');
      assert.equal(await page.locator('#queue').isDisabled(),true);
    }
    await duration.fill('20.004');
    await submit.click();
    assert.equal(await duration.inputValue(),'20.004');
    assert.equal(await page.locator('#queue').isEnabled(),true);
    await page.locator('.handle[data-node="probe"][data-edge="end"][title$="3433028.004 μs"]').waitFor();
    await duration.fill('1e1');
    await page.keyboard.press('Control+Enter');
    assert.equal(await page.locator('#epoch').getAttribute('data-staged'),'');
    assert.equal(await duration.inputValue(),'1e1');
  });

  await page.reload();

  await check('32 通道抽屉在 90 ms 折返',async()=>{
    const result=await page.evaluate(async()=>{
      const toggle=document.querySelector('#all-details');
      const details=[...document.querySelectorAll('.channel-detail')];
      const last=details.at(-1),inner=last.querySelector('.detail-grid');
      toggle.click();
      await new Promise(resolve=>setTimeout(resolve,90));
      const before=last.getBoundingClientRect().height;
      const delay=Math.max(...[...last.querySelectorAll('span')].map(span=>parseFloat(getComputedStyle(span).transitionDelay)*1000));
      toggle.click();
      const after=last.getBoundingClientRect().height;
      await new Promise(resolve=>setTimeout(resolve,275));
      return {count:details.length,before,after,full:inner.scrollHeight,delay,end:last.getBoundingClientRect().height};
    });
    assert.equal(result.count,32);
    assert.ok(result.before>0 && result.before<result.full,JSON.stringify(result));
    assert.ok(Math.abs(result.before-result.after)<2,JSON.stringify(result));
    assert.ok(result.delay<=54,JSON.stringify(result));
    assert.equal(result.end,0);
    for (const more of await page.locator('.group-more').all()) await more.click();
  });

  await check('3 s 装载与 40 μs 成像同屏，连续 30 次缩放无漂移',async()=>{
    await rowFor('probe').scrollIntoViewIfNeeded();
    await probe.waitFor();
    const box=await probe.boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
    const stageText=await page.locator('.stage').allTextContents();
    assert.ok(stageText.some(text=>text.includes('3.00 s')));
    assert.ok(stageText.some(text=>text.includes('40.00 μs')));
    await page.mouse.move(x,y);
    const initial=await sampleTime();
    assert.match(initial,/^t = 343300[78-9]\.\d{3} μs$/);
    for (let i=0;i<30;i++) {
      await page.mouse.wheel(0,i%2===0?-112:112);
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      assert.equal(await sampleTime(),initial,'Wheel '+(i+1));
    }
  });

  await check('失锁、静音、重锁三态',async()=>{
    await page.locator('.simulation summary').click();
    await page.locator('#simulate-pdh').click();
    assert.equal(await circuit.getAttribute('data-state'),'UNACK_OPEN_FAULT');
    const angle=()=>circuit.locator('.contact').evaluate(node=>{
      const matrix = new DOMMatrix(getComputedStyle(node).transform);
      return Math.round(Math.atan2(matrix.b,matrix.a)*180/Math.PI);
    });
    await wait(260);
    assert.equal(await angle(),-32);
    await circuit.getByRole('button',{name:'确认知悉'}).click();
    assert.equal(await circuit.getAttribute('data-state'),'ACK_OPEN_FAULT');
    assert.equal(await angle(),-32);
    assert.equal(await circuit.evaluate(node=>node.getAnimations().length),0);
    await page.locator('#simulate-pdh').click();
    assert.equal(await circuit.getAttribute('data-state'),'CLOSED_OK');
    await wait(260);
    assert.equal(await angle(),0);
    await page.locator('.simulation summary').click();
  });

  await check('300 ms × 20 帧，权威读数即时到位且只有一层残影',async()=>{
    await page.clock.install();
    await page.locator('#run').click();
    const meter=page.locator('#atom-bar');
    const metrics=page.locator('.metric').first();
    const cdp=await context.newCDPSession(page);
    await cdp.send('HeapProfiler.collectGarbage');
    const startHeap=(await cdp.send('Runtime.getHeapUsage')).usedSize;
    const expected=20;
    for (let i=1;i<=expected;i++) {
      if (i%3===0) await page.locator('#simulate-loss').evaluate(button=>button.click());
      await page.clock.fastForward(3450);
      await page.locator('.shot[data-id="'+i+'"]').waitFor();
      assert.equal(await metrics.getAttribute('data-shot'),String(i));
      const reserve=await meter.evaluate(node=>({
        ghosts:node.previousElementSibling.getAnimations().length,
        value:Number(node.dataset.value),
        transform:getComputedStyle(node).transform
      }));
      assert.ok(reserve.ghosts<=1);
      assert.ok(reserve.value>0 && reserve.value<=1);
      assert.ok(Math.abs(Number(reserve.transform.split('(')[1].split(',')[0])-reserve.value)<.00001);
      assert.match(await metrics.locator('.value').textContent(),/^\d+\.\d{2}$/);
      await wait(300);
    }
    await cdp.send('HeapProfiler.collectGarbage');
    assert.ok((await cdp.send('Runtime.getHeapUsage')).usedSize-startHeap<9_000_000,'Retained objects exceeded the frame budget');
    assert.equal(await page.locator('.shot').count(),expected);
    await page.locator('#run').click();
    await page.clock.fastForward(3450);
    await page.locator('#single:not([disabled])').waitFor();
  });

  await check('减动效时拖边沿、编译、下一发切换、基准归仓、覆写与紧急停机',async()=>{
    await page.emulateMedia({reducedMotion:'reduce'});
    await rowFor('probe').scrollIntoViewIfNeeded();
    await probe.waitFor();
    await page.locator('#run').click();
    const box=await probe.boundingBox();
    await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
    await page.mouse.down();
    await page.mouse.move(box.x+box.width/2+5,box.y+box.height/2,{steps:5});
    await page.mouse.up();
    await page.locator('#queue:not([disabled])').waitFor();
    await page.keyboard.press('Control+Enter');
    const epoch=page.locator('#epoch');
    assert.equal(await epoch.getAttribute('data-staged'),'2');
    assert.equal(await epoch.getAttribute('data-active'),'1');
    await page.clock.fastForward(3450);
    await page.locator('#epoch[data-active="2"]').waitFor();
    await page.clock.fastForward(3450);
    await page.locator('.epoch-marker[data-epoch="2"]').waitFor();
    const latest=page.locator('.shot[data-epoch="2"]').last(), baseline=page.locator('#reference');
    await latest.scrollIntoViewIfNeeded();
    const from=await latest.boundingBox(), to=await baseline.boundingBox();
    await page.mouse.move(from.x+20,from.y+20);
    await page.mouse.down();
    await page.mouse.move(to.x+to.width/2,to.y+to.height/2,{steps:10});
    await page.mouse.up();
    assert.match(await baseline.textContent(),/黄金基准 #\d+/);
    assert.equal(await page.locator('[data-image="residual"]').getAttribute('aria-pressed'),'true');
    assert.equal(await page.locator('.pickup').count(),0);
    const override=rowFor('probe').locator('[data-override="HOLD_OFF"]');
    await override.click();
    assert.equal(await override.getAttribute('aria-pressed'),'true');
    assert.equal(await rowFor('probe').locator('.beam').getAttribute('data-on'),'false');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#cycle-state').textContent(),'已停机');
    await page.locator('.shot[data-epoch="1"]').last().click();
    assert.match(await page.locator('#historical-label').textContent(),/Epoch ep-001/);
    await page.locator('#historical-overlay').click();
    assert.equal(await page.locator('#historical-overlay').getAttribute('aria-pressed'),'true');
  });
  assert.deepEqual(errors,[]);
  const layout=await page.evaluate(()=>{
    const app=document.querySelector('#app'),workspace=document.querySelector('.docq-main-workspace'),left=document.querySelector('.timing'),right=document.querySelector('.diagnostics');
    return {
      scroll:[scrollX,scrollY,app.scrollLeft,app.scrollTop],viewport:innerWidth,width:workspace.clientWidth,
      left:left.getBoundingClientRect().left,right:right.getBoundingClientRect().right,
      leftWidth:left.clientWidth,rightWidth:right.clientWidth
    };
  });
  assert.deepEqual(layout.scroll,[0,0,0,0],JSON.stringify(layout));
  assert.ok(layout.left===0 && layout.right===layout.viewport && layout.leftWidth>=540 && layout.rightWidth>=420,JSON.stringify(layout));
  if (process.env.DOCQ_TEST_SCREENSHOT) await page.screenshot({path:process.env.DOCQ_TEST_SCREENSHOT});
  assert.equal(failures.length,0,'Browser acceptance checks failed');
} finally {
  await browser?.close();
  server?.kill();
}
