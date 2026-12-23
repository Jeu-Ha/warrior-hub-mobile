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
  function mount({graph,folder,prepare,bookKey,read,drawStroke,closeMenu,viewerOnly=false}) {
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
      <p>Use the same OneDrive account and Wi-Fi. This view is read-only.</p>
      <button class="wn-retry" hidden>Try again</button></div></section>
      <section class="wn-view" hidden><div class="wn-scroll"><canvas></canvas></div><pre hidden></pre></section>`;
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
    function stop(){
      const s=run;run=null;
      if(s){
        clearInterval(s.guard);clearTimeout(s.delay);clearTimeout(s.settle);
        if(s.cloud&&(!s.sender||s.accepted)){
          // Overwrite the transient preview after any in-flight write finishes.
          Promise.resolve(s.writing).catch(()=>{}).then(()=>signal(s.sender?'preview':'ready',
            {id:s.id,time:Date.now(),ended:true})).catch(()=>{});
        }
        s.channel?.close();s.peer?.close();s.frames=[];s.packet=null;
      }
      chip.hidden=true;chip.onclick=stop;fallback.hidden=true;
      share.textContent='Live to PC';
      screen.width=1;screen.height=1;typed.textContent='';typed.hidden=true;
      view.hidden=fit.hidden=retry.hidden=hint.hidden=true;wait.hidden=false;
      title.textContent='Live notebook';status.classList.remove('online');
      scroll.classList.remove('wide');fit.textContent='Fit width';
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
      const peer=resetPeer(s,assisted);
      s.id=crypto.randomUUID();s.assisted=assisted;s.paired=0;s.reply=null;
      let sdp='';
      if(peer)try{
        attach(s,peer.createDataChannel('warrior-note-v1',{ordered:true}));
        sdp=await description(peer,'offer')||'';
      }catch{}
      if(!valid(s))return;
      await signal('offer',{id:s.id,sdp,time:Date.now(),assisted});
      if(!s.connected)label(s,assisted?'Retrying direct connection…':'Waiting for tablet');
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
      if(!s.sender)await makeOffer(s);
      while(valid(s)&&!s.connected&&!s.cloud){
        const remote=await signal(s.sender?'offer':'answer');
        if(!valid(s)||s.connected)return;
        const now=Date.now();
        if(s.sender){
          if(remote&&s.id!==remote.id&&remote.time>=(s.offerTime||0))await answer(s,remote);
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
    function attach(s,channel){
      s.channel=channel;channel.binaryType='arraybuffer';
      channel.onclose=()=>{if(s.channel===channel&&s.connected)fail(s,'Live session ended')};
      channel.onerror=()=>{if(s.channel===channel&&s.connected)fail(s,'Connection interrupted')};
      channel.onmessage=e=>{
        if(!valid(s)||s.channel!==channel||s.cloud)return;
        s.last=Date.now();
        if(e.data==='ping')return;
        if(!s.sender){
          // Decoding must finish before the following pen segments are painted.
          s.queue=s.queue.then(()=>{if(valid(s))return receive(s,e.data)}).catch(()=>fail(s,'Page transfer interrupted'));
        }
      };
      const ready=()=>{
        if(!valid(s)||s.channel!==channel||s.connected||s.cloud)return;
        s.connected=true;s.last=Date.now();label(s,s.sender?'Live on PC':'Receiving page…',true);
        if(s.sender){s.full=true;sendNext(s)}
      };
      channel.onopen=ready;
      if(channel.readyState==='open')ready();
    }
    async function receive(s,data){
      if(typeof data!=='string'){
        const packet=s.packet;
        if(!packet||data.byteLength<1||(packet.left-=data.byteLength)<0)throw Error();
        packet.parts.push(data);
        if(packet.left)return;
        s.packet=null;
        const bmp=await createImageBitmap(new Blob(packet.parts,{type:'image/png'}));
        if(!valid(s)){bmp.close();return}
        screen.width=bmp.width;screen.height=bmp.height;
        screen.getContext('2d').drawImage(bmp,0,0);bmp.close();
        if(s.page!==packet.page){scroll.scrollTop=0;s.y=0}
        s.page=packet.page;
        title.textContent=packet.title+' · Page '+packet.page;
        wait.hidden=true;fit.hidden=view.hidden=false;
        label(s,'Live · Read only',true);
        return;
      }
      const m=JSON.parse(data);
      if(m.type==='page'&&Number.isInteger(m.size)&&m.size>0&&m.size<=LIMIT){
        s.packet={...m,left:m.size,parts:[]};
      }else if(m.type==='text'){
        if(m.append)typed.append(m.value);else typed.textContent=m.value;typed.hidden=!typed.textContent;typed.scrollTop=typed.scrollHeight;
      }else if(m.type==='ink'&&m.page===s.page){
        const {stroke,from,finish}=m;
        drawStroke(screen.getContext('2d'),stroke,{from,to:stroke.points.length-1,finish});
        s.y=stroke.points.at(-1).y;follow(s.y);
      }
    }
    function schedule(s,delay){
      clearTimeout(s.delay);
      s.delay=setTimeout(()=>sendNext(s),delay);
    }
    async function sendNext(s){
      if(!valid(s)||!s.connected||s.sending)return;
      s.sending=true;
      const ch=s.channel;
      const send=async data=>{
        while(valid(s)&&ch.bufferedAmount>262144)await sleep(16);
        if(!valid(s)||ch.readyState!=='open')throw Error();
        ch.send(data);
      };
      try{
        const state=read(s.canvas),canvas=state.canvas;
        if(!canvas)return;
        if(canvas!==s.canvas||s.full){
          // Snapshot only at page changes and destructive edits. Capture BEFORE
          // awaiting encoding; pen moves during encoding queue after this frame.
          s.page=state.page;s.canvas=canvas;s.full=false;s.frames.length=0;
          const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
          if(!valid(s))return;
          if(!blob||blob.size>LIMIT)return fail(s,'Page too large for Live');
          await send(JSON.stringify({type:'page',title:state.title,page:state.page,size:blob.size}));
          const bytes=await blob.arrayBuffer();
          for(let i=0;i<bytes.byteLength;i+=16384)await send(bytes.slice(i,i+16384));
        }
        if(s.text!==state.text){
          s.text=state.text;
          for(let start=0;start<s.text.length||start===0;start+=3000){
            await send(JSON.stringify({type:'text',append:start>0,value:s.text.slice(start,start+3000)}));
          }
        }
        while(s.frames.length&&!s.full)await send(JSON.stringify(s.frames.shift()));
      }catch{fail(s,'Connection interrupted')}
      finally{
        s.sending=false;
        if(valid(s))schedule(s,s.full?125:180);
      }
    }
    function start(sender){
      stop();
      const book=sender&&bookKey();
      if(sender&&!book)return;
      const s=run={sender,book,frames:[],queue:Promise.resolve(),start:Date.now(),beat:0};
      if(sender){share.textContent='Stop live';closeMenu()}
      else if(!pane.open)pane.showModal();
      label(s,sender?'Finding PC…':'Starting…');
      s.guard=setInterval(()=>{
        if(!valid(s)){if(run===s)stop();return}
        if(s.cloud)return;
        const now=Date.now();
        if(s.connected){
          if(now-s.last>20000)return fail(s,'Live session disconnected');
          if(now-s.beat>3500&&s.channel.readyState==='open'){s.beat=now;s.channel.send('ping')}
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
