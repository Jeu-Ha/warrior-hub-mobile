// A direct session only sends signalling via OneDrive. An optional, slower
// preview through the user's Notes folder is available without WebRTC.
(() => {
  'use strict';
  const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const LIMIT=16*1024*1024, TTL=120000;
  async function description(peer,kind) {
    await peer.setLocalDescription(await (kind==='offer'?peer.createOffer():peer.createAnswer()));
    // Publish a complete description so no candidate polling runs during writing.
    const deadline=Date.now()+3500;
    while(peer.iceGatheringState!=='complete'&&peer.signalingState!=='closed'&&Date.now()<deadline)await sleep(60);
    return peer.localDescription?.sdp;
  }
  function mount({graph,folder,prepare,bookKey,read,applyEdit,drawStroke,closeMenu,viewerOnly=false}) {
    const $=s=>document.querySelector(s);
    const watch=document.createElement('button'),share=document.createElement('button');
    watch.type=share.type='button';
    watch.id='watchNotesLive';watch.textContent='Watch live';
    share.id='shareNotesLive';share.textContent='Live to PC';
    if(!viewerOnly){
      $('.notebook-library-tabs').prepend(watch);
      $('#noteExtraTools').prepend(share);
    }
    const pane=document.createElement('dialog');
    pane.id='liveNoteViewer';
    pane.innerHTML=`
      <header><div><span class="wn-status" role="status"></span><strong>Live notebook</strong></div>
      <button class="wn-fit" hidden>Fit width</button><button class="wn-close">Close</button></header>
      <section class="wn-wait"><div><span class="wn-signal" aria-hidden="true">✎</span>
      <h2>Write on your tablet</h2><p>Open a note on your tablet. Expand the drawing tools and tap <b>Live to PC</b>.</p>
      <p>Use the same OneDrive account and Wi-Fi. For editing, tap Allow PC editing on the tablet once connected.</p>
      <button class="wn-retry" hidden>Try again</button></div></section>
      <section class="wn-view" hidden><div class="wn-tools" hidden role="group" aria-label="Edit on tablet">
        <button data-action="undo">Undo</button><button data-action="redo">Redo</button>
        <button data-live-tool="pen">Pen</button><button data-live-tool="pencil">Pencil</button>
        <button data-live-tool="highlighter">Marker</button><button data-live-tool="eraser">Eraser</button>
        <input class="wn-color" type="color" value="#11151d" aria-label="Ink color">
        <input type="range" class="wn-width" min="1" max="24" value="5" aria-label="Stroke width">
        <select class="wn-shapes" aria-label="Shape"><option value="" disabled>Shapes</option><option value="line">Line</option><option value="rectangle">Rectangle</option><option value="ellipse">Ellipse</option></select>
        <button data-live-tool="text">Text</button><button data-live-tool="lasso">Lasso</button>
        <button data-action="photo" title="Choose, drop or paste an image">+ Photo</button>
        <input class="wn-photo" type="file" accept="image/jpeg,image/png,image/webp" hidden>
        <span class="wn-selection" hidden><button data-scale="0.8" aria-label="Shrink">−</button>
        <button data-scale="1.25" aria-label="Enlarge">+</button><button data-action="delete">Delete</button></span>
      </div><div class="wn-content"><div class="wn-scroll"><div class="wn-sheet"><canvas></canvas><canvas class="wn-overlay" hidden></canvas></div></div><pre hidden></pre></div></section>`;
    const chip=document.createElement('button');
    chip.type='button';chip.id='liveNoteStop';chip.hidden=true;
    const fallback=document.createElement('button');
    fallback.id='liveNoteFallback';fallback.type='button';fallback.hidden=true;
    fallback.textContent='Share preview via OneDrive';
    document.body.append(pane,chip,fallback);
    const find=s=>pane.querySelector(s),status=find('.wn-status'),title=find('strong'),fit=find('.wn-fit'),
      wait=find('.wn-wait'),retry=find('.wn-retry'),view=find('.wn-view'),scroll=find('.wn-scroll'),
      screen=find('canvas'),typed=find('pre');
    const hint=document.createElement('div');
    hint.className='wn-help';hint.hidden=true;
    wait.firstElementChild.append(hint);
    const viaWindows=!!window.WarriorNotesDesktop;
    hint.textContent=viaWindows
      ?'No reply yet. If OneDrive on Windows is paused, use the web viewer on this PC with the same Microsoft account.'
      :'No reply yet. Check that both devices use the same OneDrive account and tap Live to PC on your tablet.';
    if(viaWindows){
      const link=document.createElement('a');
      link.href='https://jeu-ha.github.io/warrior-hub-mobile/#watch-live';
      link.target='_blank';link.rel='noopener noreferrer';link.textContent='Open web viewer';
      link.onclick=()=>{stop();pane.close()};
      hint.append(link);
    }
    let run=null;
    const tools=find('.wn-tools'),overlay=find('.wn-overlay'),color=find('.wn-color'),width=find('.wn-width'),
      photo=find('.wn-photo'),shapes=find('.wn-shapes'),selection=find('.wn-selection');
    const permit=document.createElement('button');
    permit.id='liveNotePermit';permit.type='button';permit.hidden=true;document.body.append(permit);
    permit.onclick=()=>{
      const s=run;
      if(!s?.sender||!valid(s)||!s.connected||s.cloud)return;
      s.grant=s.grant?null:crypto.randomUUID();
      s.incoming=s.selection=null;
      permit.textContent=s.grant?'Disable PC editing':'Allow PC editing';
      transmit(s,JSON.stringify({type:'permission',grant:s.grant})).catch(()=>recover(s));
    };
    function resetTools(s){
      s.pending=[];s.drag=s.box=null;s.problem=false;
      overlay.getContext('2d').clearRect(0,0,overlay.width,overlay.height);
    }
    function showTools(s){
      if(!valid(s)||!s.page)return;
      tools.hidden=overlay.hidden=!s.grant;
      selection.hidden=!s.box;
      for(const b of tools.querySelectorAll('[data-live-tool]'))b.setAttribute('aria-pressed',String(s.tool===b.dataset.liveTool));
      shapes.value=['line','ellipse','rectangle'].includes(s.tool)?s.tool:'';
      label(s,!s.grant?(s.uncertain?'Check the last change · Allow PC editing again on tablet':s.key?'Live · Tap “Allow PC editing” on tablet to edit':'Live · Update tablet to edit'):
        s.problem?'Change not confirmed · Check the tablet':s.pending.length?'Sending changes…':'Live · Editing on tablet',true);
      paint(s);
    }
    function paint(s){
      const c=overlay.getContext('2d');
      c.clearRect(0,0,overlay.width,overlay.height);
      const d=s.drag;
      for(const edit of [...s.pending,d]){
        if(!edit?.points?.length)continue;
        const {tool,points}=edit,a=points[0],b=points.at(-1);
        if(['pen','pencil','highlighter'].includes(tool)){
          drawStroke(c,{...edit,curve:tool==='highlighter'?undefined:'midpoint'});continue;
        }
        c.save();c.lineWidth=edit.width;c.strokeStyle=edit.color;c.beginPath();
        if(tool==='lasso'||tool==='eraser'){
          c.strokeStyle=tool==='lasso'?'#2563eb':'#9daec688';
          if(tool==='lasso'){c.setLineDash([12,8]);c.lineWidth=4}else{c.lineWidth=44+edit.width*4;c.lineCap='round'}
          c.moveTo(a.x,a.y);for(const p of points)c.lineTo(p.x,p.y);
        }else if(tool==='ellipse')c.ellipse((b.x+a.x)/2,(b.y+a.y)/2,Math.abs(a.x-b.x)/2,Math.abs(a.y-b.y)/2,0,0,Math.PI*2);
        else if(tool==='rectangle')c.rect(a.x,a.y,b.x-a.x,b.y-a.y);
        else if(tool==='line'){c.moveTo(a.x,a.y);c.lineTo(b.x,b.y)}
        c.stroke();c.restore();
      }
      if(s.box){
        const b=s.box,move=d?.tool==='move'?d:null;
        c.save();c.strokeStyle='#2064dc';c.lineWidth=4;c.setLineDash([14,8]);
        c.strokeRect(b.x-8+(move?.dx||0),b.y-8+(move?.dy||0),b.w+16,b.h+16);c.restore();
      }
    }
    function submit(s,edit,file){
      if(!s?.grant||!valid(s)||!s.key)return;
      const key=s.key,grant=s.grant,seq=++s.seq;
      if(file&&(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>LIMIT||!file.size)){
        label(s,'Choose PNG, JPEG or WebP up to 16 MB');return;
      }
      s.problem=false;s.pending.push({...edit,seq,at:Date.now()});
      if(!['move','delete'].includes(edit.tool))s.box=null;
      if(file||edit.tool==='text')s.tool='lasso';
      showTools(s);
      s.out=s.out.then(async()=>{
        const bytes=file?await file.arrayBuffer():new TextEncoder().encode(JSON.stringify(edit)).buffer;
        if(!valid(s)||grant!==s.grant||s.key!==key)return;
        if(bytes.byteLength>LIMIT)throw Error();
        await sendPacket(s,{type:'edit',seq,key,grant,mime:file?.type,name:file?.name},bytes);
      }).catch(()=>recover(s));
    }
    function pick(tool){
      if(!run?.grant||!tool)return;
      run.tool=tool;run.box=null;run.drag=null;
      color.value=tool==='highlighter'?run.marker:run.pen;
      showTools(run);
    }
    color.oninput=()=>{if(run)run[run.tool==='highlighter'?'marker':'pen']=color.value};
    shapes.onchange=()=>pick(shapes.value);
    tools.onclick=e=>{
      const b=e.target.closest('button'),s=run;
      if(!s?.grant||!b)return;
      if(b.dataset.liveTool)return pick(b.dataset.liveTool);
      if(b.dataset.action==='photo')return photo.click();
      if(b.dataset.scale)return submit(s,{tool:'move',scale:Number(b.dataset.scale)});
      if(b.dataset.action)submit(s,{tool:b.dataset.action});
    };
    function addPhoto(file){if(file&&run?.grant)submit(run,{tool:'photo'},file)}
    photo.onchange=()=>{addPhoto(photo.files[0]);photo.value=''};
    window.addEventListener('paste',e=>{
      if(!pane.open||!run?.grant)return;
      const file=[...e.clipboardData.files].find(f=>f.type.startsWith('image/'));
      if(file){e.preventDefault();e.stopImmediatePropagation();addPhoto(file)}
    },true);
    pane.ondragover=e=>e.preventDefault();
    pane.ondrop=e=>{e.preventDefault();e.stopPropagation();addPhoto(e.dataTransfer.files[0])};
    pane.addEventListener('keydown',e=>{
      if(!run?.grant||!(e.ctrlKey||e.metaKey)||!['z','y'].includes(e.key.toLowerCase()))return;
      e.preventDefault();e.stopPropagation();
      submit(run,{tool:e.shiftKey||e.key.toLowerCase()==='y'?'redo':'undo'});
    });
    function position(e,r,outside){
      const w=screen.width,h=screen.height,k=Math.min(r.width/w,r.height/h);
      const x=(e.clientX-r.left-r.width/2)/k+w/2,y=(e.clientY-r.top-r.height/2)/k+h/2;
      if(!outside&&(x<0||x>w||y<0||y>h))return null;
      return {x:Math.min(w,Math.max(0,x)),y:Math.min(h,Math.max(0,y)),p:e.pressure||.5};
    }
    overlay.onpointerdown=e=>{
      const s=run;
      if(!s?.grant||s.drag||e.button!==0)return;
      const p=position(e,overlay.getBoundingClientRect());
      if(!p)return;
      e.preventDefault();
      const b=s.box;
      let tool=s.tool;
      if(b&&p.x>=b.x-14&&p.x<=b.x+b.w+14&&p.y>=b.y-14&&p.y<=b.y+b.h+14)tool='move';
      if(tool==='text'){
        const text=window.prompt('Text to insert');
        if(text)submit(s,{tool,text,color:color.value,points:[p]});
        return;
      }
      overlay.setPointerCapture(e.pointerId);
      s.drag={tool,id:e.pointerId,points:[p],width:Number(width.value),color:color.value};
      paint(s);
    };
    overlay.onpointermove=overlay.onpointerup=e=>{
      const s=run,d=s?.drag;
      if(!d||d.id!==e.pointerId)return;
      const r=overlay.getBoundingClientRect(),events=e.getCoalescedEvents?.(),a=d.points[0];
      for(const sample of events?.length?events:[e]){
        const p=position(sample,r,true),last=d.points.at(-1);
        if(d.tool==='move'){d.dx=p.x-a.x;d.dy=p.y-a.y}
        else if(Math.hypot(p.x-last.x,p.y-last.y)>.35){
          if(d.points.length>=12000)d.points=d.points.filter((_,i)=>i%2===0);
          d.points.push(p);
        }
      }
      if(e.type==='pointerup'){s.drag=null;submit(s,d)}
      else if(!s.paintFrame)s.paintFrame=requestAnimationFrame(()=>{s.paintFrame=0;if(valid(s))paint(s)});
    };
    overlay.onlostpointercapture=overlay.onpointercancel=e=>{
      if(run?.drag?.id===e.pointerId){run.drag=null;paint(run)}
    };

    function valid(s){return run===s&&(!s.sender||bookKey()===s.book)}
    function label(s,text,on=false){
      if(run!==s)return;
      if(s.sender){
        chip.hidden=false;chip.classList.toggle('online',on);
        chip.textContent=text+'  ·  Stop';
      }else{
        status.textContent=text;status.classList.toggle('online',on);
      }
    }
    function stop(reconnecting=false){
      const s=run;run=null;
      if(s){
        permit.hidden=tools.hidden=overlay.hidden=true;resetTools(s);
        clearInterval(s.guard);clearTimeout(s.delay);clearTimeout(s.settle);
        if(s.cloud&&(!s.sender||s.accepted)){
          // Overwrite the transient preview after any in-flight write finishes.
          Promise.resolve(s.writing).catch(()=>{}).then(()=>signal(s.sender?'preview':'ready',
            {id:s.id,time:Date.now(),ended:true})).catch(()=>{});
        }
        // Distinguish a deliberate Stop from an unexpected network loss.
        if(reconnecting!==true&&s.channel?.readyState==='open'){
          try{s.channel.send('bye')}catch{}
          s.channel.close();setTimeout(()=>s.peer?.close(),300);
        }else{s.channel?.close();s.peer?.close()}
        s.frames=[];s.packet=null;
      }
      chip.hidden=true;chip.onclick=stop;fallback.hidden=true;
      share.textContent='Live to PC';
      screen.width=1;screen.height=1;typed.textContent='';typed.hidden=true;
      view.hidden=fit.hidden=retry.hidden=hint.hidden=true;wait.hidden=false;
      title.textContent='Live notebook';status.classList.remove('online');
      scroll.classList.remove('wide');fit.textContent='Fit width';
    }
    function recover(s){
      if(!valid(s)||!s.connected||s.cloud)return;
      // Never replay unacknowledged edits or carry permissions across peers.
      const attempts=Date.now()-s.opened>60000?1:s.attempts+1;
      start(s.sender,{attempts,previous:s.id,uncertain:s.pending.length>0||s.uncertain});
    }
    function fail(s,message){
      if(run!==s)return;
      stop();
      if(s.sender){
        chip.classList.remove('online');chip.hidden=false;chip.textContent=message+'  ×';
        chip.onclick=()=>{chip.hidden=true};
      }else{
        status.textContent=message;
        retry.hidden=hint.hidden=false;
      }
    }
    function follow(y){
      if(!scroll.classList.contains('wide'))return;
      const pos=screen.clientHeight*y/screen.height,h=scroll.clientHeight;
      if(pos<scroll.scrollTop+h*.1||pos>scroll.scrollTop+h*.9)scroll.scrollTop=Math.max(0,pos-h*.4);
    }
    fit.onclick=()=>{
      const wide=scroll.classList.toggle('wide');
      fit.textContent=wide?'Fit page':'Fit width';
      if(wide&&run)follow(run.y||0);
    };
    find('.wn-close').onclick=()=>pane.close();
    pane.onclose=()=>{if(!pane.open)stop()};
    window.addEventListener('pagehide',stop);
    async function signal(kind,payload){
      // Sync may replace a file between opening it and reading its contents.
      for(let attempt=0;;attempt++){
        try{return await exchange(kind,payload)}
        catch(err){
          if(attempt>=2||err.fatal)throw err;
          await sleep(450*(attempt+1));
        }
      }
    }
    async function exchange(kind,payload){
      const path='/me/drive/root:/'+folder()+'/live-v1-'+kind+'.signal:/content';
      const r=await graph(path,payload?{method:'PUT',body:JSON.stringify(payload),
        headers:{'Content-Type':'application/json'}}:{cache:'no-store'});
      if(!payload&&r.status===404)return null;
      if(!r.ok)throw Object.assign(Error('OneDrive '+r.status),{fatal:[400,401,403,429].includes(r.status)});
      if(payload)return;
      const msg=await r.json();
      const handshake=kind==='offer'||kind==='answer';
      return msg&&typeof msg.id==='string'&&(!handshake||typeof msg.sdp==='string'&&msg.sdp.length<65536)&&
        Number.isFinite(msg.time)&&Math.abs(Date.now()-msg.time)<TTL?msg:null;
    }
    // Both clients must opt in. A preview is published only after a matching,
    // fresh viewer heartbeat and an explicit tap on the tablet.
    async function cloudLoop(s){
      const name=s.sender?'preview':'ready';
      const put=payload=>s.writing=signal(name,{...payload,id:s.id,time:Date.now()});
      s.last=Date.now();
      while(valid(s)){
        if(s.sender&&!s.accepted){
          const latest=await signal('offer');
          if(!valid(s))return;
          if(!s.accepted&&latest&&latest.id!==s.id&&latest.time>=s.offerTime){
            fallback.hidden=true;s.cloud=false;
            return pair(s);
          }
        }
        if(!s.sender&&Date.now()-s.beat>15000){
          s.beat=Date.now();await put({});
          if(!valid(s))return;
        }
        const other=await signal(s.sender?'ready':'preview');
        if(!valid(s))return;
        if(other?.id===s.id){
          if(other.ended)return fail(s,'Live session ended');
          s.last=other.time;
          if(s.sender&&s.accepted&&Math.abs(Date.now()-s.last)<45000){
            const state=read(),c=state.canvas;
            if(c&&(c!==s.canvas||s.full||state.text!==s.text)){
              s.full=false;s.canvas=c;s.text=state.text;
              const image=await new Promise((resolve,reject)=>c.toBlob(blob=>{
                if(!blob)return reject(Error());
                const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;
                reader.readAsDataURL(blob);
              },'image/jpeg',.84));
              if(!valid(s))return;
              await put({image,title:state.title,page:state.page,text:state.text});
              s.beat=Date.now();
            }else if(Date.now()-s.beat>20000){await put({});s.beat=Date.now()}
          }else if(!s.sender&&other.image&&other.time!==s.seen){
            if(!other.image.startsWith('data:image/jpeg;base64,'))throw Error();
            const img=new Image();img.src=other.image;await img.decode();
            if(!valid(s))return;
            s.seen=other.time;screen.width=img.width;screen.height=img.height;
            screen.getContext('2d').drawImage(img,0,0);
            if(s.page!==other.page)scroll.scrollTop=0;
            s.page=other.page;
            title.textContent=other.title+' · Page '+other.page;
            typed.textContent=other.text;typed.hidden=!other.text;
            wait.hidden=true;fit.hidden=view.hidden=false;
            label(s,'OneDrive preview · Delayed · Read only');
          }
        }
        if(Date.now()-s.last>(s.sender||s.seen?50000:TTL))return fail(s,'Preview timed out');
        await sleep(s.sender?2800:2100);
      }
    }
    function preview(s){
      if(!valid(s)||s.cloud||s.connected)return;
      s.cloud=true;
      s.channel?.close();s.peer?.close();
      if(s.sender){
        label(s,'Direct link not established');
        fallback.hidden=false;
        fallback.onclick=()=>{
          if(!valid(s))return;
          s.accepted=true;fallback.hidden=true;
          label(s,'OneDrive preview · Delayed');
        };
      }else label(s,'Tap “Share preview via OneDrive” on tablet');
      cloudLoop(s).catch(()=>fail(s,'Check OneDrive and retry'));
    }
    // A Windows synced folder can deliver an older offer first. Keep looking
    // for the current viewer until a channel opens, even AFTER writing an answer.
    function resetPeer(s,assisted){
      const previous=s.peer,old=s.channel;
      s.peer=s.channel=null;
      old?.close();previous?.close();
      try{
        // First try stays on the LAN. STUN on retry discovers a reachable
        // address on networks that do not resolve the tablet's mDNS name.
        const iceServers=assisted?[{urls:'stun:stun.cloudflare.com:3478'}]:[];
        return s.peer=new RTCPeerConnection({iceServers});
      }catch{return null}
    }
    async function makeOffer(s,assisted=false){
      const peer=s.attempts>=2?null:resetPeer(s,assisted);
      s.id=crypto.randomUUID();s.assisted=assisted;s.paired=0;s.reply=null;
      let sdp='';
      if(peer)try{
        attach(s,peer.createDataChannel('warrior-note-v1',{ordered:true}));
        sdp=await description(peer,'offer')||'';
      }catch{}
      if(!valid(s))return;
      await signal('offer',{id:s.id,sdp,time:Date.now(),assisted});
      if(!s.connected)label(s,s.attempts?'Reconnecting to tablet…':assisted?'Retrying direct connection…':'Waiting for tablet');
    }
    async function answer(s,remote){
      const peer=resetPeer(s,remote.assisted===true);
      s.id=remote.id;s.offerTime=remote.time;
      label(s,remote.assisted?'Retrying direct link…':'Connecting to PC…');
      let sdp='';
      if(peer&&remote.sdp)try{
        peer.ondatachannel=e=>{
          if(valid(s)&&s.peer===peer&&!s.cloud&&e.channel.label==='warrior-note-v1'&&!s.channel)attach(s,e.channel);
          else e.channel.close();
        };
        await peer.setRemoteDescription({type:'offer',sdp:remote.sdp});
        sdp=await description(peer,'answer')||'';
      }catch{}
      if(!valid(s))return;
      s.reply={id:s.id,time:Date.now(),sdp};
      await signal('answer',s.reply);
      s.checkReady=Date.now()+(sdp?5000:0);
    }
    async function pair(s){
      await prepare();
      if(!valid(s))return;
      if(!s.sender)await makeOffer(s,s.attempts>0);
      while(valid(s)&&!s.connected&&!s.cloud){
        const remote=await signal(s.sender?'offer':'answer');
        if(!valid(s)||s.connected)return;
        const now=Date.now();
        if(s.sender){
          if(remote&&remote.id!==s.previous&&s.id!==remote.id&&remote.time>=(s.offerTime||0))await answer(s,remote);
          if(!valid(s)||s.connected)return;
          if(s.id&&Date.now()>=s.checkReady){
            // Only the PC knows when the answer actually arrived. A slow
            // OneDrive download must never tear down a viable connection.
            const ready=await signal('ready');
            if(!valid(s)||s.connected)return;
            if(ready?.id===s.id&&!ready.ended)return preview(s);
            s.checkReady=Date.now()+4300;
            if(now-s.reply.time>12000)label(s,'Waiting for PC sync…');
          }
        }else if(remote?.id===s.id){
          if(!s.paired){
            hint.hidden=retry.hidden=true;
            label(s,'Tablet found · Connecting…');
            s.reply=remote;s.paired=now;
            if(!s.peer||!remote.sdp||!s.peer.localDescription)return preview(s);
            try{await s.peer.setRemoteDescription({type:'answer',sdp:remote.sdp})}
            catch{if(!s.assisted)await makeOffer(s,true);else return preview(s)}
          }else if(remote.time>s.reply.time&&remote.sdp!==s.reply.sdp){
            // Tablet restarted with a new peer while this viewer stayed open.
            await makeOffer(s,s.assisted);
          }else if(now-s.paired>(s.assisted?20000:11000)||s.peer.connectionState==='failed'){
            if(s.assisted)return preview(s);
            await makeOffer(s,true);
          }
        }
        await sleep(1300);
      }
    }
    async function bounded(task,ms=9000){
      let timer;
      try{return await Promise.race([task,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Timeout')),ms)})])}
      finally{clearTimeout(timer)}
    }
    async function transmit(s,data){
      const ch=s.channel,until=Date.now()+10000;
      while(valid(s)&&ch.bufferedAmount>65536&&Date.now()<until)await sleep(16);
      if(!valid(s)||ch.readyState!=='open'||ch.bufferedAmount>65536)throw Error();
      ch.send(data);
    }
    async function sendPacket(s,meta,bytes){
      // Some tablet/browser pairs deliver control messages but stall on
      // binary frames. A retry switches both directions to small text chunks.
      const textMode=!!s.textMode;
      await transmit(s,JSON.stringify({...meta,size:bytes.byteLength,textMode}));
      for(let i=0;i<bytes.byteLength;i+=8192){
        const part=bytes.slice(i,i+8192);
        await transmit(s,textMode?'~'+btoa(String.fromCharCode(...new Uint8Array(part))):part);
      }
    }
    function attach(s,channel){
      s.channel=channel;channel.binaryType='arraybuffer';
      channel.onclose=channel.onerror=()=>{if(s.channel===channel)recover(s)};
      channel.onmessage=e=>{
        if(!valid(s)||s.channel!==channel||s.cloud)return;
        s.last=Date.now();
        if(e.data==='ping')return;
        if(e.data==='bye')return fail(s,'Live session ended');
        // Decode in order, including Safari Blob messages and asynchronous edits.
        s.queue=s.queue.then(async()=>{
          if(!valid(s)||s.channel!==channel)return;
          let data=e.data instanceof Blob?await bounded(e.data.arrayBuffer()):e.data;
          if(typeof data==='string'&&data.startsWith('~')&&data.length<=11000){
            data=Uint8Array.from(atob(data.slice(1)),ch=>ch.charCodeAt(0)).buffer;
          }
          if(s.sender)await receiveEdit(s,data);else await receive(s,data);
        }).catch(()=>recover(s));
      };
      const ready=()=>{
        if(!valid(s)||s.channel!==channel||s.connected||s.cloud)return;
        s.connected=true;s.last=s.progress=s.opened=Date.now();
        label(s,s.sender?'Live on PC':'Receiving page…',true);
        if(s.sender){s.full=true;sendNext(s)}
        else transmit(s,'hello').catch(()=>recover(s));
      };
      channel.onopen=ready;
      if(channel.readyState==='open')ready();
    }
    function packet(m){
      if(!Number.isInteger(m.size)||m.size<1||m.size>LIMIT)throw Error();
      return {...m,left:m.size,parts:[]};
    }
    function collect(p,data){
      if(!p||!data.byteLength||(p.left-=data.byteLength)<0)throw Error();
      p.parts.push(data);
      return p.left===0;
    }
    async function receiveEdit(s,data){
      if(data==='hello'){
        if(applyEdit&&!s.grant){permit.hidden=false;permit.textContent='Allow PC editing'}
        return;
      }
      if(data==='need-page'){
        s.full=true;s.compact=true;s.textMode=true;s.text=null;schedule(s,0);return;
      }
      if(!s.grant)return;
      if(typeof data==='string'){
        const m=JSON.parse(data);
        s.incoming=m.type==='edit'&&m.grant===s.grant?packet(m):null;
        return;
      }
      const p=s.incoming;
      if(!p||!collect(p,data))return;
      s.incoming=null;
      const allowed=()=>valid(s)&&s.grant===p.grant&&s.key===p.key;
      let box=null,ok=false;
      try{
        if(!allowed())throw Error();
        const edit=p.mime?{tool:'photo',file:new File(p.parts,String(p.name).slice(0,150),{type:p.mime})}
          :JSON.parse(await new Blob(p.parts).text());
        box=await applyEdit({...edit,key:p.key},s,allowed);
        ok=true;
      }catch{}
      if(!valid(s)||s.grant!==p.grant)return;
      s.applied=p.seq;s.full=true;
      await transmit(s,JSON.stringify({type:'result',seq:p.seq,key:p.key,box,ok,grant:s.grant}));
      schedule(s,20);
    }
    async function receive(s,data){
      if(typeof data!=='string'){
        const p=s.packet;
        if(!p)return; // A previous client may have sent its header before onmessage.
        s.progress=Date.now();
        const complete=collect(p,data);
        if(!s.page)label(s,'Receiving page · '+Math.floor(100*(1-p.left/p.size))+'%',true);
        if(!complete)return;
        s.packet=null;
        const image=new Blob(p.parts,{type:p.mime||'image/png'});
        const url=URL.createObjectURL(image),bmp=new Image();
        try{
          bmp.src=url;await bounded(bmp.decode());
          if(!valid(s))return;
          const width=p.width||bmp.width,height=p.height||bmp.height;
          if(!(width>0&&height>0&&width*height<=32000000))throw Error();
          if(screen.width!==width||screen.height!==height){
            screen.width=overlay.width=width;screen.height=overlay.height=height;
          }
          screen.getContext('2d').drawImage(bmp,0,0,width,height);
        }finally{URL.revokeObjectURL(url)}
        if(s.key!==p.key||s.page!==p.page){scroll.scrollTop=0;s.y=0;resetTools(s)}
        s.page=p.page;s.key=p.key;s.progress=Date.now();
        s.pending=s.pending.filter(edit=>edit.seq>(p.applied||0));
        title.textContent=p.title+' · Page '+p.page;
        wait.hidden=retry.hidden=hint.hidden=true;fit.hidden=view.hidden=false;
        showTools(s);
        return;
      }
      const m=JSON.parse(data);
      if(m.type==='page'){
        s.textMode=!!m.textMode;
        s.progress=Date.now();s.packet=packet(m);
      }else if(m.type==='permission'){
        s.grant=m.grant;s.uncertain=false;resetTools(s);showTools(s);
      }else if(m.type==='result'&&s.grant===m.grant&&s.key===m.key){
        if(m.seq===s.seq){s.box=m.box;s.problem=!m.ok}
        if(!m.ok)s.pending=s.pending.filter(e=>e.seq!==m.seq);
        showTools(s);
      }else if(m.type==='text'){
        if(m.append)typed.append(m.value);else typed.textContent=m.value;typed.hidden=!typed.textContent;typed.scrollTop=typed.scrollHeight;
      }else if(m.type==='ink'&&m.page===s.page){
        const {stroke,from,finish}=m;
        drawStroke(screen.getContext('2d'),stroke,{from,to:stroke.points.length-1,finish});
        s.y=stroke.points.at(-1).y;if(!s.drag)follow(s.y);
      }
    }
    function schedule(s,delay){
      clearTimeout(s.delay);
      s.delay=setTimeout(()=>sendNext(s),delay);
    }
    async function sendNext(s){
      if(!valid(s)||!s.connected||s.sending)return;
      s.sending=true;
      let stage='read';
      try{
        const state=read(s.canvas),canvas=state.canvas;
        if(!canvas){
          s.missing??=Date.now();
          if(Date.now()-s.missing>12000)fail(s,'Open a visible page and retry');
          return;
        }
        s.missing=null;
        if(canvas!==s.canvas||s.full||s.page!==state.page){
          stage='encode';
          const applied=s.applied,compact=s.compact;
          s.key=state.key;s.page=state.page;s.canvas=canvas;s.full=false;s.frames.length=0;
          // A small first pass gets photo / PDF pages on screen quickly. Ink
          // always uses the original logical dimensions, even on the preview.
          const {width,height}=canvas;
          const quick=compact||(!s.sent&&width>1000);
          let source=canvas;
          if(quick){
            const ratio=Math.min(1,900/Math.max(width,height));
            source=document.createElement('canvas');
            source.width=Math.round(width*ratio);source.height=Math.round(height*ratio);
            source.getContext('2d').drawImage(canvas,0,0,source.width,source.height);
          }
          const encode=mime=>bounded(new Promise(resolve=>source.toBlob(resolve,mime,.89)));
          let blob=await encode(quick?'image/jpeg':'image/png');
          if(!valid(s))return;
          if(!blob||blob.size>1800000)blob=await encode('image/jpeg');
          if(!blob||blob.size>LIMIT)return fail(s,'Page too large for Live');
          const bytes=await bounded(blob.arrayBuffer());
          stage='send';
          await sendPacket(s,{type:'page',title:state.title,page:state.page,key:state.key,
            width,height,applied,mime:blob.type},bytes);
          s.sent=true;
          if(quick){s.full=true;s.compact=false}
        }
        stage='send';
        if(s.text!==state.text){
          s.text=state.text;
          for(let start=0;start<s.text.length||start===0;start+=3000){
            await transmit(s,JSON.stringify({type:'text',append:start>0,value:s.text.slice(start,start+3000)}));
          }
        }
        while(s.frames.length&&!s.full)await transmit(s,JSON.stringify(s.frames.shift()));
      }catch{
        if(stage==='send')recover(s);
        else fail(s,stage==='read'?'Cannot read page · Reopen note':'Cannot prepare page · Reopen note');
      }
      finally{
        s.sending=false;
        if(valid(s))schedule(s,s.full?60:180);
      }
    }
    function start(sender,{attempts=0,previous=null,uncertain=false}={}){
      stop(attempts>0);
      const book=sender&&bookKey();
      if(sender&&!book)return;
      color.value='#11151d';
      const s=run={sender,book,frames:[],tool:'pen',pen:color.value,marker:'#ffe45e',seq:0,pending:[],out:Promise.resolve(),queue:Promise.resolve(),start:Date.now(),beat:0};
      Object.assign(s,{attempts,previous,uncertain,textMode:attempts>0});
      if(sender){share.textContent='Stop live';closeMenu()}
      else if(!pane.open)pane.showModal();
      label(s,attempts?'Connection lost · Reconnecting…':sender?'Finding PC…':'Starting…');
      s.guard=setInterval(()=>{
        if(!valid(s)){if(run===s)stop();return}
        if(s.cloud)return;
        const now=Date.now();
        if(s.connected){
          if(!s.sender){
            if(!s.page&&now-s.opened>25000)return recover(s);
            if(s.pending.length&&now-s.pending[0].at>30000)return recover(s);
            if((!s.page||s.packet||s.pending.length)&&now-s.progress>3500&&s.channel.readyState==='open'){
              s.progress=now;transmit(s,'need-page').catch(()=>recover(s));
              if(!s.page){transmit(s,'hello').catch(()=>recover(s));retry.hidden=false;label(s,'Requesting page again…')}
            }
          }
          if(now-s.last>20000)return recover(s);
          if(now-s.beat>3500&&s.channel.readyState==='open'){s.beat=now;transmit(s,'ping').catch(()=>recover(s))}
        }else if(now-s.start>TTL)fail(s,s.sender?'Open Watch live on PC and retry':'No tablet connection · Try again');
        else if(!s.paired&&now-s.start>12000){
          const left=Math.ceil((TTL-now+s.start)/1000)+'s';
          if(!s.sender){
            hint.hidden=retry.hidden=false;
            label(s,'Waiting for tablet · '+left);
          }else if(!s.id)label(s,'No PC request in OneDrive · '+left);
        }
      },1000);
      pair(s).catch(()=>fail(s,'Check OneDrive and retry'));
    }
    watch.onclick=retry.onclick=()=>start(false);
    share.onclick=()=>{if(run)stop();else start(true)};
    return {
      watch:()=>start(false),
      leave(){if(run?.sender||!run)stop();if(pane.open)pane.close()},
      redraw(canvas){
        if(run?.sender&&run.canvas===canvas&&!run.full){
          run.full=true;
          if(run.connected&&!run.sending)schedule(run,80);
        }
      },
      ink(canvas,stroke,from,finish){
        const s=run;
        if(!s?.sender||s.canvas!==canvas)return;
        if(s.cloud){s.full=true;return}
        if(!s.connected)return;
        clearTimeout(s.settle);
        // Reconcile different browser antialiasing after the writer pauses.
        if(finish)s.settle=setTimeout(()=>{if(valid(s))s.full=true},850);
        if(s.full)return;
        if(!s.frames.length&&!s.sending)schedule(s,16);
        if(stroke.curve!=='midpoint'||s.frames.length>120){s.full=true;return}
        const {tool,curve,color,width,penStyle,points}=stroke;
        // Preserve the two neighbours needed by the midpoint curve. Never
        // reserialize a long stroke (or the notebook) on every pointer event.
        for(let i=from;i<points.length;i+=100){
          const begin=Math.max(0,i-2),end=Math.min(i+100,points.length);
          s.frames.push({type:'ink',page:s.page,from:i-begin,finish:finish&&end===points.length,
            stroke:{tool,curve,color,width,penStyle,points:points.slice(begin,end)}});
        }
        if(finish&&from===points.length&&from>1){
          s.frames.push({type:'ink',page:s.page,from:2,finish:true,
            stroke:{tool,curve,color,width,penStyle,points:points.slice(-2)}});
        }
      }
    };
  }
  window.WarriorNotesLive={mount};
})();
