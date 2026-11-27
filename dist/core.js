export const SCHEMA = 'atom-studio/v1';
export const CHANNELS = [
  { id: 'power', name: '冷却光强', unit: '%', max: 100, color: '#88d8b5', port: 'AO 0' },
  { id: 'detuning', name: '激光失谐', unit: 'MHz', max: 100, color: '#84b9f4', port: 'DDS 0' },
  { id: 'repump', name: '再泵浦光', unit: 'TTL', max: 1, color: '#b7a2ec', port: 'TTL 0' },
  { id: 'gradient', name: '磁场梯度', unit: 'G/cm', max: 30, color: '#ddbd7b', port: 'AO 1' },
  { id: 'camera', name: '相机触发', unit: 'TTL', max: 1, color: '#e99a83', port: 'TTL 1' }
];
export const TYPES = {
  mot: { name: 'MOT 装载', en: 'Magneto-optical trap', category: '冷却与俘获', icon: 'atom', color: '#88d8b5', duration: 2000, params: { power: 80, endPower: 80, detuning: -18, gradient: 12, repump: true, camera: false }, description: '装载并俘获原子' },
  cmot: { name: '压缩 MOT', en: 'Compressed MOT', category: '冷却与俘获', icon: 'focus', color: '#84b9f4', duration: 30, params: { power: 50, endPower: 25, detuning: -30, gradient: 20, repump: true, camera: false }, description: '压缩原子云，提高密度' },
  pgc: { name: '偏振梯度冷却', en: 'Polarization gradient cooling', category: '冷却与俘获', icon: 'snow', color: '#b7a2ec', duration: 8, params: { power: 25, endPower: 5, detuning: -45, gradient: 0, repump: true, camera: false }, description: '扫描光强，进一步冷却' },
  tof: { name: '自由飞行', en: 'Time of flight', category: '操控与探测', icon: 'orbit', color: '#ddbd7b', duration: 12, params: { power: 0, endPower: 0, detuning: 0, gradient: 0, repump: false, camera: false }, description: '关闭俘获场，自由膨胀' },
  imaging: { name: '吸收成像', en: 'Absorption imaging', category: '操控与探测', icon: 'camera', color: '#e99a83', duration: 0.2, params: { power: 10, endPower: 10, detuning: 0, gradient: 0, repump: false, camera: true }, description: '成像光脉冲与相机触发' },
  pulse: { name: '激光脉冲', en: 'Laser pulse', category: '基础控制', icon: 'laser', color: '#88d8b5', duration: 1, params: { power: 50, endPower: 50, detuning: -10, gradient: 0, repump: false, camera: false }, description: '自定义激光脉冲' },
  field: { name: '磁场保持', en: 'Magnetic field', category: '基础控制', icon: 'magnet', color: '#ddbd7b', duration: 20, params: { power: 0, endPower: 0, detuning: 0, gradient: 15, repump: false, camera: false }, description: '设置磁场梯度与持续时间' },
  synthnv: { name: 'Windfreak SynthNV', en: 'RF signal generator 射频源', category: '基础控制', icon: 'device', color: '#84b9f4', duration: 10, description: '编排射频源操作，预览或调用 MCP 插件', params: {power:0,endPower:0,detuning:0,gradient:0,repump:false,camera:false,rfTool:'set_frequency',rfMHz:2000,rfLevel:0,rfHigh:false,rfEnabled:false,rfPort:'',rfSerial:''} },
  wait: { name: '等待延时', en: 'Wait', category: '基础控制', icon: 'clock', color: '#a3abb3', duration: 10, params: { power: 0, endPower: 0, detuning: 0, gradient: 0, repump: false, camera: false }, description: '所有通道归零并等待' }
};
export const clone = value => structuredClone(value);
export function makeNode(type, id, x = 40, y = 64) {
  const t = TYPES[type];
  if (!t) throw new Error('未知模块类型');
  return { id, type, name: t.name, x, y, duration: t.duration, params: clone(t.params) };
}
export function demoProject() {
  const nodes = [makeNode('mot','n1',40,70), makeNode('cmot','n2',286,70), makeNode('pgc','n3',532,70), makeNode('tof','n4',286,282), makeNode('imaging','n5',532,282)];
  return { schema: SCHEMA, name: 'MOT 装载与冷却', species: '⁸⁷Rb', nodes, edges: nodes.slice(1).map((n,i)=>({ from:nodes[i].id, to:n.id })), mapping: Object.fromEntries(CHANNELS.map(c=>[c.id,c.port])) };
}
export function schedule(project) {
  const map = new Map(project.nodes.map(n=>[n.id,n]));
  const times = new Map(), visiting = new Set();
  function visit(id) {
    if (times.has(id)) return times.get(id);
    if (visiting.has(id)) throw new Error('连线形成了循环，请先断开循环');
    if (!map.has(id)) throw new Error('连线引用了不存在的模块');
    visiting.add(id);
    const start = Math.max(0,...project.edges.filter(e=>e.to===id).map(e=>visit(e.from).end));
    const result = { start, end: start + map.get(id).duration };
    visiting.delete(id); times.set(id,result); return result;
  }
  project.nodes.forEach(n=>visit(n.id));
  return { times, total: Math.max(0,...[...times.values()].map(t=>t.end)), ordered: [...project.nodes].sort((a,b)=>times.get(a.id).start-times.get(b.id).start) };
}
export function connect(project, from, to) {
  if (from === to) throw new Error('不能连接模块自身');
  const next = clone(project);
  if (next.edges.some(e=>e.from===from && e.to===to)) return next;
  next.edges.push({from,to});
  schedule(next);
  return next;
}
export function removeNode(project, id) {
  const next = clone(project);
  const incoming = next.edges.filter(e=>e.to===id).map(e=>e.from);
  const outgoing = next.edges.filter(e=>e.from===id).map(e=>e.to);
  next.nodes = next.nodes.filter(n=>n.id!==id);
  next.edges = next.edges.filter(e=>e.from!==id && e.to!==id);
  for (const from of incoming) for (const to of outgoing) if(!next.edges.some(e=>e.from===from&&e.to===to)) next.edges.push({from,to});
  return next;
}
export function conflicts(project) {
  const s = schedule(project), issues = [];
  for(let i=0;i<project.nodes.length;i++) for(let j=i+1;j<project.nodes.length;j++) {
    const a=project.nodes[i], b=project.nodes[j], x=s.times.get(a.id), y=s.times.get(b.id);
    if(Math.min(x.end,y.end)-Math.max(x.start,y.start)>1e-8) issues.push(`${a.name} 与 ${b.name} 时间重叠；当前阶段共享输出通道`);
  }
  return issues;
}
export function validateProject(value) {
  if (!value || value.schema !== SCHEMA || !Array.isArray(value.nodes) || !Array.isArray(value.edges)) throw new Error('文件格式不正确，请选择 Atom Studio 导出的 JSON 文件');
  if(value.nodes.length > 100 || value.edges.length > 300) throw new Error('最多支持 100 个模块、300 条连线');
  const finite = (n,min,max) => typeof n==='number' && Number.isFinite(n) && n>=min && n<=max;
  const string = (v,max) => typeof v==='string' && v.trim().length>0 && v.length<=max;
  if(!string(value.name,80) || !string(value.species,24)) throw new Error('实验名称或原子种类无效');
  const ids = new Set();
  const nodes = value.nodes.map(n=>{
    if(!n || !Object.hasOwn(TYPES,n.type) || !string(n.id,80) || !/^[a-zA-Z0-9_-]+$/.test(n.id) || ids.has(n.id) || !string(n.name,60)) throw new Error('模块名称、类型或 ID 无效');
    ids.add(n.id);
    if(!finite(n.duration,0.001,1000000) || !finite(n.x,-10000,10000) || !finite(n.y,-10000,10000)) throw new Error('模块时间或位置超出范围');
    const p = n.params;
    if(!p || !finite(p.power,0,100) || !finite(p.endPower,0,100) || !finite(p.detuning,-200,200) || !finite(p.gradient,0,100) || typeof p.repump!=='boolean' || typeof p.camera!=='boolean') throw new Error('模块参数超出允许范围');
    let rf = {};
    if(n.type==='synthnv') {
      if(!['set_frequency','set_power_level','set_power_range','set_output','list_serial_ports','read_status','read_input_power'].includes(p.rfTool)
         || !finite(p.rfMHz,34.4,4400) || !Number.isInteger(p.rfLevel) || !finite(p.rfLevel,0,63)
         || typeof p.rfHigh!=='boolean' || typeof p.rfEnabled!=='boolean'
         || typeof p.rfPort!=='string' || p.rfPort.length>128 || typeof p.rfSerial!=='string' || p.rfSerial.length>80) throw new Error('SynthNV 参数无效');
      const {rfTool,rfMHz,rfLevel,rfHigh,rfEnabled,rfPort,rfSerial}=p;
      rf={rfTool,rfMHz,rfLevel,rfHigh,rfEnabled,rfPort,rfSerial};
    }
    return {id:n.id,type:n.type,name:n.name,x:n.x,y:n.y,duration:n.duration,params:{...rf,power:p.power,endPower:p.endPower,detuning:p.detuning,gradient:p.gradient,repump:p.repump,camera:p.camera}};
  });
  const edges = value.edges.map(e=>{
    if(!e || !ids.has(e.from) || !ids.has(e.to) || e.from===e.to) throw new Error('模块连线无效');
    return {from:e.from,to:e.to};
  });
  if(new Set(edges.map(e=>e.from+'>'+e.to)).size!==edges.length) throw new Error('文件含重复连线');
  const mapping = Object.fromEntries(CHANNELS.map(c=>[c.id,string(value.mapping?.[c.id],32)?value.mapping[c.id]:c.port]));
  if(new Set(Object.values(mapping).map(p=>p.trim().toUpperCase())).size!==CHANNELS.length) throw new Error('通道映射不能重复');
  const result = {schema:SCHEMA,name:value.name,species:value.species,nodes,edges,mapping};
  schedule(result); return result;
}
export function formatTime(ms) {
  if(ms>=1000) return `${Number((ms/1000).toFixed(4))} s`;
  if(ms<1) return `${Number((ms*1000).toFixed(3))} μs`;
  return `${Number(ms.toFixed(3))} ms`;
}
