import {demoProject} from './core.js';
import {sequenceSnapshot} from './sequence-snapshot.js';
import {features,profileKey,hubRead,hubWrite} from './hub-store.js';
import {mountDock} from './dock.js';
const el=id=>document.getElementById(id);
const safe=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let key,order,pins,dragId;
function sequenceView(s){
 const width=500,step=390/Math.max(1,s.stages.length);
 const graph=s.channels.map((c,i)=>{
   const base=34+i*35;
   const coords=s.stages.flatMap((n,j)=>{
     const a=Number(n.params[c.id]),b=c.id==='power'?n.params.endPower:a;
     const y=v=>base-Math.max(-1,Math.min(1,v/c.max))*12;
     return [[98+j*step,y(a)],[98+(j+1)*step,y(b)]].map(p=>p.join(','));
   });
   return '<text x="9" y="'+base+'" fill="'+safe(c.color)+'" font-size="12">'+safe(c.name)+'</text><path d="M98 '+base+'H488" stroke="#2c393c"/><polyline fill="none" stroke="'+safe(c.color)+'" stroke-width="2" points="'+coords.join(' ')+'"/>';
 }).join('');
 return '<h4>通道时序 · 阶段等宽</h4><svg class="wave" viewBox="0 0 '+width+' 194" aria-label="五通道时序图">'+graph+'</svg><table><tr><th>实验阶段</th><th>起点</th><th>持续时间</th></tr>'+s.stages.map(n=>'<tr><td>'+safe(n.name)+'</td><td>'+safe(n.start)+'</td><td>'+safe(n.duration)+'</td></tr>').join('')+'</table>';
}
function card(id,pinned){
 const f=features[id],on=pins.includes(id);
 return '<div class="card" data-id="'+id+'" draggable="'+!pinned+'">'+(pinned?'':'<span class="grip" title="拖动排序">⠿</span>')+'<span class="glyph">'+f.glyph+'</span><a href="'+f.href+'"><strong>'+f.name+'</strong>'+(pinned?'':'<small>'+f.subtitle+'</small>')+'</a><button data-pin="'+id+'" aria-label="'+(on?'取消收藏':'收藏')+f.name+'" aria-pressed="'+on+'">'+(on?'★':'☆')+'</button></div>';
}
function mountHomeDock(){
 const root=document.querySelector('.columns');
 const resetHost=document.createElement('div');
 resetHost.className='hub-layout-controls';
 document.querySelector('.heading').append(resetHost);
 const panels=['focus','catalog','pinned'].map(id=>{
   const element=el(id).closest('section');
   const heading=element.querySelector('h2');
   const title=heading.textContent.trim();
   heading.remove();
   element.setAttribute('aria-label',title);
   return {id,title,element};
 });
 root.className='hub-dock';
 mountDock({root,key:'hub',panels,resetHost,layout:{axis:'row',children:['focus','catalog','pinned'],sizes:[53,26,21]}});
}
function renderHome(){
 key=profileKey(); order=[...new Set([...hubRead(key+'order',[]),...Object.keys(features)])].filter(id=>Object.hasOwn(features,id));pins=hubRead(key+'pins',[]).filter(id=>Object.hasOwn(features,id));
 const active=hubRead('active','本地账号'),profiles=hubRead('profiles',['本地账号']);
 el('profile').innerHTML=profiles.map(p=>'<option>'+safe(p)+'</option>').join('')+'<option value="">＋ 新建账号</option>';el('profile').value=active;
 const id=hubRead(key+'focus','sequence'),f=features[id]||features.sequence;
 const saved=hubRead(key+'snapshot.'+id,null),s=saved||(id==='sequence'?sequenceSnapshot(demoProject()):{title:f.name,stats:[]});
 el('focus').innerHTML='<small>'+safe(f.name)+' / '+(saved?'静态快照':id==='sequence'?'示例时序':'等待首次快照')+'</small><h3>'+safe(s.title)+'</h3><div class="stats">'+s.stats.map(x=>'<span>'+safe(x)+'</span>').join('')+'</div>'+(s.stages?sequenceView(s):'')+(s.plots||[]).filter(p=>p.src?.startsWith('data:image/')).map(p=>'<h4>'+safe(p.name)+'</h4><img alt="'+safe(p.name)+'" src="'+safe(p.src)+'">').join('')+(s.rows?.length?'<table>'+s.rows.map(([a,b])=>'<tr><th>'+safe(a)+'</th><td>'+safe(b)+'</td></tr>').join('')+'</table>':'')+'<footer><time>'+(saved?new Date(s.at).toLocaleString('zh-CN'):id==='sequence'?'完成运行后保存本账号的快照':'在功能中操作后生成')+'</time><a href="'+f.href+'">进入'+f.name+' ↗</a></footer>';
 el('catalog').innerHTML=order.map(id=>card(id,false)).join('');el('pinned').innerHTML=pins.length?pins.map(id=>card(id,true)).join(''):'<div class="empty">点击目录中的 ☆ 收藏功能</div>';
}
document.addEventListener('click',e=>{const id=e.target.closest('[data-pin]')?.dataset.pin;if(!id)return;pins=pins.includes(id)?pins.filter(x=>x!==id):[...pins,id];hubWrite(key+'pins',pins);renderHome();});
el('catalog').ondragstart=e=>{dragId=e.target.closest('.card')?.dataset.id;if(dragId)e.dataTransfer.setData('text/plain',dragId);};
el('catalog').ondragover=e=>{if(dragId)e.preventDefault();};
el('catalog').ondragend=()=>{dragId=null;};
el('catalog').ondrop=e=>{const dest=e.target.closest('.card')?.dataset.id;if(!dest||!order.includes(dragId))return;e.preventDefault();const idx=order.indexOf(dest);order.splice(order.indexOf(dragId),1);order.splice(idx,0,dragId);dragId=null;hubWrite(key+'order',order);renderHome();};
el('profile').onchange=e=>{if(e.target.value){hubWrite('active',e.target.value);renderHome();}else document.querySelector('dialog').showModal();};
document.querySelector('dialog').onclose=e=>{const name=el('new-name').value.trim();if(name&&e.target.returnValue==='save'){hubWrite('profiles',[...new Set([...hubRead('profiles',['本地账号']),name])]);hubWrite('active',name);}el('new-name').value='';renderHome();};
mountHomeDock();
window.addEventListener('pageshow',renderHome);
window.addEventListener('storage',e=>{if(!e.key||e.key.startsWith('atom-hub.'))renderHome();});
renderHome();
