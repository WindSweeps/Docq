import { clone, validateProject, schedule, conflicts } from './core.js';

export const FRAME_WIDTH=128, FRAME_HEIGHT=96, SHOT_LIMIT=300;
export const DEBUG_DEFAULTS=Object.freeze({period:2.4,exposure:1000,gain:0,noise:8,roi:{x:28,y:16,w:72,h:64}});
export const SIGNALS=Object.freeze({
  sum:{name:'ROI 积分信号',unit:'MDN',digits:3,description:'ROI 内像素灰度求和并扣除背景；MDN = 10⁶ DN，可用于比较每 shot 的相对信号。'},
  mean:{name:'ROI 平均灰度',unit:'DN',digits:1,description:'ROI 内原始像素均值，包含背景，反映选区平均亮度。'},
  peak:{name:'峰值信号',unit:'DN',digits:1,description:'ROI 内最高灰度减去背景；饱和时峰值不再可靠。'},
  sigma:{name:'云团宽度 σx',unit:'px',digits:2,description:'ROI 内以背景扣除后的正信号加权计算 x 方向二阶矩；它是图像宽度，不是温度。'},
  cx:{name:'云团中心 x',unit:'px',digits:2,description:'ROI 内信号加权质心的 x 坐标，可观察云团在画面中的位置漂移。'}
});
const bound=(x,a,b)=>Math.min(b,Math.max(a,x));
export function validateDebugSettings(value) {
  if(!value||typeof value!=='object')throw new Error('调试参数无效');
  const result={};
  for(const [key,min,max] of [['period',.5,30],['exposure',100,10000],['gain',0,18],['noise',0,50]]){
    if(typeof value[key]!=='number'||!Number.isFinite(value[key])||value[key]<min||value[key]>max)throw new Error(`${key} 超出范围 ${min}–${max}`);
    result[key]=value[key];
  }
  const r=value.roi;
  if(!r||![r.x,r.y,r.w,r.h].every(Number.isInteger)||r.x<0||r.y<0||r.w<4||r.h<4||r.x+r.w>FRAME_WIDTH||r.y+r.h>FRAME_HEIGHT)throw new Error('ROI 必须位于 128 × 96 图像内，宽高至少 4 px');
  return {...result,roi:{...r}};
}
export function snapshotKey(project,settings) {
  let h=2166136261;
  // Layout is not an acquisition parameter; omit node positions.
  const sequence={name:project.name,species:project.species,nodes:project.nodes.map(({x,y,...n})=>n),edges:project.edges,mapping:project.mapping};
  for(const ch of JSON.stringify([sequence,settings]))h=Math.imul(h^ch.charCodeAt(0),16777619);
  return (h>>>0).toString(16).padStart(8,'0').slice(0,6).toUpperCase();
}
function randomSource(seed) {let s=seed>>>0;return()=>{s=(Math.imul(1664525,s)+1013904223)>>>0;return(s+.5)/4294967296;};}
export function synthesizeFrame(project,settings,seed,attenuation=1) {
  const rnd=randomSource(seed),normal=()=>Math.sqrt(-2*Math.log(rnd()))*Math.cos(2*Math.PI*rnd());
  const mot=project.nodes.find(n=>n.type==='mot'),pgc=project.nodes.find(n=>n.type==='pgc'),tof=project.nodes.filter(n=>n.type==='tof').reduce((s,n)=>s+n.duration,0);
  // Deliberately illustrative response, not a cold-atom dynamics prediction.
  const loading=mot?1-Math.exp(-mot.duration/800):.7;
  const cooling=pgc?.params?(.45+.55*Math.exp(-(((pgc.params.detuning+45)/30)**2))): .8;
  const sx=bound(9+tof*.24,5,36),sy=sx*.82;
  const centerX=64+normal()*1.1,centerY=48+normal()*.8;
  const amplitude=2100*loading*cooling*(120/(sx*sy))*(.97+.06*rnd())*attenuation*settings.exposure/1000*10**(settings.gain/20);
  const background=80,pixels=new Uint16Array(FRAME_WIDTH*FRAME_HEIGHT);
  for(let y=0;y<FRAME_HEIGHT;y++)for(let x=0;x<FRAME_WIDTH;x++){
    const cloud=amplitude*Math.exp(-.5*(((x-centerX)/sx)**2+((y-centerY)/sy)**2));
    pixels[y*FRAME_WIDTH+x]=Math.round(bound(background+cloud+normal()*settings.noise,0,4095));
  }
  return {pixels,width:FRAME_WIDTH,height:FRAME_HEIGHT};
}
export function analyzeFrame(frame,roi) {
  const {pixels,width,height}=frame;let backgroundSum=0,backgroundCount=0;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)if((x<8||x>=width-8)&&(y<8||y>=height-8)){backgroundSum+=pixels[y*width+x];backgroundCount++;}
  const background=backgroundSum/backgroundCount;let sum=0,peak=0,weight=0,wx=0,wx2=0,saturated=0;
  for(let y=roi.y;y<roi.y+roi.h;y++)for(let x=roi.x;x<roi.x+roi.w;x++){
    const raw=pixels[y*width+x],v=Math.max(0,raw-background);sum+=raw;peak=Math.max(peak,raw);weight+=v;wx+=v*x;wx2+=v*x*x;if(raw>=4095)saturated++;
  }
  const count=roi.w*roi.h,cx=weight?wx/weight:null;
  return {sum:(sum-background*count)/1e6,mean:sum/count,peak:peak-background,cx,sigma:weight?Math.sqrt(Math.max(0,wx2/weight-cx*cx)):null,background,saturated:saturated/count};
}
export function produceShot(snapshot) {
  const sequence=validateProject(snapshot.sequence),settings=validateDebugSettings(snapshot.settings);
  const hasTrigger=sequence.nodes.some(n=>n.params.camera);
  const frame=hasTrigger?synthesizeFrame(sequence,settings,snapshot.seed,snapshot.attenuation??1):null;
  const metrics=frame?analyzeFrame(frame,settings.roi):null;
  return {...clone(snapshot),sequence,settings,revision:snapshotKey(sequence,settings),sequenceMs:schedule(sequence).total,frame,metrics,status:!hasTrigger?'no-trigger':metrics.saturated>0?'saturated':'ok'};
}
export class ShotRunner {
  constructor(project,settings=DEBUG_DEFAULTS,seed=20261118){
    this.setDraft(project,settings);this.seed=seed;this.counter=0;this.completed=0;this.clock=0;this.records=[];this.current=null;this.mode='idle';this.continuous=false;this.stopRequested=false;this.nextAttenuation=1;
  }
  setDraft(project,settings){this.project=validateProject(project);this.settings=validateDebugSettings(settings);}
  begin(continuous=true) {
    if(this.current)return;
    if(!this.project.nodes.length)throw new Error('请先在时序模式添加实验阶段');
    const issues=conflicts(this.project);if(issues.length)throw new Error(issues[0]);
    this.continuous=continuous;this.stopRequested=false;this.mode='running';this._beginShot();
  }
  _beginShot(){
    this.current={id:++this.counter,seed:(this.seed+Math.imul(this.counter,2654435761))>>>0,sequence:clone(this.project),settings:clone(this.settings),startedAt:new Date().toISOString(),relativeStart:this.clock,attenuation:this.nextAttenuation,elapsed:0};
    this.nextAttenuation=1;
  }
  requestStop(){if(this.current){this.stopRequested=true;this.mode='draining';}}
  advance(seconds){
    if(!Number.isFinite(seconds)||seconds<0)throw new Error('模拟步长无效');
    const published=[];
    while(this.current&&seconds>1e-9){
      const left=this.current.settings.period-this.current.elapsed,delta=Math.min(seconds,left);
      this.current.elapsed+=delta;this.clock+=delta;seconds-=delta;
      if(this.current.elapsed+1e-9>=this.current.settings.period){
        const {elapsed,...snapshot}=this.current;
        const record=produceShot({...snapshot,finishedAt:new Date().toISOString(),relativeEnd:this.clock});
        this.completed++;this.records.push(record);if(this.records.length>SHOT_LIMIT)this.records.shift();published.push(record);this.current=null;
        if(this.continuous&&!this.stopRequested){
          const issues=conflicts(this.project);
          if(!this.project.nodes.length||issues.length){this.mode='paused';this.stopRequested=false;break;}
          this._beginShot();
        }else{this.mode=this.stopRequested?'paused':'idle';this.stopRequested=false;}
      }
    }
    return published;
  }
  clear(){if(this.current)throw new Error('请先结束当前 shot');this.records=[];this.clock=0;this.counter=0;this.completed=0;this.mode='idle';this.nextAttenuation=1;}
  serialize(){return {schema:'atom-studio/debug-session-v1',seed:this.seed,counter:this.counter,completed:this.completed,clock:this.clock,records:this.records.map(({frame,metrics,status,revision,sequenceMs,...snapshot})=>snapshot)};}
  restore(data){
    if(data?.schema!=='atom-studio/debug-session-v1'||!Array.isArray(data.records)||data.records.length>SHOT_LIMIT||!Number.isInteger(data.counter)||data.counter<0||!Number.isInteger(data.completed)||data.completed<data.records.length||data.completed>data.counter||!Number.isFinite(data.clock)||data.clock<0||!Number.isInteger(data.seed))throw new Error('调试记录格式无效');
    let previous=0;
    const records=data.records.map(s=>{if(!Number.isInteger(s.id)||s.id<=previous||s.id>data.counter||!Number.isInteger(s.seed)||!Number.isFinite(s.relativeEnd)||s.relativeEnd<0||!Number.isFinite(s.relativeStart)||s.relativeStart<0||s.relativeEnd<s.relativeStart||!Number.isFinite(Date.parse(s.finishedAt))||!Number.isFinite(Date.parse(s.startedAt))||![1,.45].includes(s.attenuation))throw new Error('shot 记录无效');previous=s.id;return produceShot(s);});
    this.seed=data.seed;this.clock=data.clock;this.counter=data.counter;this.completed=data.completed;this.records=records;this.mode=records.length?'paused':'idle';
  }
}
