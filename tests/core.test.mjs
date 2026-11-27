import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoProject, schedule, connect, removeNode, conflicts, validateProject, clone, formatTime } from '../dist/core.js';

test('sequential stages use accumulated duration including submillisecond imaging',()=>{
  const s=schedule(demoProject());
  assert.equal(s.times.get('n3').start,2030);
  assert.equal(s.times.get('n5').start,2050);
  assert.equal(s.total,2050.2);
});
test('a changed duration updates downstream stage starts',()=>{
  const p=demoProject();p.nodes[2].duration=24;
  assert.equal(schedule(p).times.get('n4').start,2054);
  assert.equal(schedule(p).total,2066.2);
});
test('cyclic and self dependencies are rejected without changing the original',()=>{
  const p=demoProject();assert.throws(()=>connect(p,'n5','n1'),/循环/);
  assert.throws(()=>connect(p,'n1','n1'),/自身/);
  assert.equal(p.edges.length,4);
});
test('deleting a middle stage reconnects its predecessor and successor',()=>{
  const p=removeNode(demoProject(),'n3');
  assert.equal(p.nodes.length,4);
  assert.ok(p.edges.some(e=>e.from==='n2'&&e.to==='n4'));
  assert.equal(schedule(p).total,2042.2);
  assert.deepEqual(conflicts(p),[]);
});
test('parallel shared outputs are flagged and join uses latest predecessor',()=>{
  const p=demoProject();p.edges=p.edges.filter(e=>e.from!=='n2');
  assert.ok(conflicts(p).length>0);
  const joined=connect(p,'n2','n5');
  assert.equal(schedule(joined).times.get('n5').start,2030);
});
test('JSON round trip preserves editable data, layout, links, and mapping',()=>{
  const p=demoProject();p.name='镱实验';p.species='¹⁷⁴Yb';p.nodes[0].x=888;p.mapping.camera='CAM TRIGGER';
  assert.deepEqual(validateProject(JSON.parse(JSON.stringify(p))),p);
});
test('import rejects nonfinite, duplicate, malformed, out-of-range, and cyclic data',()=>{
  const bad=[p=>p.nodes[0].duration=NaN,p=>p.nodes[0].duration=0,p=>p.nodes[0].params.power=101,p=>p.nodes[1].id='n1',p=>p.nodes[0].type='__proto__',p=>p.edges.push({from:'missing',to:'n1'}),p=>p.edges.push({from:'n5',to:'n1'}),p=>p.mapping.camera=p.mapping.repump];
  for(const change of bad){const p=clone(demoProject());change(p);assert.throws(()=>validateProject(p));}
});
test('an empty project is valid and has zero duration',()=>{
  const p=demoProject();p.nodes=[];p.edges=[];
  assert.equal(schedule(validateProject(p)).total,0);
  assert.equal(formatTime(.2),'200 μs');
});
