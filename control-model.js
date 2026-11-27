export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
export const stamp = n => Math.round(n * 1000) / 1000;
export const shotLabel = id => '#' + String(id).padStart(4, '0');
export const epochLabel = id => 'ep-' + String(id).padStart(3, '0');

const channelGroups = [
  ['Cooling & Repump', [
    ['blue','Cooling · broad line','DDS','MHz','singlet-blue',-80,20],
    ['green','Cooling · narrow line','DDS','MHz','narrow-green',-8,2],
    ['repump','Repump shutter','TTL','','singlet-blue'],
    ['zeeman','Zeeman slower','DDS','MHz','singlet-blue',-110,10],
    ['cool-power','Cooling power','AO','mW','singlet-blue',0,80],
    ['green-power','Narrow-line power','AO','mW','narrow-green',0,25],
    ['repump-power','Repump power','AO','mW','narrow-green',0,15]
  ]],
  ['Magnetic Coils', [
    ['gradient','MOT gradient','AO','A','mag-teal',0,12],
    ['bias-x','Bias X','AO','A','mag-teal',-2,2],
    ['bias-y','Bias Y','AO','A','mag-teal',-2,2],
    ['bias-z','Bias Z','AO','A','mag-teal',-2,2],
    ['comp-x','Compensation X','AO','A','mag-teal',-2,2],
    ['comp-y','Compensation Y','AO','A','mag-teal',-2,2],
    ['coil-enable','Coil enable','TTL','','mag-teal']
  ]],
  ['ODT Dipole', [
    ['odt','ODT power','AO','W','odt-amber',0,16],
    ['odt-cross','Crossed ODT','AO','W','odt-amber',0,12],
    ['odt-aom','ODT AOM','DDS','MHz','odt-amber',65,105],
    ['odt-shutter','ODT shutter','TTL','','odt-amber'],
    ['lattice','Lattice power','AO','W','odt-amber',0,7],
    ['lattice-aom','Lattice AOM','DDS','MHz','odt-amber',65,105]
  ]],
  ['MW / RF', [
    ['rf','RF evaporative sweep','DDS','MHz','rf-violet',0,40],
    ['mw','Microwave source','DDS','MHz','rf-violet',0,100],
    ['rf-enable','RF enable','TTL','','rf-violet'],
    ['mw-enable','MW enable','TTL','','rf-violet'],
    ['eom','EOM modulation','DDS','MHz','rf-violet',0,120],
    ['lo','Mixer LO','DDS','MHz','rf-violet',0,120]
  ]],
  ['Camera & Shutters', [
    ['release','TOF release','TTL','','probe-pink'],
    ['shutter','Mechanical shutter','TTL','','probe-pink'],
    ['camera','Camera trigger','TTL','','probe-pink'],
    ['probe','Absorption probe','TTL','','probe-pink'],
    ['probe-aom','Probe AOM','DDS','MHz','probe-pink',65,105],
    ['reference','Reference trigger','TTL','','probe-pink']
  ]]
];
const portCounts = {};
export const groups = channelGroups.map(([label, entries]) => ({label, channels: entries.map(
  ([id, name, kind, unit, color, min = 0, max = 1]) => ({
    id, name, kind, unit: unit || 'TTL', color, min, max, tick: kind === 'TTL' ? .004 : 2,
    port: kind + '-' + String(portCounts[kind] = (portCounts[kind] || 0) + 1).padStart(2, '0')
  })
)}));
export const channels = Object.fromEntries(groups.flatMap(group => group.channels.map(channel => [channel.id,channel])));
export const rampLaws = ['STEP','LINEAR','EXPONENTIAL','MIN_JERK'];

export function exampleSequence() {
  let start = 0;
  const stages = [
    ['mot','MOT Load',3000000,1.13],['cmot','cMOT / Molasses',18000,.86],
    ['transfer','ODT Transfer',80000,.85],['evap','Evap Ramp',320000,1.09],
    ['tof','TOF',15000,.63],['imaging','Imaging',40,1.16]
  ].map(([id,label,durationUs,visualWeight]) => {
    const stage = {id,label,tStartUs:start,durationUs,visualWeight,collapsed:false};
    start += durationUs;
    return stage;
  });
  const nodes = {};
  function add(id, channelId, stageId, offsetUs, durationUs, vStart, vEnd = vStart, law = 'STEP', anchor = null) {
    nodes[id] = {id,channelId,stageId,offsetUs,anchor,resolvedStartUs:0,durationUs,law,vStart,vEnd};
    if (law === 'EXPONENTIAL') nodes[id].tauUs = durationUs / 3.2;
    if (channels[channelId].kind !== 'TTL') nodes[id].dacSampleStepUs = 2;
  }
  add('cooling','blue','mot',0,3000000,-28);
  add('narrow','green','cmot',0,18000,-3,-.6,'MIN_JERK');
  add('repump','repump','mot',0,3018000,1);
  add('gradient','gradient','mot',0,3018000,8.4,3,'LINEAR');
  add('odt-load','odt','transfer',4000,76000,0,12,'MIN_JERK');
  add('evaporation','odt','evap',0,320000,12,.7,'EXPONENTIAL');
  add('rf-sweep','rf','evap',40000,260000,28,2.6,'EXPONENTIAL');
  add('release','release','tof',0,200,1);
  add('shutter','shutter','tof',0,2424,1,1,'STEP',{parentNodeId:'probe',referenceEdge:'START',offsetUs:-2400});
  add('probe','probe','imaging',0,20,1,1,'STEP',{parentNodeId:'release',referenceEdge:'START',offsetUs:15008});
  add('camera','camera','imaging',0,4,1,1,'STEP',{parentNodeId:'probe',referenceEdge:'START',offsetUs:-4});
  add('probe-frequency','probe-aom','imaging',0,20,80,80,'STEP',{parentNodeId:'probe',referenceEdge:'START',offsetUs:0});
  return resolveSequence({stages,nodes,species:'Yb-171'});
}

export const sequenceDuration = sequence => sequence.stages.at(-1).tStartUs + sequence.stages.at(-1).durationUs;
export const snapTime = (us,tick) => stamp(Math.round(us / tick) * tick);

/** @param {import('./control-contracts.js').Sequence} sequence */
export function resolveSequence(sequence) {
  const stageById = new Map(sequence.stages.map(stage => [stage.id,stage]));
  const total = sequenceDuration(sequence);
  const resolved = {};
  const visiting = new Set();
  function resolve(id) {
    if (resolved[id]) return resolved[id];
    if (visiting.has(id)) throw new Error('因果连线会形成闭环');
    const node = sequence.nodes[id];
    if (!node) throw new Error('找不到因果锚点 ' + id);
    const channel = channels[node.channelId];
    if (!channel) throw new Error('未知物理通道');
    const stage = stageById.get(node.stageId);
    if (!stage || !Number.isFinite(node.offsetUs) || !Number.isFinite(node.durationUs) ||
        node.durationUs<channel.tick || (node.anchor &&
        (!Number.isFinite(node.anchor.offsetUs) || !['START','END'].includes(node.anchor.referenceEdge)))) {
      throw new Error(id + ' 的时序参数类型或时钟步长无效');
    }
    visiting.add(id);
    let start = stage.tStartUs + node.offsetUs;
    if (node.anchor) {
      const parent = resolve(node.anchor.parentNodeId);
      const edge = parent.resolvedStartUs + (node.anchor.referenceEdge === 'END' ? parent.durationUs : 0);
      start = edge + node.anchor.offsetUs;
    }
    const resolvedStartUs = snapTime(start,channel.tick);
    const durationUs = snapTime(node.durationUs,channel.tick);
    const validValues = [node.vStart,node.vEnd].every(value => Number.isFinite(value) && value >= channel.min && value <= channel.max && (channel.kind !== 'TTL' || Number.isInteger(value)));
    if (!Number.isFinite(resolvedStartUs) || !Number.isFinite(durationUs) || start < 0 || resolvedStartUs < 0 || stamp(resolvedStartUs + durationUs) > total)
      throw new Error(id + ' 的边沿超出序列范围或板卡时钟精度');
    if (!validValues || !rampLaws.includes(node.law) || (channel.kind === 'TTL' && node.law !== 'STEP') ||
      (node.law === 'EXPONENTIAL' && !(node.tauUs > 0 && Number.isFinite(node.tauUs))) ||
      (node.dacSampleStepUs !== undefined && !(Number.isFinite(node.dacSampleStepUs) && node.dacSampleStepUs >= channel.tick)))
      throw new Error(id + ' 的通道参数不合法');
    resolved[id] = {...node,resolvedStartUs,durationUs};
    visiting.delete(id);
    return resolved[id];
  }
  for (const id of Object.keys(sequence.nodes)) resolve(id);
  return {...sequence,nodes:resolved};
}

export function compileSequence(draft) {
  const sequence = resolveSequence(structuredClone(draft));
  const ordered = Object.values(sequence.nodes).sort((a,b) => a.resolvedStartUs-b.resolvedStartUs);
  const endByChannel = {};
  for (const node of ordered) {
    if (node.resolvedStartUs < (endByChannel[node.channelId] ?? 0)) throw new Error(channels[node.channelId].port + ' 上有重叠脉冲');
    endByChannel[node.channelId] = stamp(node.resolvedStartUs + node.durationUs);
  }
  return sequence;
}

export function editNode(sequence,id,fields) {
  return resolveSequence({...sequence,nodes:{...sequence.nodes,[id]:{...sequence.nodes[id],...fields}}});
}

export function createStageLens(stages,viewWidth,zoom) {
  const expanded = stages.filter(stage => !stage.collapsed);
  const fixed = 36 * (stages.length - expanded.length);
  const weight = expanded.reduce((sum,stage) => sum + stage.visualWeight,0);
  const available = Math.max(1,zoom * viewWidth - fixed);
  let x = 0;
  const segments = stages.map(stage => {
    const width = stage.collapsed ? 36 : available * stage.visualWeight / weight;
    const segment = {...stage,x,width,density:width/stage.durationUs};
    x += width;
    return segment;
  });
  function segmentAt(value, edge) {
    let low = 0, high = segments.length-1;
    while (low < high) {
      const mid = Math.floor((low+high)/2);
      if (value < edge(segments[mid])) high = mid;
      else low = mid+1;
    }
    return segments[low];
  }
  const atX = px => segmentAt(px,stage => stage.x+stage.width);
  const toX = time => {
    const stage = segmentAt(time,item => item.tStartUs+item.durationUs);
    return stage.x + stage.width * clamp((time-stage.tStartUs)/stage.durationUs,0,1);
  };
  const toTime = px => {
    const stage = atX(px);
    return stage.tStartUs + stage.durationUs * clamp((px-stage.x)/stage.width,0,1);
  };
  return {segments,width:x,atX,toX,toTime};
}
export function durationLabel(us, precision = 2) {
  const scale = Math.abs(us);
  if (scale >= 1e6) return (us/1e6).toFixed(precision) + ' s';
  if (scale >= 1000) return (us/1000).toFixed(precision) + ' ms';
  if (scale >= 1 || scale === 0) return us.toFixed(precision) + ' μs';
  return (us*1000).toFixed(precision) + ' ns';
}
export function rampValue(node,fraction) {
  const u = clamp(fraction,0,1);
  let f = u;
  if (node.law === 'STEP') f = 0;
  if (node.law === 'MIN_JERK') f = u*u*u*(10+u*(-15+6*u));
  if (node.law === 'EXPONENTIAL') {
    const coefficient = -node.durationUs / node.tauUs;
    f = Math.expm1(coefficient*u) / Math.expm1(coefficient);
  }
  return node.vStart + (node.vEnd-node.vStart)*f;
}
export class InterruptibleHudSpring {
  constructor(initial,omega=16) {
    this.position=initial; this.velocity=0; this.target=initial; this.omega=omega;
  }
  setTarget(target) { this.target=target; }
  step(dtSec) {
    const dt=Math.min(dtSec,.064), x=this.position-this.target, v=this.velocity, w=this.omega;
    const decay=Math.exp(-w*dt), d=v+w*x;
    this.position=this.target+(x+d*dt)*decay;
    this.velocity=(v-w*d*dt)*decay;
    const settled=Math.abs(this.position-this.target)<.08 && Math.abs(this.velocity)<.4;
    if (settled) { this.position=this.target; this.velocity=0; }
    return {value:this.position,stretchRatio:1+Math.min(Math.abs(this.velocity)*.03,.12),settled};
  }
}

/**
 * Browser simulation transport. Commands are issued independently of presentation.
 * @implements {import('./control-contracts.js').SequenceStoreState}
 */
export class VirtualCycle {
  constructor(epoch, nextEpoch = epoch.epochId + 1, counter = 0) {
    this.activeHardwareEpoch = epoch;
    this.draftWorkingCopy = epoch.sequence;
    /** @type {import('./control-contracts.js').StagedNextEpoch | null} */
    this.stagedNextEpoch = null;
    this.current = null;
    this.nextEpoch = nextEpoch;
    this.counter = counter;
    this.mode = 'idle';
    /** @type {Record<'pdh'|'coil', import('./control-contracts.js').InterlockStatus>} */
    this.interlocks = {pdh:'CLOSED_OK',coil:'CLOSED_OK'};
    /** @type {Record<string, import('./control-contracts.js').ChannelOverrideState>} */
    this.overrides = {};
  }
  get isDirty() { return this.draftWorkingCopy !== (this.stagedNextEpoch?.sequence ?? this.activeHardwareEpoch.sequence); }
  queue(now) {
    const sequence = compileSequence(this.draftWorkingCopy);
    this.draftWorkingCopy = sequence;
    this.stagedNextEpoch = {epochId:this.nextEpoch++,compiledAtMs:now,fpgaVerified:true,sequence};
    return this.stagedNextEpoch;
  }
  start(now, continuous) {
    if (this.current || this.interlocks.coil !== 'CLOSED_OK') return;
    this.mode = continuous ? 'continuous' : 'single';
    this.begin(now);
  }
  begin(now) {
    const changed = this.stagedNextEpoch !== null;
    if (changed) {
      this.activeHardwareEpoch=this.stagedNextEpoch;
      this.stagedNextEpoch=null;
    }
    const epoch = this.activeHardwareEpoch;
    const durationMs = sequenceDuration(epoch.sequence)/1000;
    this.current={id:++this.counter,epochId:epoch.epochId,start:now,end:now+durationMs,durationMs,changed};
  }
  stop() { this.mode=this.current ? 'draining' : 'idle'; }
  abort() {
    this.current=null;
    this.mode='aborted';
    this.stagedNextEpoch=null;
    this.overrides={};
  }
  setInterlock(key,open) {
    this.interlocks[key]=open?'UNACK_OPEN_FAULT':'CLOSED_OK';
    if (key==='coil' && open) this.abort();
  }
  acknowledge(key) {
    if (this.interlocks[key]==='UNACK_OPEN_FAULT') this.interlocks[key]='ACK_OPEN_FAULT';
  }
  requestOverride(channelId,mode) {
    if (mode==='HOLD_ON' && this.interlocks.coil!=='CLOSED_OK') throw new Error('联锁断开，已拒绝强制开启');
    const state={requestedMode:mode,hardwareMode:this.overrides[channelId]?.hardwareMode ?? 'FOLLOW_SEQ'};
    this.overrides[channelId]=state;
    // The simulated board acknowledges the submitted command in the next microtask.
    queueMicrotask(() => { if (this.overrides[channelId]===state) state.hardwareMode=mode; });
  }
  advance(now) {
    if (!this.current || now<this.current.end) return null;
    const shot = this.current;
    const sequence = this.activeHardwareEpoch.sequence;
    this.current=null;
    if (this.mode==='continuous') this.begin(now);
    else this.mode='idle';
    return {...shot,sequence};
  }
}
