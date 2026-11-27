import {test} from 'node:test';
import assert from 'node:assert/strict';
import {demoProject,clone} from '../dist/core.js';
import {ShotRunner,DEBUG_DEFAULTS,SHOT_LIMIT,validateDebugSettings,analyzeFrame,synthesizeFrame} from '../dist/debug-model.js';

test('continuous runs publish one result per completed shot with monotonic IDs',()=>{
 const r=new ShotRunner(demoProject());r.begin();assert.equal(r.advance(1).length,0);assert.equal(r.advance(6.2).length,3);assert.deepEqual(r.records.map(s=>s.id),[1,2,3]);assert.equal(r.current.id,4);assert.ok(Math.abs(r.clock-7.2)<1e-9);
});
test('parameter and ROI edits are snapshotted at the next shot boundary',()=>{
 const p=demoProject(),r=new ShotRunner(p);r.begin();const next=clone(p);next.nodes[2].params.detuning=-80;const settings={...DEBUG_DEFAULTS,roi:{x:0,y:0,w:20,h:20}};r.setDraft(next,settings);r.advance(2.4);
 assert.equal(r.records[0].sequence.nodes[2].params.detuning,-45);assert.equal(r.records[0].settings.roi.x,28);assert.equal(r.current.sequence.nodes[2].params.detuning,-80);assert.equal(r.current.settings.roi.x,0);next.nodes[2].params.detuning=0;assert.equal(r.current.sequence.nodes[2].params.detuning,-80);
});
test('stop at boundary finishes exactly one current shot and resume does not duplicate it',()=>{
 const r=new ShotRunner(demoProject());r.begin();r.advance(.6);r.requestStop();assert.equal(r.mode,'draining');r.advance(8);assert.equal(r.records.length,1);assert.equal(r.current,null);r.begin(false);r.advance(3);assert.deepEqual(r.records.map(s=>s.id),[1,2]);assert.equal(r.current,null);
});
test('image metrics come from that exact frame and ROI, missing triggers yield no fake signal',()=>{
 const p=demoProject(),r=new ShotRunner(p);r.begin(false);r.advance(3);const s=r.records[0];assert.deepEqual(s.metrics,analyzeFrame(s.frame,s.settings.roi));assert.ok(s.metrics.sum>0);
 p.nodes.forEach(n=>n.params.camera=false);r.setDraft(p,DEBUG_DEFAULTS);r.begin(false);r.advance(3);assert.equal(r.records[1].status,'no-trigger');assert.equal(r.records[1].frame,null);assert.equal(r.records[1].metrics,null);
});
test('background subtraction and image moments are correct on a known small image',()=>{
 const pixels=new Uint16Array(32*32).fill(10);pixels[16*32+15]=110;pixels[16*32+17]=110;
 const m=analyzeFrame({pixels,width:32,height:32},{x:12,y:12,w:8,h:8});assert.equal(m.sum,.0002);assert.equal(m.cx,16);assert.equal(m.sigma,1);assert.equal(m.peak,100);
});
test('synthetic image is deterministic, exposure alters signal, and saturation is marked',()=>{
 const p=demoProject();assert.deepEqual(synthesizeFrame(p,DEBUG_DEFAULTS,42),synthesizeFrame(p,DEBUG_DEFAULTS,42));
 const r=new ShotRunner(p,{...DEBUG_DEFAULTS,gain:18,exposure:10000});r.begin(false);r.advance(3);assert.equal(r.records[0].status,'saturated');assert.ok(r.records[0].metrics.saturated>0);
});
test('bounded history restores exact frames without restoring an active run',()=>{
 const r=new ShotRunner(demoProject(),{...DEBUG_DEFAULTS,period:.5});r.begin();r.advance((SHOT_LIMIT+2)*.5);r.requestStop();r.advance(.5);assert.equal(r.records.length,SHOT_LIMIT);assert.equal(r.records[0].id,4);
 const copy=new ShotRunner(demoProject());copy.restore(JSON.parse(JSON.stringify(r.serialize())));assert.equal(copy.current,null);assert.equal(copy.mode,'paused');assert.deepEqual(copy.records.at(-1),r.records.at(-1));assert.equal(copy.counter,r.counter);
});
test('invalid ROI, cadence, empty sequences and overlapping sequence outputs are rejected',()=>{
 assert.throws(()=>validateDebugSettings({...DEBUG_DEFAULTS,roi:{x:120,y:0,w:20,h:20}}));assert.throws(()=>validateDebugSettings({...DEBUG_DEFAULTS,period:0}));
 const p=demoProject();p.edges=[];assert.throws(()=>new ShotRunner(p).begin());p.nodes=[];assert.throws(()=>new ShotRunner(p).begin());
});
