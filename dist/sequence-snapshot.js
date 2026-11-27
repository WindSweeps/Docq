import {CHANNELS,schedule,formatTime} from './core.js';
export function sequenceSnapshot(project) {
  const plan=schedule(project);
  const rows=plan.ordered.filter(n=>n.type==='synthnv').map(n=>{
    const p=n.params;
    const labels={set_frequency:p.rfMHz+' MHz',set_power_level:'功率级别 '+p.rfLevel,
      set_power_range:p.rfHigh?'高功率档':'低功率档',set_output:p.rfEnabled?'RFout 开':'RFout 关',
      read_status:'读取状态',read_input_power:'读取 RFin 功率',list_serial_ports:'列出串口'};
    return [n.name,[labels[p.rfTool],p.rfPort,p.rfSerial].filter(Boolean).join(' · ')];
  });
  return {rows,title:project.name,stats:[project.species,plan.ordered.length+' 个阶段',formatTime(plan.total)],stages:plan.ordered.map(node=>({
    name:node.name,start:formatTime(plan.times.get(node.id).start),duration:formatTime(node.duration),params:{...node.params}
  })),channels:CHANNELS.map(c=>({...c,port:project.mapping[c.id]}))};
}
