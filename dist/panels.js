// The same catalog identifies live DOM panels in the feature pages and in the workspace.
export const studioPanels = [
  {id:'couplingControls', feature:'coupling', title:'训练与应用', selector:'#coupling-controls'},
  {id:'couplingResult', feature:'coupling', title:'光纤耦合结果', selector:'#coupling-result'},
  {id:'flirControls',feature:'flir',title:'FLIR 相机操作',selector:'#flir-controls'},
  {id:'flirOutput',feature:'flir',title:'FLIR 图像与结果',selector:'#flir-output'},
  {id:'focus', feature:'hub', title:'当前专注', selector:'section:has(> #focus)'},
  {id:'catalog', feature:'hub', title:'功能目录', selector:'section:has(> #catalog)'},
  {id:'pinned', feature:'hub', title:'我的收藏', selector:'section:has(> #pinned)'},
  {id:'seqRun', feature:'sequence', title:'时序运行', selector:'.projectbar'},
  {id:'timeline', feature:'sequence', title:'通道时序', selector:'.timeline'},
  {id:'flow', feature:'sequence', title:'流程画布', selector:'.editor'},
  {id:'tools', feature:'sequence', title:'画布工具', selector:'.canvas-toolbar', detachable:true},
  {id:'library', feature:'sequence', title:'实验组件库', selector:'.library'},
  {id:'inspector', feature:'sequence', title:'模块参数', selector:'#inspector'},
  {id:'camera', feature:'sequence', title:'虚拟相机', selector:'.image-monitor'},
  {id:'seqTools', feature:'sequence', title:'时序工具', selector:'.rail'},
  {id:'shotRun', feature:'debug', title:'Shot 运行', selector:'.debug-header'},
  {id:'shotSettings', feature:'debug', title:'调试参数', selector:'.debug-sidebar'},
  {id:'trend', feature:'debug', title:'Shot 趋势', selector:'.observation-panel'},
  {id:'signal', feature:'debug', title:'观测信号', selector:'.observation-heading', detachable:true},
  {id:'image', feature:'debug', title:'Shot 图像', selector:'.image-section'},
  {id:'feed', feature:'debug', title:'Shot 结果流', selector:'.shot-feed'},
  {id:'overview', feature:'debug', title:'调试概况', selector:'.debug-overview'},
  {id:'pdhRun', feature:'pdh', title:'PDH 运行', selector:'.pdh-header'},
  {id:'frequency', feature:'pdh', title:'PDH 鉴频曲线', selector:'article:has(#frequency-plot)'},
  {id:'time', feature:'pdh', title:'锁定时域', selector:'article:has(#time-plot)'},
  {id:'parameters', feature:'pdh', title:'PDH 参数', selector:'#pdh-parameter-panel'},
  {id:'optics', feature:'pdh', title:'光路与反馈链', selector:'#pdh-bench-panel'},
  {id:'readings', feature:'pdh', title:'锁频读数', selector:'.pdh-metrics'},
  {id:'diagnostics', feature:'pdh', title:'锁定诊断', selector:'#diagnostics'},
  {id:'motBlue', feature:'mot', title:'399 nm 蓝 MOT', selector:'#mot-blue'},
  {id:'motSequence', feature:'mot', title:'双色 MOT 实验时序', selector:'#mot-sequence'},
  {id:'motBeams', feature:'mot', title:'逐束光场 · Angled slower + 绿 MOT', selector:'#mot-beams'},
  {id:'motResults', feature:'mot', title:'MOT 运行快照', selector:'#mot-results'}
];

export const studioViews = {
  coupling:{title:'光纤耦合强化学习',layout:{axis:'row',sizes:[34,66],children:['couplingControls','couplingResult']}},
  flir:{title:'FLIR 相机',layout:{axis:'row',sizes:[32,68],children:['flirControls','flirOutput']}},
  mixed: {title:'联合观测', layout:{axis:'row', children:[
    {axis:'column', sizes:[7,3], children:[{tabs:['timeline','flow']},{tabs:['seqRun','inspector']}]},
    {axis:'column', sizes:[7,3], children:[{tabs:['frequency','time']},{tabs:['pdhRun','parameters']}]}
  ]}},
  sequence: {title:'时序编排', layout:{axis:'row', sizes:[19,56,25], children:[
    {tabs:['library','seqTools']},
    {axis:'column', sizes:[56,44], children:['flow','timeline']},
    {axis:'column', sizes:[30,70], children:['seqRun',{tabs:['inspector','camera']}]}
  ]}},
  debug: {title:'连续调试', layout:{axis:'row', sizes:[25,75], children:[
    {tabs:['shotSettings','overview']},
    {axis:'column', sizes:[21,54,25], children:[
      'shotRun',{axis:'row',sizes:[58,42],children:['trend','image']},'feed'
    ]}
  ]}},
  pdh: {title:'PDH 锁频', layout:{axis:'row', sizes:[25,75], children:[
    {tabs:['parameters','diagnostics']},
    {axis:'column',sizes:[22,39,39],children:[
      'pdhRun',{tabs:['optics','readings']},{axis:'row',children:['frequency','time']}
    ]}
  ]}},
  mot: {title:'3D MOT 模拟', layout:{axis:'row',sizes:[78,22],children:[
    {tabs:['motBlue','motSequence','motBeams']},'motResults'
  ]}},
  hub: {title:'实验总览', layout:{axis:'row',sizes:[52,27,21],children:['focus','catalog','pinned']}}
};
