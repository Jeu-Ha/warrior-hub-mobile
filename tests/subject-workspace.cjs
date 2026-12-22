const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium,webkit}=require(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES?path.join(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES,'playwright'):'playwright');
const root=path.resolve(__dirname,process.env.NOTES_DESKTOP?'../..':'..'),desktop=!!process.env.NOTES_DESKTOP;
const server=http.createServer((req,res)=>{const url=new URL(req.url,'http://localhost'),file=path.resolve(root,'.'+decodeURIComponent(url.pathname.replace(/\/$/,'/index.html')));if(!file.startsWith(root+path.sep)){res.writeHead(403).end();return}if(desktop&&url.pathname==='/notes/desktop.js'){res.setHeader('Content-Type','text/javascript');res.end('window.WarriorNotesDesktop={loadState:async()=>({schedule:[ {code:"MAT 2020"}, {code:"MAT 2120",title:"Calculus"} ]}),getTokens:async()=>null,accessToken:async()=>null,onAuthChange:()=>{},back:async()=>{},clearTokens:async()=>{}}');return}try{let data=fs.readFileSync(file);if(path.basename(file)==='app.js')data=data.toString().replace('boot().catch(e=>',`window.__subject={ready:()=>notesBootReady,seed:async()=>{activePage.strokes=[{id:'cross',tool:'pen',color:'#11151d',width:3,points:[{x:100,y:250,p:.5},{x:800,y:250,p:.5}]}];activePage.attachments=[{id:'typed',kind:'text',text:'Formula',x:300,y:300,w:200,h:100}];activePageChanged=true;await finishNoteInteraction();drawPageToCanvas(activePage,activeCanvas())},connection:setNotesConnection,snapshot:()=>({tool:drawTool,color:drawColor,strokes:structuredClone(activePage.strokes),items:structuredClone(activePage.attachments),selected:[...selectedStrokeIds],selectedItems:[...selectedItemIds],drawing,subject:notebookSubject(activePage),kind:activePage.notebookKind}),marker:drawMarkerLayer,pages:()=>noteAll('pages'),reference:referenceForCurrentPaper,undo:undoDrawing,colorTest:async()=>{await finishNoteInteraction();const other=makePage("book-subject-color-test","2026-11-04",0,{dirty:true});Object.assign(other,{notebookTitle:"Another math book",notebookSubject:"MAT 2020",notebookCover:"#111111"});await persistNotebookPage(other);await applySubjectColor("MAT 2020","#8759a1");return (await noteAll("pages")).filter(p=>notebookSubject(p)==="MAT 2020").map(p=>p.notebookCover)}};boot().catch(e=>`);res.setHeader('Content-Type',({'.js':'text/javascript','.css':'text/css','.html':'text/html'})[path.extname(file)]||'application/octet-stream');res.end(data)}catch{res.writeHead(404).end()}});
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await(process.env.NOTES_WEBKIT?webkit:chromium).launch({headless:true,...(process.env.NOTES_WEBKIT?{}:process.env.NOTES_CHROME_CHANNEL?{channel:process.env.NOTES_CHROME_CHANNEL}:{})});try{const page=await browser.newPage({viewport:{width:1400,height:1000},hasTouch:true,serviceWorkers:'block'}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.addInitScript(()=>localStorage.setItem('warriorMobileCloudV01',JSON.stringify({warriorState:{schedule:[ {code:'MAT 2020'}, {code:'MAT 2120',title:'Calculus'} ]}})));await page.addInitScript(()=>localStorage.setItem('warriorAutoAuthRetryAfter',String(Date.now()+86400000)));await page.goto('http://127.0.0.1:'+server.address().port+(desktop?'/notes/':'/')+'#notes');await page.waitForFunction(()=>window.__subject?.ready());
 await page.click('#newNotebookBtn');await page.fill('#newNotebookName','Calculus homework');await page.click('#newNotebookForm button[type=submit]');await page.waitForSelector('#infinitePaper canvas');if(await page.locator('#noteExtraTools').isHidden())await page.locator('#noteExtraToggle').click();await page.click('#toggleNoteSidebarBtn');await page.click('#manageActiveNotebookBtn');await page.selectOption('#manageNotebookSubject','MAT 2020');await page.fill('#manageNotebookCover','#347966');await page.click('#manageNotebookForm button[type=submit]');await page.waitForFunction(()=>__subject.snapshot().subject==='MAT 2020');await page.evaluate(()=>__subject.seed());
 // A stroke crossing the polygon is selected even with both endpoints outside it.
 await page.click('[data-tool=lasso]');await page.evaluate(async()=>{const c=document.querySelector('#infinitePaper canvas'),r=c.getBoundingClientRect(),send=(type,x,y)=>c.dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,pointerType:'touch',pointerId:21,buttons:type==='pointerup'?0:1,clientX:r.left+x/c.width*r.width,clientY:r.top+y/c.height*r.height}));send('pointerdown',280,200);for(const [x,y]of [[520,200],[520,420],[280,420],[280,200]])send('pointermove',x,y);send('pointerup',280,200);await new Promise(r=>setTimeout(r,30))});let snap=await page.evaluate(()=>__subject.snapshot());assert.deepEqual(snap.selected,['cross']);assert.deepEqual(snap.selectedItems,['typed']);
 await page.evaluate(async()=>{const c=document.querySelector('#infinitePaper canvas'),r=c.getBoundingClientRect(),send=(type,x,y)=>c.dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,pointerType:'touch',pointerId:22,buttons:type==='pointerup'?0:1,clientX:r.left+x/c.width*r.width,clientY:r.top+y/c.height*r.height}));send('pointerdown',350,300);send('pointermove',450,350);send('pointerup',450,350);await new Promise(r=>setTimeout(r,30))});snap=await page.evaluate(()=>__subject.snapshot());assert.equal(Math.round(snap.strokes[0].points[0].x),200);assert.equal(Math.round(snap.items[0].x),400);await page.evaluate(()=>__subject.undo());await page.waitForFunction(()=>Math.round(__subject.snapshot().items[0].x)===300);
 const marker=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=300;c.height=200;const x=c.getContext('2d');x.fillStyle='white';x.fillRect(0,0,300,200);__subject.marker(x,[{tool:'highlighter',color:'#ffe45e',width:12,points:[{x:30,y:80},{x:260,y:80}]},{tool:'highlighter',color:'#ffe45e',width:12,points:[{x:150,y:30},{x:150,y:160}]}]);return[[80,80],[150,80],[150,120]].map(([a,b])=>Array.from(x.getImageData(a,b,1,1).data))});assert.deepEqual(marker[0],marker[1]);assert.deepEqual(marker[1],marker[2]);
 const colors=await page.evaluate(()=>__subject.colorTest());assert(colors.length>=2&&colors.every(c=>c==="#8759a1"));const dock=page.locator('.note-dock'),grip=dock.locator('.note-dock-grip'),editor=await page.locator('#notesEditor').boundingBox();
 const midpoint=r=>({x:r.x+r.width/2,y:r.y+r.height/2});
 await grip.focus();for(const [key,edge] of [['ArrowUp','top'],['ArrowRight','right'],['ArrowLeft','left'],['ArrowDown','bottom']]){
  await page.keyboard.press(key);assert.equal(await dock.getAttribute('data-edge'),edge);
 }
 const gripStart=midpoint(await grip.boundingBox());
 await page.mouse.move(gripStart.x,gripStart.y);await page.mouse.down();
 await page.mouse.move(editor.x+3,editor.y+editor.height/2,{steps:10});await page.mouse.up();
 assert.equal(await dock.getAttribute('data-edge'),'left');
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('warriorNoteDockV1')).edge),'left');
 await grip.focus();await page.keyboard.press('ArrowDown');
 const pen=dock.locator('[data-tool=pen]'),penStart=midpoint(await pen.boundingBox());
 const hold=async()=>{await page.mouse.move(penStart.x,penStart.y);await page.mouse.down();await page.locator('#noteToolPopover').waitFor()};
 await hold();
 const red=midpoint(await page.locator('[data-ink="#c53e3e"]').boundingBox());
 await page.mouse.move(red.x,red.y,{steps:5});await page.mouse.up();
 assert.equal(await page.evaluate(()=>__subject.snapshot().color),'#c53e3e');
 await hold();
 const spectrum=await page.locator('.note-spectrum').boundingBox();
 await page.mouse.move(spectrum.x+spectrum.width*.50,spectrum.y+spectrum.height/2,{steps:5});await page.mouse.up();
 const cyan=await page.evaluate(()=>__subject.snapshot().color);
 assert(/^#00f[0-9a-f]f[0-9a-f]$/.test(cyan),'RGB spectrum commits on release: '+cyan);
 if(!process.env.NOTES_WEBKIT){
  const cdp=await page.context().newCDPSession(page),touch=async(type,p)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:p?[{...p,id:44,force:.5,radiusX:9,radiusY:9}]:[]});
  await touch('touchStart',penStart);await page.locator('#noteToolPopover').waitFor();
  const green=midpoint(await page.locator('[data-ink="#298256"]').boundingBox());
  await touch('touchMove',green);await touch('touchEnd');
  assert.equal(await page.evaluate(()=>__subject.snapshot().color),'#298256','finger long press can slide to a swatch');
  await cdp.detach();
 }
 await page.evaluate(()=>__subject.connection('error','Test sync failure'));
 assert.equal(await page.locator('#notesConnectionBar').isVisible(),false);
 assert(await page.locator('#noteExtraToggle').evaluate(el=>el.classList.contains('note-backup-attention')));
 await page.locator('#noteExtraToggle').click();
 assert(await page.locator('#noteExtraTools #notesConnectionBar').isVisible());
 await page.locator('#noteExtraToggle').click();
 const ref=await page.evaluate(()=>__subject.reference());await page.click('#subjectReviewTab');const frame=page.frameLocator('#subjectReviewPanel iframe');await frame.locator('#subjectReviewChildHeader summary').click();await frame.locator('#referenceReviewPaper').waitFor();await page.waitForFunction(()=>document.querySelector('#subjectReviewPanel iframe').contentWindow.__subject?.snapshot().kind==='subject-review');await page.evaluate(()=>{window.__messages=[];window.addEventListener('message',e=>__messages.push({type:e.data?.type,origin:e.origin,same:e.source===document.querySelector('#subjectReviewPanel iframe').contentWindow}));const w=document.querySelector('#subjectReviewPanel iframe').contentWindow;w.__messages=[];w.addEventListener('message',e=>w.__messages.push({type:e.data?.type,origin:e.origin,same:e.source===w.parent}))});await frame.locator('#referenceReviewPaper').click();try{await frame.locator('.review-reference').waitFor({timeout:5000})}catch(e){console.log(await page.evaluate(()=>({messages:__messages,child:document.querySelector('#subjectReviewPanel iframe').contentWindow.__messages,childState:document.querySelector('#subjectReviewPanel iframe').contentWindow.__subject.snapshot()})),errors);throw e}assert((await frame.locator('.review-reference').textContent()).includes('Calculus homework'));await frame.locator('#infinitePaper canvas').first().evaluate(async c=>{const w=c.ownerDocument.defaultView;await w.__subject.seed()});await frame.locator('#subjectReviewChildHeader summary').click();
 const childState=()=>frame.locator('#infinitePaper canvas').first().evaluate(c=>c.ownerDocument.defaultView.__subject.snapshot());
 const erase=()=>frame.locator('#infinitePaper canvas').first().evaluate(c=>{
  const w=c.ownerDocument.defaultView,r=c.getBoundingClientRect(),event=(type)=>c.dispatchEvent(new w.PointerEvent(type,{bubbles:true,cancelable:true,pointerType:'pen',pointerId:811,button:0,buttons:type==='pointerup'?0:1,clientX:r.left+330/c.width*r.width,clientY:r.top+250/c.height*r.height}));
  event('pointerdown');event('pointerup');
 });
 await dock.locator('[data-tool=eraser]').click();
 await frame.locator('#reviewEraser[aria-pressed=true]').waitFor();
 await erase();assert.equal((await childState()).strokes.length,0,'parent eraser removes scratch ink');
 await frame.locator('#infinitePaper canvas').first().evaluate(c=>c.ownerDocument.defaultView.__subject.seed());
 await dock.locator('[data-tool=pen]').click();
 await frame.locator('#reviewEraser[aria-pressed=false]').waitFor();
 await frame.locator('#reviewEraser').click();await erase();
 assert.equal((await childState()).strokes.length,0,'scratch paper eraser works locally');
 assert.equal(await page.evaluate(()=>__subject.snapshot().tool),'pen');
 await frame.locator('#reviewEraser').click();
 await frame.locator('#infinitePaper canvas').first().evaluate(c=>c.ownerDocument.defaultView.__subject.seed());
 await page.screenshot({path:path.join(root,'test-output/subject-scratch-tools.png')});
 await frame.locator('#subjectReviewChildHeader summary').click();
 await frame.locator('#clearSubjectReview').click();await frame.locator('#reviewHistoryToggle').click();await frame.locator('#reviewHistoryList button').waitFor();assert.equal(await frame.locator('.review-reference').count(),0);await frame.locator('#reviewHistoryList button').click();await frame.locator('.review-reference').waitFor();assert.equal(await frame.locator('#infinitePaper canvas').first().evaluate(c=>c.ownerDocument.defaultView.__subject.snapshot().strokes.length),1);
 const pages=await page.evaluate(()=>__subject.pages());assert(pages.some(p=>p.notebookKind==='subject-review'&&p.subjectReferences?.some(r=>r.pageKey===ref.pageKey)));await frame.locator('.review-reference').click();await page.waitForFunction(()=>__subject.snapshot().subject==='MAT 2020');await page.screenshot({path:path.join(root,'test-output/subject-review.png')});assert.deepEqual(errors,[]);console.log('PASS dock snapping, press-and-slide palette, nonblocking OneDrive status, both scratch erasers; subject review: isolated handwriting notebook, references, archived clear/restore; lasso finger selection/move/undo; same-color marker overlap.');
 }finally{await browser.close();server.close()}})().catch(e=>{console.error(e);server.close();process.exit(1)});
