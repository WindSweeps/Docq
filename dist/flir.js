import {mountDock} from './dock.js';
import {studioPanels,studioViews} from './panels.js';
import {featurePublisher} from './hub-store.js';

{
  const get = id => document.getElementById(id);
  const status = get('flir-status'), form = get('flir-command'), select = get('flir-tool');
  mountDock({root:get('flir-dock'),key:'flir',resetHost:get('flir-layout'),layout:studioViews.flir.layout,
    panels:studioPanels.filter(panel=>panel.feature==='flir').map(panel=>({...panel,element:document.querySelector(panel.selector)}))});
  const base = new URL(document.baseURI);
  const local = base.protocol === 'http:' && ['127.0.0.1','localhost'].includes(base.hostname);
  let tools = [];
  let viewId, recordId, timer;
  const imageCamera = new WeakMap();
  const publishExport=featurePublisher('flir');
  async function request(name,args) {
    const response = await fetch(new URL('/api/flir',base),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,arguments:args})});
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || '相机调用失败');
    return data;
  }
  const call = async (name,args) => {
    const reply = await request('flir_'+name,args);
    const value = reply.structuredContent ?? JSON.parse(reply.content.find(item=>item.type==='text').text);
    if (value.ok === false || reply.isError) throw Object.assign(new Error(value.message || '相机调用失败'),{code:value.code});
    return {value,images:reply.content.flatMap((item,index)=>item.type==='image'?
      [{...item,cameraId:reply.content[index-1]?.text?.replace(/^Camera /,'')}]:[])};
  };
  const show = value => {get('flir-data').textContent=JSON.stringify(value,null,2);};
  async function closeView() {
    clearTimeout(timer);
    const id=viewId;
    viewId=undefined;
    if (id) await call('view_close',{view_id:id});
    get('flir-images').replaceChildren();
  }
  async function poll(id) {
    if (viewId!==id) return;
    if (document.hidden || !get('flir-output').getClientRects().length) {
      timer=setTimeout(()=>poll(id),1000);return;
    }
    try {
      const {images,value}=await call('view_snapshot',{view_id:id,include_images:true});
      if (viewId!==id) return;
      const target=get('flir-images');
      images.forEach((item,index)=>{
        if (!/^image\/(jpeg|png|webp)$/.test(item.mimeType)) return;
        let image=target.children[index];
        if (!image) {
          image=document.createElement('img');
          image.alt='完整相机预览 '+(index+1);
          Object.assign(image.style,{width:'min(48%, 700px)',touchAction:'none'});
          image.draggable=false;
          target.append(image);
        }
        image.src='data:'+item.mimeType+';base64,'+item.data;
        imageCamera.set(image,item.cameraId);
      });
      if (!images.length) show(value);
      timer=setTimeout(()=>poll(id),1000);
    } catch(error) {status.textContent=error.message;}
  }
  const actions = {
    async open() {
      const selected=get('flir-cameras').querySelectorAll('input:checked');
      if(selected.length!==1) throw new Error('请选择一台采集相机');
      show((await call('open_camera',{camera_id:selected[0].value})).value);
    },
    async capture() {show((await call('start_capture')).value);},
    async view() {
      const camera_ids=Array.from(get('flir-cameras').querySelectorAll('input:checked'),input=>input.value);
      if (!camera_ids.length || camera_ids.length>4) throw new Error('请选择 1 至 4 台相机');
      await closeView();
      const {value}=await call('view_cameras',{camera_ids});
      viewId=value.view_id;
      await poll(viewId);
    },
    closeView,
    async curve() {
      const [{value},{value:state}]=await Promise.all([call('get_curve',{max_points:300}),call('status')]);
      const points=value.points.filter(p=>Number.isFinite(p[0]) && Number.isFinite(p[1]));
      const canvas=get('flir-curve'),ctx=canvas.getContext('2d');
      ctx.clearRect(0,0,640,170);ctx.fillStyle='#c2d8cf';ctx.font='13px system-ui';
      if (!points.length) {ctx.fillText('没有 ROI 样本',20,28);return;}
      const end=points.at(-1)[0],peak=Math.max(1,...points.map(p=>p[1]));
      ctx.fillText('峰值 '+Math.round(peak).toLocaleString()+' DN · '+value.available_points+' 点',20,22);
      if(state.saturation_history?.detected) {ctx.fillStyle='#ffc076';ctx.fillText('检测到过曝',475,22);}
      ctx.fillText('−60 s',20,161);ctx.fillText('最新',592,161);
      ctx.strokeStyle='#91e1be';ctx.lineWidth=2;ctx.beginPath();
      points.forEach(([t,dn],i)=>ctx[i?'lineTo':'moveTo'](20+600*Math.max(0,1+(t-end)/60),143-105*dn/peak));
      ctx.stroke();
      show({returned_points:value.returned_points,roi_bounds_xyxy:value.roi_bounds_xyxy,calibration_status:value.calibration_status});
    },
    async start() {const {value}=await call('record_start');recordId=value.record_id;show(value);},
    async stop() {
      if (!recordId) throw new Error('没有由此面板发起的记录');
      await call('record_stop',{record_id:recordId});
      show((await call('record_status',{record_id:recordId})).value);
    },
    saveRecord:()=>save('record_export',{record_id:recordId}),
    saveCurve:()=>save('export_curve',{})
  };
  get('flir-images').onpointerdown=event=>{
    const image=event.target;
    if (!(image instanceof HTMLImageElement) || !imageCamera.get(image) || event.button!==0) return;
    const id=imageCamera.get(image), box=image.getBoundingClientRect();
    const point=e=>[Math.min(1,Math.max(0,(e.clientX-box.left)/box.width)),Math.min(1,Math.max(0,(e.clientY-box.top)/box.height))];
    const from=point(event);
    image.setPointerCapture(event.pointerId);
    image.addEventListener('pointerup',async end=>{
      const to=point(end);
      if (Math.abs(to[0]-from[0])*box.width<3 || Math.abs(to[1]-from[1])*box.height<3) return;
      try {
        const {value:state}=await call('status');
        if (!state.streaming || state.camera_id!==id || imageCamera.get(image)!==id || !state.frame_shape) {
          throw new Error('只有当前正在采集的相机可以框选 ROI');
        }
        const [h,w]=state.frame_shape;
        const x=Math.floor(Math.min(from[0],to[0])*w),y=Math.floor(Math.min(from[1],to[1])*h);
        const width=Math.ceil(Math.max(from[0],to[0])*w)-x,height=Math.ceil(Math.max(from[1],to[1])*h)-y;
        show((await call('set_roi',{x,y,width,height})).value);
        status.textContent='ROI 已设置';
      } catch(error) {status.textContent=error.message;}
    },{once:true});
  };
  async function save(name,args) {
    const path=get('flir-export-path').value.trim();
    if (!path) throw new Error('请输入 CSV 的完整保存路径');
    let value;
    let acceptedSaturation=false;
    const parameters={...args,path,allow_saturated:false};
    try {({value}=await call(name,parameters));}
    catch(error) {
      if(error.code!=='SATURATION_WARNING') throw error;
      const dialog=get('flir-warning');
      dialog.returnValue='cancel';
      const choice=new Promise(resolve=>dialog.addEventListener('close',()=>resolve(dialog.returnValue),{once:true}));
      dialog.showModal();
      if(await choice!=='save') throw new Error('已返回，未保存过曝记录');
      ({value}=await call(name,{...parameters,allow_saturated:true}));
      acceptedSaturation=true;
    }
    show(value);
    if (!value.job_id) return;
    for (let count=0;count<60;count++) {
      const {value:job}=await call('job_status',{job_id:value.job_id});
      if (job.done) {
        show(job);
        if(job.status!=='succeeded') throw new Error('保存任务失败，详情见结果');
        const result=job.result || {};
        const [state,settings]=await Promise.allSettled([call('status'),call('parameters')]);
        const camera=state.value?.value || {};
        const nodes=settings.value?.value?.snapshot || {};
        const label=Array.from(get('flir-cameras').querySelectorAll('label')).find(item=>item.firstChild.value===camera.camera_id);
        const rows=[['相机',label?.textContent.trim().split(/[\\/]/).at(-1) || '未报告'],
           ['ROI',camera.roi_bounds_xyxy?.join(', ') || '未报告'],
           ['标定',(result.calibration?.status ?? result.calibration_status)==='uncalibrated'?'未标定（DN）':'未报告']];
        for(const [label,reading] of [['曝光 / µs',nodes.ExposureTime_us ?? nodes.nodes?.ExposureTime?.value],
          ['增益 / dB',nodes.Gain_db ?? nodes.nodes?.Gain?.value],['触发延迟 / µs',camera.trigger?.delay_us]]) {
          if(Number.isFinite(reading)) rows.push([label,String(reading)]);
        }
        publishExport({title:'FLIR 相机导出',stats:[name==='record_export'?'连续记录':'短曲线',
          Number.isFinite(result.sample_count)?result.sample_count+' 条样本':'导出完成',
          acceptedSaturation || result.saturation_history?.detected?'检测到过曝':'未报告过曝'],rows});
        return;
      }
      await new Promise(resolve=>setTimeout(resolve,1000));
    }
    throw new Error('保存仍在后台进行，请用任务状态查询');
  }
  get('flir-live').onclick=async event=>{
    const button=event.target.closest('[data-camera]');
    if (!button) return;
    button.disabled=true;
    try {await actions[button.dataset.camera]();status.textContent='操作完成';}
    catch(error) {status.textContent=error.message;}
    finally {button.disabled=false;}
  };
  window.addEventListener('pagehide',()=>{
    clearTimeout(timer);
    if (viewId) fetch(new URL('/api/flir',base),{method:'POST',keepalive:true,
      headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'flir_view_close',arguments:{view_id:viewId}})}).catch(()=>{});
  });
  function fields() {
    const schema=tools.find(tool=>tool.name===select.value)?.inputSchema;
    const target=get('flir-arguments');
    target.replaceChildren();
    for (const [name,rule] of Object.entries(schema?.properties || {})) {
      const label=document.createElement('label');
      label.style.display='block'; label.style.margin='8px 0';
      label.textContent=name+' ';
      const input=document.createElement(rule.enum || rule.type==='boolean'?'select':'input');
      input.name=name;
      input.dataset.type=rule.type || 'string';
      input.required=schema.required?.includes(name) || false;
      if (rule.enum) {
        input.append(new Option('请选择',''));
        for (const value of rule.enum) input.append(new Option(String(value),String(value)));
      } else if (rule.type==='boolean') {
        input.append(new Option('使用运行时默认值',''),new Option('是','true'),new Option('否','false'));
      } else if (['number','integer'].includes(rule.type)) {
        input.type='number'; input.step=rule.type==='integer'?'1':'any';
      }
      if (rule.description) input.title=rule.description;
      label.append(input); target.append(label);
    }
  }
  get('flir-connect').disabled=!local;
  status.textContent=local?'等待连接':'请通过本地服务打开工作区连接相机';
  get('flir-connect').onclick=async () => {
    try {
      const data=await request('tools/list');
      tools=data.tools;
      const {value}=await call('list_cameras');
      get('flir-cameras').replaceChildren(...value.cameras.map(camera=>{
        const label=document.createElement('label'),input=document.createElement('input');
        input.type='checkbox';input.value=camera.camera_id;
        label.style.display='block';label.append(input,camera.label || camera.camera_id);return label;
      }));
      get('flir-live').hidden=false;
      get('flir-advanced').hidden=false;
      select.replaceChildren(...tools.map(tool=>new Option(tool.title || tool.name,tool.name)));
      form.hidden=false; fields();
      status.textContent=data.replay?'已连接回放运行时':'已连接本地运行时';
    } catch(error) {status.textContent=error.message;}
  };
  select.onchange=fields;
  form.onsubmit=async event=>{
    event.preventDefault();
    const submit=form.querySelector('button');
    submit.disabled=true;
    try {
      const args={};
      for (const field of get('flir-arguments').querySelectorAll('[name]')) {
        if (!field.value) continue;
        args[field.name]=field.dataset.type==='string'?field.value:JSON.parse(field.value);
      }
      const data=await request(select.value,args);
      const content=data.content || [];
      const images=content.filter(item=>item.type==='image' && /^image\/(png|jpeg|webp)$/.test(item.mimeType));
      if (images.length) get('flir-images').replaceChildren(...images.map(item=>{
        const img=document.createElement('img');img.alt='FLIR 相机图像';img.style.maxWidth='100%';
        img.src='data:'+item.mimeType+';base64,'+item.data;return img;
      }));
      get('flir-data').textContent=data.structuredContent?JSON.stringify(data.structuredContent,null,2):content.filter(item=>item.type==='text').map(item=>item.text).join('\n');
      status.textContent='操作完成';
    } catch(error) {status.textContent=error.message;}
    finally {submit.disabled=false;}
  };
}
