(() => {
'use strict';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const FILE_NAME='warrior-hub-sync.json', DEVICE_DIR='warrior-hub-sync-devices', SCHEMA=1, APP_VERSION='0.21.0';
const CALCULUS_URL='https://archive.org/details/stewart-j.-clegg-d.-watson-s.-calculus.-early-transcendentals-9ed-2020/page/425/mode/2up';
const ETHICS_URL='./resources/being-good-simon-blackburn.pdf';
const CHEM2_LAB_URL='https://canvas.wayne.edu/courses/244636/modules/items/6576907';
const CHEM2_LAB_KRITIK_URL='https://us.kritik.io/course/cms9aaapu00040pn934f1gbnc/assignments';
const AUTH_SCOPES='openid profile offline_access User.Read Files.ReadWrite';
const DEFAULT_MS_CLIENT_ID='098158b9-35ee-497c-97c2-3490353cb745';
const REMOTE_LIVE_FILE='warrior-mobile-live.json', REMOTE_COMMAND_DIR='warrior-mobile-commands', REMOTE_PUSH_FILE='warrior-mobile-push.json';
const REMOTE_POLL_MS=600, REMOTE_STALE_MS=90000;
const MOBILE_VAPID_PUBLIC_KEY='BNRHZhm7ACH99DcUwvQAYJfx9p1QAzoyUnqjk3nFs8NlR2NF4XzB6iwh8mY__649Tcav1FywFojPVpBQBug9I6Y';
// Keep v0.1 keys intentionally: updating the PWA must not reset setup/state cache.
const CFG_KEY='warriorMobileConfigV01', CACHE_KEY='warriorMobileCloudV01', META_KEY='warriorMobileMetaV01', TIMER_KEY='warriorMobileTimerV01';
const DRAW_DB='warrior-mobile-drawing-notes-v2', DRAW_DB_VERSION=2, NOTES_FOLDER='warrior-notes-v2', NOTES_ASSETS_FOLDER='assets';
const CANVAS_W=1400, CANVAS_H=1980, STYLUS_TOUCH_KEY='warriorMobileStylusTouchV011';
const debug=[]; const log=(event,data={})=>{debug.push({at:Date.now(),event,data});if(debug.length>600)debug.splice(0,debug.length-600)};
let cfg=loadJson(CFG_KEY,{clientId:'',folder:'WARRIOR HUB',tenant:'common'}), cloud=loadJson(CACHE_KEY,null), meta=loadJson(META_KEY,{clocks:{},deviceId:crypto.randomUUID?.()||`${Date.now()}-${Math.random()}`,lastSyncAt:0});
// Migrate the mistaken Microsoft Services tenant ID that was saved by v0.6.0.
if(cfg.clientId==='f8cdef31-a31e-4b4a-93e4-5f571e91255a'){cfg={...cfg,clientId:DEFAULT_MS_CLIENT_ID};saveJson(CFG_KEY,cfg)}
let state=cloud?.warriorState||{}, currentView='today', selectedDay=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][new Date().getDay()], calCursor=new Date(new Date().getFullYear(),new Date().getMonth(),1), calSelected=localDateKey(new Date());
let timer=loadJson(TIMER_KEY,{remainingMs:50*60*1000,running:false,endAt:0}), timerHandle=null, pushTimer=null, noteCloudTimer=null;
let remoteLive=null, remotePollTimer=null, remoteFetchBusy=false, remoteLastError='', remoteCommandBusy=false, remoteCommandFolderReady=false, remoteSpotifyOptimistic=null, remoteStudyOptimistic=null;
let drawCourse='', drawDate=localDateKey(new Date()), drawPages=[], activePage=null, activePageIndex=0, activePageChanged=false, drawTool='pen', drawColor='#11151d', drawWidth=4, fingerDraw=loadJson('warriorNotesTouchWritingV11',false)===true, drawing=false, liveStroke=null, undoStack=[], redoStack=[], lastCheckpointAt=0, selectedItemId='', itemGesture=null;
let noteDbPromise=null,segmentObserver=null,segmentGrowBusy=false,lastStrokeSafetySaveAt=0; const assetDecodePromises=new Map(),assetBitmapCache=new Map(), assetBitmapOrder=[], assetLoadPending=new Set();
let notesScreen='library',notebookZoom=1,noteSaveQueue=Promise.resolve(),noteCloudBusy=null,inkPointerId=null,inkStart=null,inkBefore=null,lassoPath=[],selectedStrokeIds=new Set(),strokeMove=null;
const noteTouchPoints=new Map(), NOTE_JOURNAL_KEY='warriorNotesRecoveryJournalV1';

const activePenPointers=new Set(),blockedNoteTouches=new Set(),rejectedNativeTouches=new Set();
let noteZoomGestureUntil=0,noteZoomPreview=null;
let noteCameraNeedsCenter=true,noteInputEpoch=0,lastNoteInputAt=-Infinity;
let noteImportBusy=false;
function notesBusyWriting(){return noteImportBusy||drawing||Date.now()-lastNoteInputAt<1200}
let noteNativeTouchActive=false;
let notePinch=null,noteGestureLocked=false,penDetected=false,inkUndoPushed=false,inkBeforeChanged=false;
let noteMomentumFrame=0,actionNotebookKey='',showNotebookTrash=false,notesConnectionBusy=null,notesConnectionState='connecting',notesConnectionError='',notesPullAt=0,notesAuthRefresh=null,notesBootReady=false;

function loadJson(k,d){try{const v=localStorage.getItem(k);return v?JSON.parse(v):d}catch(_){return d}}
function saveJson(k,v){localStorage.setItem(k,JSON.stringify(v))}
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function fmtDate(v,opts={month:'short',day:'numeric'}){const d=new Date(v);return Number.isFinite(+d)?new Intl.DateTimeFormat(undefined,opts).format(d):''}
function fmtTime(t){if(!t)return'';const [h,m]=String(t).split(':').map(Number),d=new Date();d.setHours(h,m||0,0,0);return new Intl.DateTimeFormat(undefined,{hour:'numeric',minute:'2-digit'}).format(d)}
function timeToMinutes(t){if(!t)return 9999;const[h,m]=String(t).split(':').map(Number);return h*60+(m||0)}
function localDateKey(d){return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`}
function addDays(key,n){const d=new Date(`${key}T12:00:00`);d.setDate(d.getDate()+n);return localDateKey(d)}
function isDone(a){return !!(a?.completed||a?.submitted||state?.manualAssignmentStatus?.[String(a?.id||'')]?.submitted)}
function hiddenSet(){return new Set((state.hiddenAssignments||[]).map(String))}
function openAssignments(){const h=hiddenSet(),n=Date.now();return(state.assignments||[]).filter(a=>!h.has(String(a.id))&&!isDone(a)&&(!a.dueAt||!Number.isFinite(Date.parse(a.dueAt))||Date.parse(a.dueAt)>=n)).sort((a,b)=>Date.parse(a.dueAt||'9999')-Date.parse(b.dueAt||'9999'))}
function isChem2Lab(a){const hay=`${a?.courseId||''} ${a?.courseName||''} ${a?.courseCode||''}`.toLowerCase();return /(^|\D)(244636)(\D|$)|general\s+chemistry\s+(ii|2)\s+laboratory|chem(?:istry)?\s*(ii|2).*\blab(?:oratory)?\b/.test(hay)}
function resourceFor(a){const hay=`${a?.courseId||''} ${a?.courseName||''} ${a?.courseCode||''}`.toLowerCase();if(/(^|\D)(243235)(\D|$)|mat\s*2120|mat\s*2020|math\s*1760|calculus/.test(hay))return{label:'📘 Calculus book',url:CALCULUS_URL};if(/phi\s*1100|contemporary moral issues|moral issues/.test(hay))return{label:'📗 Being Good PDF',url:ETHICS_URL};if(isChem2Lab(a))return{label:'🧪 Chem 2 Lab',url:CHEM2_LAB_URL};return null}
function assignmentGradeInfo(a){
  const possibleRaw=a?.pointsPossible??a?.points??a?.points_possible;
  const possible=possibleRaw===null||possibleRaw===undefined||possibleRaw===''?NaN:Number(possibleRaw);
  const scoreCandidates=[a?.score,a?.pointsEarned,a?.earnedPoints,a?.submissionScore,a?.enteredScore,a?.submission?.score,a?.submission?.entered_score];
  let score=null;for(const v of scoreCandidates){if(v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v))){score=Number(v);break}}
  const rawGrade=[a?.grade,a?.submissionGrade,a?.letterGrade,a?.submission?.grade].find(v=>v!==null&&v!==undefined&&String(v).trim()!=='');
  const grade=rawGrade===undefined?'':String(rawGrade).trim();
  const excused=Boolean(a?.excused??a?.submission?.excused);
  const graded=excused||score!==null||grade!=='';
  if(!graded)return null;
  let percent=null;if(score!==null&&Number.isFinite(possible)&&possible>0)percent=score/possible*100;
  const scoreText=score!==null?(Number.isFinite(possible)&&possible>=0?`${Number.isInteger(score)?score:score.toFixed(2).replace(/0+$/,'').replace(/\.$/,'')}/${Number.isInteger(possible)?possible:possible.toFixed(2).replace(/0+$/,'').replace(/\.$/,'')}`:`${score}`):'';
  const pctText=percent!==null?`${percent.toFixed(percent>=100||Number.isInteger(percent)?0:1)}%`:'';
  const normalizedGrade=grade&&grade!==scoreText&&grade!==String(score)?grade:'';
  const parts=excused?['Excused']:[scoreText,pctText,normalizedGrade].filter(Boolean);
  return {label:parts.join(' · ')||'Graded',score,possible:Number.isFinite(possible)?possible:null,percent,grade:normalizedGrade,excused};
}
function assignmentHasGrade(a){return !!assignmentGradeInfo(a)}
function assignmentCard(a){const imp=WarriorAssignments.importance(a);const due=a.dueAt?Date.parse(a.dueAt):NaN,late=Number.isFinite(due)&&due<Date.now()&&!isDone(a),r=resourceFor(a),kritik=isChem2Lab(a),g=assignmentGradeInfo(a);return `<div class="card clickable${g?' graded-card':''}" data-open="${esc(a.url||'')}"><div class="title">${esc(a.title||'Assignment')}</div><div class="meta">${esc(a.courseName||a.courseCode||'Canvas')}${a.dueAt?` · ${esc(fmtDate(a.dueAt,a.allDay?{weekday:'short',month:'short',day:'numeric'}:{weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})+(a.allDay?' · During workshop':''))}`:''}</div>${a.description?`<div class="meta">${esc(a.description)}</div>`:''}<div class="assignment-badges"><span class="badge importance-chip" style="border-color:${esc(imp.color)};color:${esc(imp.color)}">${esc(imp.label)} importance</span>${g?`<span class="badge grade-badge">★ ${esc(g.label)}</span>`:''}${a.submitted?'<span class="badge ok">submitted</span>':isDone(a)?'<span class="badge ok">done</span>':late?'<span class="badge bad">overdue</span>':'<span class="badge">open</span>'}</div><div class="assignment-actions">${!isDone(a)?`<button type="button" data-assignment-done="${esc(a.id||'')}">✓ done</button>`:''}${r?`<a href="${esc(r.url)}" target="_blank" rel="noopener">${r.label}</a>`:''}${kritik?`<a href="${CHEM2_LAB_KRITIK_URL}" target="_blank" rel="noopener">🧪 Kritik</a>`:''}${a.url?`<a href="${esc(a.url)}" target="_blank" rel="noopener">open ↗</a>`:''}</div></div>`}
function courseMatchSignature(value){const t=String(value||'').toLowerCase().replace(/&/g,' and ').replace(/[^a-z0-9]+/g,' ').trim(),m=t.match(/\b([a-z]{2,5})\s*(\d{4})\b/);return m?`${m[1]}${m[2]}`:''}
function courseOverallGrade(course){if(!course)return null;const vals=[course.gradePercent,course.currentScore,course.computedCurrentScore,course.finalScore];let score=null;for(const v of vals){if(v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v))){score=Number(v);break}}const grade=String(course.grade||course.currentGrade||course.finalGrade||'').trim();if(score===null&&!grade)return null;const pct=score===null?'':`${score.toFixed(Number.isInteger(score)?0:1)}%`;return{score,grade,label:[pct,grade].filter(Boolean).join(' · ')}}
function courseForClass(c){const courses=Array.isArray(state?.courses)?state.courses:[];if(!courses.length)return null;const rules=globalThis.WarriorCourseRules;if(rules?.isChem(c)){const chem=courses.find(x=>rules.isChem(x)&&String(x.id)!=='244636');if(chem)return chem}const sig=courseMatchSignature(`${c?.code||''} ${c?.title||''}`);if(sig){const hit=courses.find(x=>courseMatchSignature(`${x?.code||''} ${x?.name||''}`)===sig);if(hit)return hit}const needle=String(c?.code||c?.title||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();if(!needle)return null;return courses.find(x=>{const hay=`${x?.code||''} ${x?.name||''}`.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();return hay===needle||hay.includes(needle)||needle.includes(hay)})||null}
function classOverallGrade(c){const course=courseForClass(c),rules=globalThis.WarriorCourseRules;if(rules?.isChem(course))return rules.summary(course,state?.assignments)||{score:null,grade:'',label:'Awaiting grades',source:'calculated-empty',detail:'No graded Canvas scores yet. Ungraded work is excluded, not counted as zero.'};return courseOverallGrade(course)}
function classCard(c){const g=classOverallGrade(c);return `<div class="card class-row class-grade-row"><div class="class-time">${esc(fmtTime(c.startTime))}</div><div class="class-grade-copy"><div class="title">${esc(c.code||c.title||'Class')}</div><div class="meta">${c.endTime?`until ${esc(fmtTime(c.endTime))}`:''}${c.location?` · ${esc(c.location)}`:''}${c.instructor?` · ${esc(c.instructor)}`:''}</div></div>${g?`<div class="class-overall-grade" title="${esc(g.detail||'Current Canvas course grade')}">${esc(g.label)}${g.source==='calculated'?`<small>Calculated · ${+g.earned.toFixed(2)}/${+g.possible.toFixed(2)} pts</small>`:''}</div>`:''}</div>`}
function empty(s){return `<div class="empty">${esc(s)}</div>`}


function todoItems(){return Array.isArray(state?.todos)?state.todos:[]}
function todoParents({includeDone=false}={}){return todoItems().filter(t=>!String(t?.parentId||'')&&(includeDone||!t.completed)).sort((a,b)=>Number(!!a.completed)-Number(!!b.completed)||String(a.dueDate||'9999-99-99').localeCompare(String(b.dueDate||'9999-99-99'))||(Date.parse(a.createdAt||0)||0)-(Date.parse(b.createdAt||0)||0))}
function todoSubs(id,{includeDone=false}={}){return todoItems().filter(t=>String(t?.parentId||'')===String(id)&&(includeDone||!t.completed)).sort((a,b)=>Number(!!a.completed)-Number(!!b.completed)||(Date.parse(a.createdAt||0)||0)-(Date.parse(b.createdAt||0)||0))}
function todoDueLabel(v){if(!v)return'';const d=new Date(`${v}T12:00:00`);if(!Number.isFinite(+d))return'';return v===localDateKey(new Date())?'Today':fmtDate(d,{month:'short',day:'numeric'})}
function todoRow(t,sub=false){const subs=sub?[]:todoSubs(t.id,{includeDone:true});return `<div class="todo-mobile-row${t.completed?' done':''}${sub?' sub':''}" data-todo-row="${esc(t.id)}"><button class="todo-mobile-check" type="button" data-todo-toggle="${esc(t.id)}" aria-label="${t.completed?'Reopen':'Complete'} task">${t.completed?'✓':'○'}</button><div class="todo-mobile-copy"><div class="todo-mobile-title">${esc(t.title||'Task')}</div>${t.dueDate?`<div class="todo-mobile-date">${esc(todoDueLabel(t.dueDate))}</div>`:''}${subs.length?`<div class="todo-mobile-subs">${subs.map(x=>todoRow(x,true)).join('')}</div>`:''}</div>${sub?'':`<button class="todo-mobile-subadd" type="button" data-todo-subadd="${esc(t.id)}" aria-label="Add subtask">＋</button>`}</div>`}
function renderTodos(){const box=$('#todoListMobile');if(!box)return;const rows=todoParents({includeDone:true});box.innerHTML=rows.length?rows.map(t=>todoRow(t)).join(''):empty('No tasks yet. Tap + Add.')}
function renderTodayTodos(){const box=$('#todayTodos');if(!box)return;const rows=todoParents().slice(0,5);box.innerHTML=rows.length?rows.map(t=>todoRow(t)).join(''):empty('Checklist clear.')}
function openTodoComposer(){const c=$('#todoComposer');if(!c)return;c.hidden=false;setTimeout(()=>$('#todoText')?.focus(),0)}
function closeTodoComposer(){const c=$('#todoComposer');if(c)c.hidden=true;if($('#todoText'))$('#todoText').value='';if($('#todoDate'))$('#todoDate').value=''}
function persistTodos(){markClock('todos');saveLocalCloud();schedulePush(250);if(currentView==='todos')renderTodos();if(currentView==='today')renderTodayTodos()}
function addTodo(title,dueDate='',parentId=''){title=String(title||'').trim();if(!title)return false;const nowIso=new Date().toISOString(),item={id:crypto.randomUUID?.()||`${Date.now()}-${Math.random().toString(36).slice(2)}`,title:title.slice(0,240),dueDate:/^\d{4}-\d{2}-\d{2}$/.test(String(dueDate||''))?String(dueDate):'',parentId:String(parentId||''),completed:false,completedAt:null,createdAt:nowIso,updatedAt:nowIso};state={...state,todos:[...todoItems(),item]};persistTodos();return true}
function saveTodoComposer(){if(addTodo($('#todoText')?.value,$('#todoDate')?.value))closeTodoComposer();else $('#todoText')?.focus()}
function toggleTodoMobile(id){const nowIso=new Date().toISOString();state={...state,todos:todoItems().map(t=>String(t.id)===String(id)?{...t,completed:!t.completed,completedAt:!t.completed?nowIso:null,updatedAt:nowIso}:t)};persistTodos()}
function addSubTodoMobile(parentId){const title=prompt('Subtask');if(String(title||'').trim())addTodo(title,'',parentId)}
function toggleAssignmentDoneMobile(id){id=String(id||'');if(!id)return;const cur={...(state.manualAssignmentStatus||{})},nowIso=new Date().toISOString();if(cur[id]?.submitted)delete cur[id];else cur[id]={submitted:true,updatedAt:nowIso};state={...state,manualAssignmentStatus:cur};markClock('manualAssignmentStatus');saveLocalCloud();schedulePush(250);renderView()}

function setView(name){if(currentView==='notes'&&name!=='notes')liveNotes?.leave();if(currentView==='notes'&&name!=='notes')finishNoteInteraction().catch(e=>noteStatus(String(e.message||e),'error'));if(name==='notes'&&currentView!=='notes'){notesScreen='library';if(notesBootReady)connectNotes().catch(()=>{})}if(name!=='notes')stopNotebookMomentum();currentView=name;document.body.classList.toggle('notes-workspace-mode',name==='notes');$$('.tab').forEach(x=>x.classList.toggle('active',x.dataset.view===name));$$('.view').forEach(x=>x.classList.toggle('active',x.id===`view-${name}`));renderView()}
function renderView(){if(currentView==='today')renderToday();else if(currentView==='assignments')renderAssignments();else if(currentView==='todos')renderTodos();else if(currentView==='calendar')renderCalendar();else if(currentView==='schedule')renderSchedule();else if(currentView==='news')renderNews();else if(currentView==='mail')renderMail();else if(currentView==='study')renderRemoteStudy();else if(currentView==='notes')renderNotes().catch(e=>noteStatus(String(e.message||e),'error'));else if(currentView==='setup')renderSetup()}
function renderAll(){state=globalThis.WarriorCourseRules?.apply(state)||state;const d=new Date();$('#todayLabel').textContent=`${new Intl.DateTimeFormat(undefined,{weekday:'long',month:'short',day:'numeric'}).format(d).toUpperCase()} · v${APP_VERSION}`;renderView();renderStatus()}
function renderStatus(msg){const b=$('#statusBanner');if(msg){b.textContent=msg.text;b.className=`status-banner ${msg.kind||''}`;return}if(!cfg.clientId){b.textContent='Setup required · add Microsoft client ID';b.className='status-banner'}else if(!cloud){b.textContent='Ready to sign in and sync OneDrive';b.className='status-banner'}else{b.textContent=`OneDrive cache · ${cloud.warriorState?.assignments?.length||0} assignments · ${meta.lastSyncAt?fmtDate(meta.lastSyncAt,{hour:'numeric',minute:'2-digit'}):'not synced'}`;b.className='status-banner ok'}}
function renderToday(){const now=new Date(),day=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][now.getDay()],mins=now.getHours()*60+now.getMinutes(),classes=(state.schedule||[]).filter(c=>(c.days||[]).includes(day)&&timeToMinutes(c.endTime||c.startTime)>mins).sort((a,b)=>String(a.startTime).localeCompare(String(b.startTime)));$('#todayClassCount').textContent=classes.length?`${classes.length} left`:'';$('#todayClasses').innerHTML=classes.length?classes.map(classCard).join(''):empty('No more classes today.');const next=classes[0];{const ng=next?classOverallGrade(next):null;$('#nextClass').innerHTML=next?`<div class="next-card next-class-grade-card"><div class="next-class-copy"><div class="eyebrow">NEXT CLASS</div><div class="big">${esc(next.code||next.title||'Class')}</div><div class="meta">${esc(fmtTime(next.startTime))}${next.endTime?` – ${esc(fmtTime(next.endTime))}`:''}${next.location?` · ${esc(next.location)}`:''}</div></div>${ng?`<div class="class-overall-grade next-grade">${esc(ng.label)}</div>`:''}</div>`:'';}const due=openAssignments().slice(0,5);$('#dueSoonCount').textContent=due.length?`${due.length}`:'';$('#dueSoon').innerHTML=due.length?due.map(assignmentCard).join(''):empty('Nothing urgent.');renderTodayTodos();renderTimer();renderHomeNotebooks().catch(()=>{})}
function renderAssignments(){const list=WarriorAssignments.query(state.assignments||[],{status:$('#assignmentFilter').value,priority:$('#assignmentImportance')?.value||'all',search:$('#assignmentSearch').value,sort:$('#assignmentSort')?.value||'due',hidden:state.hiddenAssignments||[],done:isDone,graded:assignmentHasGrade});$('#assignmentList').innerHTML=list.length?list.map(assignmentCard).join(''):empty('No assignments match these filters.')}

function renderCalendar(){const y=calCursor.getFullYear(),m=calCursor.getMonth();$('#calMonth').textContent=new Intl.DateTimeFormat(undefined,{month:'long',year:'numeric'}).format(calCursor);const h=hiddenSet(),as=(state.assignments||[]).filter(a=>!h.has(String(a.id))&&a.dueAt&&Number.isFinite(Date.parse(a.dueAt))),map=new Map();for(const a of as){const k=localDateKey(new Date(a.dueAt));if(!map.has(k))map.set(k,[]);map.get(k).push(a)}const first=new Date(y,m,1),start=new Date(y,m,1-first.getDay());let out='';for(let i=0;i<42;i++){const d=new Date(start);d.setDate(start.getDate()+i);const k=localDateKey(d),items=map.get(k)||[];out+=`<button class="calendar-day${d.getMonth()!==m?' outside':''}${k===calSelected?' selected':''}${k===localDateKey(new Date())?' today':''}" data-date="${k}"><span>${d.getDate()}</span><span class="dots">${items.slice(0,4).map(()=>'<i class="dot"></i>').join('')}</span>${items.some(assignmentHasGrade)?'<span class="calendar-grade-mark">★</span>':''}</button>`}$('#calendarGrid').innerHTML=out;const sd=new Date(`${calSelected}T12:00:00`);$('#agendaDate').textContent=fmtDate(sd,{weekday:'long',month:'short',day:'numeric'});const ag=map.get(calSelected)||[];$('#calendarAgenda').innerHTML=ag.length?ag.map(assignmentCard).join(''):empty('Nothing due.')}
function renderSchedule(){const days=['Mon','Tue','Wed','Thu','Fri'];if(!days.includes(selectedDay))selectedDay=days[0];$('#dayTabs').innerHTML=days.map(d=>`<button class="${d===selectedDay?'active':''}" data-day="${d}">${d}</button>`).join('');const list=(state.schedule||[]).filter(c=>(c.days||[]).includes(selectedDay)).sort((a,b)=>String(a.startTime).localeCompare(String(b.startTime)));$('#scheduleList').innerHTML=list.length?list.map(classCard).join(''):empty(`No classes on ${selectedDay}.`)}
function preferredCourse(){const opts=courseOptions(),now=new Date(),day=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][now.getDay()],mins=now.getHours()*60+now.getMinutes(),classes=(state.schedule||[]).filter(c=>(c.days||[]).includes(day)&&timeToMinutes(c.endTime||c.startTime)>mins).sort((a,b)=>String(a.startTime).localeCompare(String(b.startTime))),code=String(classes[0]?.code||'').trim();if(code){const hit=opts.find(([,name])=>String(name).toLowerCase().includes(code.toLowerCase()));if(hit)return hit[0]}return opts[0]?.[0]||'general'}
function isUnread(item,kind){if(item?.unread===true||item?.isUnread===true)return true;if(item?.read===true||item?.isRead===true)return false;const seen=new Set((state.previewRead?.[kind]||[]).map(String));return !seen.has(String(item?.id||''))}
function renderNews(){const list=(state.announcements||[]).slice().sort((a,b)=>Date.parse(b.postedAt||0)-Date.parse(a.postedAt||0));$('#newsList').innerHTML=list.length?list.map(a=>`<div class="card clickable" data-open="${esc(a.url||'')}"><div class="title">${esc(a.title||'Announcement')}</div><div class="meta">${esc(a.courseName||'')}${a.postedAt?` · ${esc(fmtDate(a.postedAt,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}))}`:''}</div>${isUnread(a,'announcements')?'<span class="badge warn">unread</span>':''}${a.message?`<div class="meta" style="margin-top:8px">${esc(String(a.message).slice(0,320))}</div>`:''}</div>`).join(''):empty('No announcements synced yet.')}
function renderMail(){const list=(state.mail||[]).slice().sort((a,b)=>Date.parse(b.date||b.receivedAt||b.sentAt||0)-Date.parse(a.date||a.receivedAt||a.sentAt||0));$('#mailList').innerHTML=list.length?list.map(m=>`<div class="card clickable" data-open="${esc(m.url||'')}"><div class="title">${esc(m.subject||m.title||'Mail')}</div><div class="meta">${esc(m.from||m.sender||'')}${m.receivedAt||m.date?` · ${esc(fmtDate(m.receivedAt||m.date,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}))}`:''}</div>${isUnread(m,'mail')?'<span class="badge warn">unread</span>':''}${m.important?'<span class="badge bad">important</span>':''}${m.preview||m.snippet?`<div class="meta" style="margin-top:8px">${esc(String(m.preview||m.snippet).slice(0,320))}</div>`:''}</div>`).join(''):empty('No mail synced yet.')}

/* ---------- durable infinite drawing notes ---------- */
function noteDb(){
  if(noteDbPromise)return noteDbPromise;
  noteDbPromise=new Promise((res,rej)=>{const r=indexedDB.open(DRAW_DB,DRAW_DB_VERSION);r.onupgradeneeded=()=>{const db=r.result;if(!db.objectStoreNames.contains('pages')){const st=db.createObjectStore('pages',{keyPath:'key'});st.createIndex('courseDate',['courseKey','dateKey'],{unique:false});st.createIndex('dirty','dirty',{unique:false})}if(!db.objectStoreNames.contains('revisions')){const st=db.createObjectStore('revisions',{keyPath:'id'});st.createIndex('pageKey','pageKey',{unique:false});st.createIndex('at','at',{unique:false})}if(!db.objectStoreNames.contains('assets')){const st=db.createObjectStore('assets',{keyPath:'id'});st.createIndex('dirty','dirty',{unique:false});st.createIndex('createdAt','createdAt',{unique:false})}};r.onsuccess=()=>{const db=r.result;db.onversionchange=()=>{db.close();noteDbPromise=null};res(db)};r.onerror=()=>{noteDbPromise=null;rej(r.error)}});return noteDbPromise
}
function decodeNoteAsset(value){if(!value||value.blob||!value.blobBytes)return value;const copy={...value,blob:new Blob([value.blobBytes],{type:value.type||'application/octet-stream'})};delete copy.blobBytes;return copy}
async function noteGet(store,key){const db=await noteDb();return new Promise((res,rej)=>{const r=db.transaction(store,'readonly').objectStore(store).get(key);r.onsuccess=()=>res(store==='assets'?decodeNoteAsset(r.result)||null:r.result||null);r.onerror=()=>rej(r.error)})}
async function notePut(store,value){let stored=value;if(store==='assets'&&value?.blob){stored={...value,blobBytes:await value.blob.arrayBuffer()};delete stored.blob}const db=await noteDb();return new Promise((res,rej)=>{const tx=db.transaction(store,'readwrite');tx.objectStore(store).put(stored);tx.oncomplete=()=>res(value);tx.onerror=()=>rej(tx.error||new Error('Local database write failed'));tx.onabort=()=>rej(tx.error||new Error('Local database transaction aborted'))})}
async function noteDelete(store,key){const db=await noteDb();return new Promise((res,rej)=>{const tx=db.transaction(store,'readwrite');tx.objectStore(store).delete(key);tx.oncomplete=()=>res();tx.onerror=()=>rej(tx.error||new Error('Local database write failed'));tx.onabort=()=>rej(tx.error||new Error('Local database transaction aborted'))})}
async function noteAll(store='pages'){const db=await noteDb();return new Promise((res,rej)=>{const r=db.transaction(store,'readonly').objectStore(store).getAll();r.onsuccess=()=>res(store==='assets'?(r.result||[]).map(decodeNoteAsset):r.result||[]);r.onerror=()=>rej(r.error)})}
async function noteAllIndex(store,indexName,key){const db=await noteDb();return new Promise((res,rej)=>{const st=db.transaction(store,'readonly').objectStore(store),idx=st.index(indexName),r=idx.getAll(key instanceof IDBKeyRange?key:IDBKeyRange.only(key));r.onsuccess=()=>res(r.result||[]);r.onerror=()=>rej(r.error)})}
function pageKey(course,date,pageId){return `${course}::${date}::${pageId}`}
function makePage(course=drawCourse,date=drawDate,index=0,{dirty=false}={}){const id=`p${Date.now().toString(36)}${Math.random().toString(36).slice(2,7)}`;return{schema:3,notebookKind:activePage?.courseKey===course?activePage.notebookKind:undefined,key:pageKey(course,date,id),courseKey:course,dateKey:date,pageId:id,order:index,paper:activePage?.courseKey===course?(activePage.paper||'ruled'):'ruled',notebookTitle:activePage?.courseKey===course?activePage.notebookTitle||'':'',notebookSubject:activePage?.courseKey===course?activePage.notebookSubject||'':'',notebookFolder:activePage?.courseKey===course?activePage.notebookFolder||'':'',notebookCover:activePage?.courseKey===course?activePage.notebookCover||'#5266b4':'#5266b4',notebookPinned:activePage?.courseKey===course?!!activePage.notebookPinned:false,notebookOrder:activePage?.courseKey===course?activePage.notebookOrder??null:null,width:CANVAS_W,height:CANVAS_H,strokes:[],images:[],attachments:[],rev:0,cloudRev:0,dirty:!!dirty,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()}}
async function pagesFor(course,date){return (await noteAllIndex('pages','courseDate',[course,date])).filter(p=>!p.pageDeletedAt).sort((a,b)=>(Number(a.order)||0)-(Number(b.order)||0)||String(a.createdAt).localeCompare(String(b.createdAt)))}
function pageHasContent(p){return !!((p?.strokes||[]).length||(p?.images||[]).length||(p?.attachments||[]).length||Number(p?._strokeCount)>0||Number(p?._itemCount)>0||Number(p?.rev)>0||p?.conflictCopy)}
function compactPageMemory(p){if(!p)return p;const n=(p.strokes||[]).length,m=(p.images||[]).length+(p.attachments||[]).length;return{...p,strokes:[],images:p.images||[],attachments:p.attachments||[],_unloaded:true,_strokeCount:n,_itemCount:m}}
async function ensurePages({preserveEditing=false}={}){
  const epoch=noteInputEpoch,context=`${drawCourse}::${drawDate}`;
  let full=await pagesFor(drawCourse,drawDate);
  if(preserveEditing&&(notesBusyWriting()||activePageChanged||epoch!==noteInputEpoch||context!==`${drawCourse}::${drawDate}`))return false;
  if(!full.length){const p=makePage(drawCourse,drawDate,0,{dirty:false});await notePut('pages',p);full=[p]}
  activePageIndex=Math.max(0,Math.min(activePageIndex,full.length-1));activePage=structuredClone(full[activePageIndex]);
  drawPages=full.map((p,i)=>i===activePageIndex?structuredClone(p):compactPageMemory(p));
  activePageChanged=false;undoStack=[];redoStack=[];
  renderInfiniteNotebook();
}
function noteStatus(text,kind=''){const el=$('#drawingSaveState');if(el){el.textContent=text;el.className=`save-state ${kind}`.trim()}}
function notePressure(e,fallback=.5){const p=Number(e.pressure);return e.pointerType==='pen'&&Number.isFinite(p)&&p>0?Math.max(.05,Math.min(1,p)):fallback}
function canvasPoint(e,c,rect){const r=rect||c.getBoundingClientRect();return{x:(e.clientX-r.left)*c.width/r.width,y:(e.clientY-r.top)*c.height/r.height,p:notePressure(e)}}
function renderPaper(ctx,style){ctx.save();ctx.globalCompositeOperation='source-over';ctx.globalAlpha=1;ctx.fillStyle=reviewSubjectParam?'#fff9ea':'#faf9f4';ctx.fillRect(0,0,CANVAS_W,CANVAS_H);ctx.strokeStyle='#dfe4e9';ctx.lineWidth=1;if(style==='grid'){for(let x=0;x<CANVAS_W;x+=54){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,CANVAS_H);ctx.stroke()}for(let y=0;y<CANVAS_H;y+=54){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(CANVAS_W,y);ctx.stroke()}}if(style==='dots'){ctx.fillStyle='#bac2cb';for(let x=54;x<CANVAS_W;x+=54)for(let y=54;y<CANVAS_H;y+=54){ctx.beginPath();ctx.arc(x,y,1.8,0,Math.PI*2);ctx.fill()}}if(style==='ruled'){for(let y=120;y<CANVAS_H;y+=54){ctx.beginPath();ctx.moveTo(80,y);ctx.lineTo(CANVAS_W-60,y);ctx.stroke()}ctx.strokeStyle='#efc7c7';ctx.beginPath();ctx.moveTo(125,0);ctx.lineTo(125,CANVAS_H);ctx.stroke()}ctx.restore()}
let markerScratchCanvas=null;
function drawMarkerLayer(ctx,strokes){const groups=new Map();for(const s of strokes||[])if(s.tool==='highlighter'){const color=s.color||'#ffe45e';if(!groups.has(color))groups.set(color,[]);groups.get(color).push(s)}for(const [color,rows] of groups){const layer=markerScratchCanvas||(markerScratchCanvas=document.createElement('canvas'));if(layer.width!==ctx.canvas.width)layer.width=ctx.canvas.width;if(layer.height!==ctx.canvas.height)layer.height=ctx.canvas.height;const ink=layer.getContext('2d');ink.clearRect(0,0,layer.width,layer.height);ink.strokeStyle=color;ink.fillStyle=color;ink.lineCap='butt';ink.lineJoin='round';for(const s of rows){const pts=s.points||[];if(!pts.length)continue;ink.lineWidth=(Number(s.width)||12)*3;if(pts.length===1){ink.fillRect(pts[0].x-ink.lineWidth/2,pts[0].y-ink.lineWidth/2,ink.lineWidth,ink.lineWidth);continue}ink.beginPath();ink.moveTo(pts[0].x,pts[0].y);for(let i=1;i<pts.length;i++)ink.lineTo(pts[i].x,pts[i].y);ink.stroke()}ctx.save();ctx.globalAlpha=.3;ctx.globalCompositeOperation='multiply';ctx.drawImage(layer,0,0);ctx.restore()}}
function drawStroke(ctx,s,{from=1,to=Infinity,finish=true}={}){
  const pts=s.points||[];if(!pts.length)return;
  if(s.tool==='highlighter'){ctx.save();ctx.globalCompositeOperation='multiply';ctx.globalAlpha=.3;ctx.strokeStyle=s.color||'#ffe45e';ctx.fillStyle=s.color||'#ffe45e';ctx.lineWidth=(Number(s.width)||12)*3;ctx.lineCap='butt';ctx.lineJoin='round';ctx.beginPath();if(pts.length===1){ctx.fillRect(pts[0].x-ctx.lineWidth/2,pts[0].y-ctx.lineWidth/2,ctx.lineWidth,ctx.lineWidth)}else{ctx.moveTo(pts[0].x,pts[0].y);for(let i=1;i<pts.length;i++)ctx.lineTo(pts[i].x,pts[i].y);ctx.stroke()}ctx.restore();return}
  ctx.save();ctx.lineCap='round';ctx.lineJoin='round';ctx.strokeStyle=s.color||'#11151d';ctx.globalAlpha=s.tool==='highlighter'?.24:s.tool==='pencil'?.74:1;ctx.globalCompositeOperation='source-over';
  const base=(Number(s.width)||4)*(s.tool==='highlighter'?3:s.tool==='pencil'?.82:1);
  const pressureWidth=p=>base*(s.tool==='highlighter'||s.penStyle==='ball'?1:s.penStyle==='brush'?Math.max(.3,Math.min(2.3,.2+(Number(p)||.5)*2.1)):Math.max(.58,Math.min(1.55,.52+(Number(p)||.5)*.95)));
  if(pts.length===1||s.curve==='midpoint'&&to===Infinity){ctx.fillStyle=s.color||'#11151d';ctx.globalAlpha=s.tool==='highlighter'?.24:s.tool==='pencil'?.74:1;ctx.beginPath();ctx.arc(pts[0].x,pts[0].y,pressureWidth(pts[0].p)/2,0,Math.PI*2);ctx.fill();if(pts.length===1){ctx.restore();return}}
  if(s.curve==='midpoint'){
    const end=Math.min(pts.length-1,to);
    for(let i=from;i<=end;i++){
      const a=pts[i-1],b=pts[i],prev=pts[i-2]||a;
      ctx.lineWidth=pressureWidth(a.p);ctx.beginPath();
      ctx.moveTo((prev.x+a.x)/2,(prev.y+a.y)/2);
      ctx.quadraticCurveTo(a.x,a.y,(a.x+b.x)/2,(a.y+b.y)/2);ctx.stroke();
    }
    if(finish&&end===pts.length-1){
      const a=pts[end-1],b=pts[end];ctx.lineWidth=pressureWidth(b.p);
      ctx.beginPath();ctx.moveTo((a.x+b.x)/2,(a.y+b.y)/2);ctx.lineTo(b.x,b.y);ctx.stroke();
    }
    ctx.restore();return;
  }
  for(let i=Math.max(1,from);i<pts.length&&i<=to;i++){
    const a=pts[i-1],b=pts[i],before=pts[Math.max(0,i-2)],after=pts[Math.min(pts.length-1,i+1)],pressure=((Number(a.p)||.5)+(Number(b.p)||.5))/2;
    ctx.lineWidth=pressureWidth(pressure);ctx.beginPath();ctx.moveTo(a.x,a.y);if(['line','rectangle','ellipse'].includes(s.tool))ctx.lineTo(b.x,b.y);else ctx.bezierCurveTo(a.x+(b.x-before.x)/6,a.y+(b.y-before.y)/6,b.x-(after.x-a.x)/6,b.y-(after.y-a.y)/6,b.x,b.y);ctx.stroke();
  }
  ctx.restore()
}
function cacheAssetBitmap(id,bitmap){if(assetBitmapCache.has(id)){const old=assetBitmapCache.get(id);if(old!==bitmap&&old?.close)try{old.close()}catch(_){}const oi=assetBitmapOrder.indexOf(id);if(oi>=0)assetBitmapOrder.splice(oi,1)}assetBitmapCache.set(id,bitmap);assetBitmapOrder.push(id);while(assetBitmapOrder.length>14){const drop=assetBitmapOrder.shift(),old=assetBitmapCache.get(drop);assetBitmapCache.delete(drop);if(old?.close)try{old.close()}catch(_){}}}
async function assetRenderable(id){if(assetDecodePromises.has(id))return assetDecodePromises.get(id);const task=assetRenderableUncached(id);assetDecodePromises.set(id,task);try{return await task}finally{assetDecodePromises.delete(id)}}
async function assetRenderableUncached(id){if(!id)return null;if(assetBitmapCache.has(id))return assetBitmapCache.get(id);if(assetLoadPending.has(id))return null;assetLoadPending.add(id);try{const a=await noteGet('assets',id);if(!a?.blob)return null;let bmp=null;if('createImageBitmap'in window){try{bmp=await createImageBitmap(a.blob)}catch(_){}}if(!bmp){bmp=await new Promise((res,rej)=>{const img=new Image(),url=URL.createObjectURL(a.blob);img.onload=()=>{URL.revokeObjectURL(url);res(img)};img.onerror=()=>{URL.revokeObjectURL(url);rej(new Error('Image decode failed'))};img.src=url})}cacheAssetBitmap(id,bmp);return bmp}finally{assetLoadPending.delete(id)}}
function pageItems(page){return [...(page?.images||[]).map(x=>({...x,kind:'image'})),...(page?.attachments||[]).map(x=>({...x,kind:x.kind||'file'}))].sort((a,b)=>(Number(a.z)||0)-(Number(b.z)||0))}
function drawAttachmentCard(ctx,it){if(it.kind==='text'){ctx.save();const cx=it.x+it.w/2,cy=it.y+it.h/2;ctx.translate(cx,cy);ctx.rotate((Number(it.rotation)||0)*Math.PI/180);ctx.translate(-cx,-cy);ctx.fillStyle=it.color||'#11151d';ctx.font=`${it.fontSize||38}px system-ui`;String(it.text||it.name||'').split('\n').forEach((line,i)=>ctx.fillText(line,it.x,it.y+(i+1)*(it.fontSize||38)*1.3,Math.max(20,it.w||800)));ctx.restore();return}const {x,y,w,h}=noteItemBox(it);ctx.save();ctx.fillStyle='#ffffff';ctx.strokeStyle='#d6d9df';ctx.lineWidth=3;ctx.beginPath();if(ctx.roundRect)ctx.roundRect(x,y,w,h,24);else ctx.rect(x,y,w,h);ctx.fill();ctx.stroke();ctx.fillStyle='#272b34';ctx.font='700 48px system-ui';ctx.fillText(it.type==='application/pdf'?'PDF':'FILE',x+34,y+68);ctx.fillStyle='#575d69';ctx.font='34px system-ui';const name=String(it.name||'Attachment');ctx.fillText(name.length>30?name.slice(0,29)+'…':name,x+34,y+122);ctx.restore()}
function drawItemSelection(ctx,it){
  if(!it||it.locked||it.id!==selectedItemId||selectedItemIds.size||selectedStrokeIds.size)return;
  const {x,y,w,h,angle}=noteItemBox(it);
  ctx.save();ctx.translate(x+w/2,y+h/2);ctx.rotate(angle);
  ctx.strokeStyle='#596cff';ctx.lineWidth=5;ctx.setLineDash([14,10]);ctx.strokeRect(-w/2,-h/2,w,h);ctx.setLineDash([]);
  ctx.fillStyle='#596cff';for(const hx of [-w/2,w/2])for(const hy of [-h/2,h/2]){
    ctx.beginPath();ctx.arc(hx,hy,18,0,Math.PI*2);ctx.fill();
  }
  ctx.restore();
}
const assetRepaintCanvases=new Set();
let assetRepaintTimer=0;
function queueAssetRepaint(canvas){
  if(!canvas.isConnected)return;
  assetRepaintCanvases.add(canvas);
  if(assetRepaintTimer)return;
  const paint=()=>{
    if(drawing||Date.now()-lastNoteInputAt<250){assetRepaintTimer=setTimeout(paint,250);return}
    assetRepaintTimer=0;
    for(const c of assetRepaintCanvases){
      if(!c.isConnected)continue;
      const key=c.dataset.pageKey,page=activePage?.key===key?activePage:pageByKey(key)?.page;
      if(page)drawPageToCanvas(page,c,{requestAssets:false});
    }
    assetRepaintCanvases.clear();
  };
  assetRepaintTimer=setTimeout(paint,0);
}
function requestAssetRerender(page,c){
  for(const it of page?.images||[]){
    if(!it.assetId||assetBitmapCache.has(it.assetId)||assetLoadPending.has(it.assetId))continue;
    assetRenderable(it.assetId).then(()=>queueAssetRepaint(c)).catch(e=>log('note-image-render-error',{assetId:it.assetId,error:String(e)}));
  }
}
function drawPageToCanvas(page,c,{exporting=false,requestAssets=true,transparent=false,selection=!exporting}={}){if(!page||!c)return;const ctx=c.getContext('2d');if(transparent)ctx.clearRect(0,0,c.width,c.height);else renderPaper(ctx,page.paper||'ruled');for(const it of pageItems(page)){if(it.kind==='image'){const bmp=assetBitmapCache.get(it.assetId);if(bmp){ctx.save();const x=Number(it.x)||0,y=Number(it.y)||0,w=Math.max(20,Number(it.w)||500),h=Math.max(20,Number(it.h)||350),r=Number(it.rotation)||0;ctx.translate(x+w/2,y+h/2);ctx.rotate(r*Math.PI/180);ctx.globalAlpha=Number.isFinite(Number(it.opacity))?Number(it.opacity):1;ctx.drawImage(bmp,-w/2,-h/2,w,h);ctx.restore()}}else drawAttachmentCard(ctx,it)}drawMarkerLayer(ctx,page.strokes);for(const st of (page.strokes||[]).filter(s=>s.tool!=='highlighter'))drawStroke(ctx,st);if(selection&&page.key===activePage?.key){drawInkSelection(ctx);drawItemSelection(ctx,findActiveItem())}if(!exporting){liveNotes?.redraw(c);if(requestAssets)requestAssetRerender(page,c);if(noteZoomPreview)paintNoteZoomPreview()}}
function pageByKey(key){const i=drawPages.findIndex(p=>p.key===key);return i>=0?{page:drawPages[i],index:i}:null}
function setActivePageByKey(key){const hit=pageByKey(key);if(!hit||hit.page._unloaded)return false;if(activePageChanged)saveActiveDrawing({checkpoint:true}).catch(()=>{});activePageIndex=hit.index;activePage=structuredClone(hit.page);activePage.strokes=Array.isArray(activePage.strokes)?activePage.strokes:[];activePage.images=Array.isArray(activePage.images)?activePage.images:[];activePage.attachments=Array.isArray(activePage.attachments)?activePage.attachments:[];activePageChanged=false;selectedItemId='';selectedStrokeIds.clear();selectedItemIds.clear();itemGesture=null;undoStack=[];redoStack=[];const ps=$('#paperStyle');if(ps)ps.value=activePage.paper||'ruled';updateItemTools();return true}
function renderDrawing(){for(const c of $$('#infinitePaper canvas[data-page-key]')){const hit=pageByKey(c.dataset.pageKey);if(hit)drawPageToCanvas(hit.index===activePageIndex&&activePage?.key===hit.page.key?activePage:hit.page,c)}}
function pageUndoState(fast=false){return{strokes:fast?(activePage?.strokes||[]).slice():structuredClone(activePage?.strokes||[]),images:structuredClone(activePage?.images||[]),attachments:structuredClone(activePage?.attachments||[])}}
function applyUndoState(v){if(!activePage)return;activePage.strokes=structuredClone(Array.isArray(v)?v:(v?.strokes||[]));activePage.images=structuredClone(v?.images||[]);activePage.attachments=structuredClone(v?.attachments||[])}
function pushUndo(snapshot){undoStack.push(snapshot||pageUndoState());if(undoStack.length>60)undoStack.shift();redoStack=[]}
function pointSegDist(p,a,b){const dx=b.x-a.x,dy=b.y-a.y;if(!dx&&!dy)return Math.hypot(p.x-a.x,p.y-a.y);const t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy)));return Math.hypot(p.x-(a.x+t*dx),p.y-(a.y+t*dy))}
function strokeHit(s,p,r){const pts=s.points||[];for(let i=0;i<pts.length;i++){if(Math.hypot(p.x-pts[i].x,p.y-pts[i].y)<=r)return true;if(i&&pointSegDist(p,pts[i-1],pts[i])<=r)return true}return false}
function activeCanvas(){if(!activePage)return null;return [...document.querySelectorAll('#infinitePaper canvas[data-page-key]')].find(c=>c.dataset.pageKey===activePage.key)||null}
function eraseAt(p){if(!activePage)return false;const mode=$('#eraserMode')?.value||'stroke',result=WarriorNotebookCore.erase(activePage.strokes,p,22+drawWidth*2,{mode:mode==='highlighter'?'precision':mode,highlighterOnly:mode==='highlighter'});if(result.changed){activePage.strokes=result.strokes;activePageChanged=true;queueEraserPaint()}return result.changed}
let eraserPaintFrame=0,eraserPaintPage=null;
function queueEraserPaint(){
  eraserPaintPage=activePage;
  if(!eraserPaintFrame)eraserPaintFrame=requestAnimationFrame(flushEraserPaint);
}
function flushEraserPaint(){
  if(eraserPaintFrame)cancelAnimationFrame(eraserPaintFrame);
  eraserPaintFrame=0;
  const page=eraserPaintPage;eraserPaintPage=null;
  if(page&&page===activePage)drawPageToCanvas(page,activeCanvas());
}
async function checkpointPage(page){
  if(!page||!pageHasContent(page))return;
  const at=Date.now(),id=`${page.key}::r${page.rev}::${at}`,db=await noteDb();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('revisions','readwrite'),store=tx.objectStore('revisions');
    store.put({id,pageKey:page.key,at,page});
    const keys=store.index('pageKey').getAllKeys(page.key);
    keys.onsuccess=()=>{
      const newestFirst=(a,b)=>Number(b.slice(b.lastIndexOf('::')+2))-Number(a.slice(a.lastIndexOf('::')+2));
      for(const old of keys.result.sort(newestFirst).slice(30))store.delete(old);
    };
    tx.oncomplete=()=>resolve();
    tx.onabort=()=>reject(tx.error||new Error('Local checkpoint transaction aborted'));
  });
}
async function saveActiveDrawing({checkpoint=false,cloud=true}={}){
  if(!activePage||!activePageChanged)return false;
  activePage.rev=(Number(activePage.rev)||0)+1;activePage.dirty=true;activePage.updatedAt=new Date().toISOString();const snapshot=structuredClone(activePage);drawPages[activePageIndex]=snapshot;activePageChanged=false;
  journalDrawing(snapshot);
  const task=noteSaveQueue.catch(()=>{}).then(async()=>{await notePut('pages',snapshot);const t=Date.now();if(checkpoint||t-lastCheckpointAt>15000){lastCheckpointAt=t;await checkpointPage(snapshot)}await mirrorNoteToDisk(snapshot);clearDrawingJournal(snapshot);const live=loadJson(LIVE_INK_KEY,null);if(live?.pageKey===snapshot.key&&snapshot.strokes.some(st=>st.id===live.stroke?.id&&(st.points||[]).length>=(live.stroke.points||[]).length))localStorage.removeItem(LIVE_INK_KEY);});
  noteSaveQueue=task;try{await task}catch(e){if(activePage?.key===snapshot.key)activePageChanged=true;noteStatus('Local save failed · export a backup now','error');throw e}
  noteStatus('Saved locally · OneDrive pending','dirty');if(cloud)scheduleNoteCloud(1800);return true
}
function scheduleNoteCloud(ms=4500){clearTimeout(noteCloudTimer);noteCloudTimer=setTimeout(()=>flushDrawingCloud().catch(e=>{log('note-cloud-error',{error:String(e)});noteStatus('Saved locally · cloud pending','dirty')}),ms)}
function segmentHtml(p,i){return `<section class="paper-segment${p.conflictCopy?' conflict':''}" data-page-key="${esc(p.key)}" data-page-index="${i}"><div class="paper-segment-shell" data-canvas-host="${esc(p.key)}"><div class="paper-loading">${pageHasContent(p)?'Loading note…':'Keep scrolling to continue…'}</div></div></section>`}
async function mountSegment(el){
  if(!el||el.querySelector('canvas'))return;const key=el.dataset.pageKey,hit=pageByKey(key);if(!hit)return;const host=el.querySelector('[data-canvas-host]');if(!host)return;
  let page=hit.page;if(page._unloaded){const fresh=await noteGet('pages',key);if(!fresh||!el.isConnected||pageByKey(key)?.index!==hit.index)return;page=fresh;drawPages[hit.index]=fresh}
  if(!el.isConnected||host.querySelector('canvas')||pageByKey(key)?.index!==hit.index)return;
  const c=document.createElement('canvas');c.width=Number(page.width)||CANVAS_W;c.height=Number(page.height)||CANVAS_H;c.dataset.pageKey=key;c.className=[fingerDraw&&['pen','pencil','highlighter','eraser'].includes(drawTool)?'finger-draw':'',drawTool==='select'?'select-mode':'',drawTool==='hand'?'hand-mode':''].filter(Boolean).join(' ');host.replaceChildren(c);drawPageToCanvas(activePage?.key===key?activePage:page,c);bindCanvas(c);
}
function unmountSegment(el){if(!el||drawing&&activePage?.key===el.dataset.pageKey)return;const c=el.querySelector('canvas');if(!c)return;const key=el.dataset.pageKey,hit=pageByKey(key);if(hit&&activePage?.key!==key&&!hit.page._unloaded)drawPages[hit.index]=compactPageMemory(hit.page);const host=el.querySelector('[data-canvas-host]');if(host)host.innerHTML='<div class="paper-loading">Scroll to load…</div>'}
function observeSegments(){
  segmentObserver?.disconnect();const root=$('#drawingViewport');if(!root||!('IntersectionObserver'in window)){for(const el of $$('.paper-segment'))mountSegment(el).catch(()=>{});return}
  segmentObserver=new IntersectionObserver(entries=>{for(const en of entries){if(en.isIntersecting)mountSegment(en.target).catch(e=>log('note-segment-load-error',{error:String(e)}));else if(Math.abs(en.boundingClientRect.top)>root.clientHeight*3)unmountSegment(en.target)}},{root,rootMargin:'1200px 0px 1200px 0px',threshold:0});
  for(const el of $$('.paper-segment'))segmentObserver.observe(el);
}
function renderInfiniteNotebook({preserveScroll=true}={}){
  const paper=$('#infinitePaper'),vp=$('#drawingViewport');if(!paper||!vp)return;const scroll=preserveScroll?vp.scrollTop:0;
  paper.innerHTML=drawPages.map(segmentHtml).join('');applyNotebookWidth();observeSegments();vp.scrollTop=scroll;const ps=$('#paperStyle');if(ps&&activePage)ps.value=activePage.paper||'ruled';
}
async function appendBlankSegment(){
  if(segmentGrowBusy)return null;segmentGrowBusy=true;
  try{
    const order=drawPages.length?Math.max(...drawPages.map(p=>Number(p.order)||0))+1:0,p=makePage(drawCourse,drawDate,order,{dirty:false});
    await notePut('pages',p);drawPages.push(p);
    const paper=$('#infinitePaper');if(paper){paper.insertAdjacentHTML('beforeend',segmentHtml(p,drawPages.length-1));const el=paper.lastElementChild;if(el){if(segmentObserver)segmentObserver.observe(el);else mountSegment(el).catch(()=>{})}}
    return p;
  }finally{segmentGrowBusy=false}
}
async function maybeGrowInfinitePaper(){
  const vp=$('#drawingViewport');if(!noteContinuousPaper||noteReadOnly||!$('#notebookPagePanel')?.hidden||!vp||segmentGrowBusy||noteZoomPreview||Date.now()<noteZoomGestureUntil)return;
  // Keep a small paper buffer below the writer without re-rendering the whole notebook.
  if(vp.scrollHeight-vp.scrollTop-vp.clientHeight<1200)await appendBlankSegment();
}
async function switchDrawContext(course,date){if(course!==drawCourse||date!==drawDate)liveNotes?.leave();await finishNoteInteraction();drawCourse=course||'general';drawDate=date||localDateKey(new Date());activePageIndex=0;await ensurePages();loadNoteText();await renderDayChips();renderNotebookContext();await refreshNoteSafety();noteCameraNeedsCenter=true;}
function renderNotebookContext(){const label=activePage?notebookSubject(activePage)+(activePage.notebookFolder?' / '+activePage.notebookFolder:''):'Notebook';$('#notebookContext').textContent=label;const sub=$('#notesAppSubtitle');if(sub)sub.textContent=label;refreshSubjectReview()}
async function renderDayChips(){const pages=drawCourse.startsWith('book-')?drawPages:await noteAllIndex('pages','courseDate',IDBKeyRange.bound([drawCourse],[drawCourse,[]])),daysWithInk=new Set();for(const p of pages){if(pageHasContent(p))daysWithInk.add(p.dateKey)}const keys=[...new Set([drawDate,localDateKey(new Date()),...daysWithInk])].sort().reverse();$('#noteDayChips').innerHTML=keys.map(k=>{const today=k===localDateKey(new Date()),label=today?'Today':fmtDate(`${k}T12:00:00`,{weekday:'short',month:'short',day:'numeric'});return `<button class="note-day-chip ${k===drawDate?'active':''}" data-note-date="${k}">${esc(label)}${daysWithInk.has(k)?'<span class="ink-dot" aria-label="has notes">●</span>':''}</button>`}).join('')}
async function renderNotes(){if(drawing)return;applyNotesScreen();if(notesScreen==='library'){await renderNotebookLibrary();return}const sel=$('#notesCourse'),opts=courseOptions();if(!opts.some(([id])=>id===drawCourse))opts.push([drawCourse,activePage?bookOf(activePage):'General']);const sig=JSON.stringify(opts);if(sel.dataset.signature!==sig){sel.innerHTML=opts.map(([id,n])=>`<option value="${esc(id)}">${esc(n)}</option>`).join('');sel.dataset.signature=sig}sel.value=drawCourse;$('#notesDate').value=drawDate;if(!activePage||activePage.courseKey!==drawCourse||activePage.dateKey!==drawDate)await ensurePages();await renderDayChips();renderNotebookContext();if(!$('#notesText').matches(':focus'))loadNoteText();$('#notesAppTitle').textContent=activePage?.notebookTitle||'Warrior Notes';updateCanvasInputMode();applyNotebookWidth();centerNotebookCamera();if(activePageChanged||activePage&&notePageNeedsBackup(activePage))noteStatus('Saved on this device · backup pending','dirty')}
function loadNoteText(){const k=drawCourse,d=drawDate,book=state.study?.noteBooks?.[k]||{},entry=book[d]||{};$('#notesText').value=drawPages.find(p=>p.typedText!==undefined)?.typedText??entry.text??'';$('#notesState').textContent='Saved on this device'}
function mergeNoteBooks(local,remote){const out=structuredClone(local&&typeof local==='object'?local:{});for(const[course,days]of Object.entries(remote||{})){out[course]=out[course]||{};for(const[day,re]of Object.entries(days||{})){const le=out[course][day];if(!le){out[course][day]=structuredClone(re);continue}const lt=Date.parse(le.updatedAt||0)||0,rt=Date.parse(re.updatedAt||0)||0,newer=rt>lt?re:le,older=rt>lt?le:re,seen=new Map();for(const p of [...(older.pages||[]),...(newer.pages||[])]){const k=typeof p==='string'?`s:${p}`:`o:${JSON.stringify(p)}`;if(!seen.has(k))seen.set(k,structuredClone(p))}out[course][day]={...structuredClone(older),...structuredClone(newer),text:String(newer.text??older.text??''),pages:[...seen.values()],updatedAt:newer.updatedAt||older.updatedAt||null}}}return out}
function saveNote(){const k=drawCourse,d=drawDate;if(!k||!d)return;state.study=state.study||{};state.study.noteBooks=state.study.noteBooks||{};const book={...(state.study.noteBooks[k]||{})},prev=book[d]||{text:'',pages:[]};book[d]={...prev,text:$('#notesText').value,pages:Array.isArray(prev.pages)?prev.pages:[],updatedAt:new Date().toISOString()};state.study.noteBooks[k]=book;markClock('study.noteBooks');saveLocalCloud();$('#notesState').textContent='Saved locally · syncing…';schedulePush(300)}

/* Notes file library. Existing course/day keys and the drawing database stay intact. */
function applyNotesScreen(){const editor=notesScreen==='editor';$('#notesLibrary').hidden=editor;$('#notesEditor').hidden=!editor;$('#noteFileActionsBtn').hidden=!editor;setNoteIcon($('#exitNotesBtn'),'back');$('#exitNotesBtn').setAttribute('aria-label',editor?'Back to notebooks':'Back to Warrior Hub');$('#exitNotesBtn').title=editor?'Back to notebooks':'Back to Warrior Hub';if(!editor){$('#notesAppTitle').textContent='Warrior Notes';$('#notesAppSubtitle').textContent='Your notebooks · available offline'}document.body.classList.toggle('notes-editor-mode',editor&&currentView==='notes');placeNoteConnection()}
function noteGroupKey(p){return `${p.courseKey}::${p.dateKey}`}
function notebookTitle(p){const subject=p.notebookSubject||courseOptions().find(([id])=>id===p.courseKey)?.[1]||p.courseKey;return p.notebookTitle||`${subject} · ${fmtDate(`${p.dateKey}T12:00:00`)}`}
function run(fn){return(...args)=>Promise.resolve().then(()=>fn(...args)).catch(e=>{noteStatus(String(e.message||e),'error');const el=$('#noteActionsStatus');if(el)el.textContent=String(e.message||e)})}
async function notebookGroups(){
  const pages=await noteAll('pages'),groups=new Map();
  for(const p of pages){if(p.pageDeletedAt||(p.notebookKind==='subject-review'||/^(?:subject-review-|review-)/.test(String(p.courseKey||''))))continue;if(!pageHasContent(p)&&!p.notebookTitle&&!p.typedText?.trim())continue;const key=noteGroupKey(p);if(!groups.has(key))groups.set(key,{key,p,pages:[],at:''});const g=groups.get(key);g.pages.push(p);if(String(p.updatedAt)>g.at){g.at=p.updatedAt;g.p=p}}
  for(const [course,days] of Object.entries(state.study?.noteBooks||{}))for(const [date,n] of Object.entries(days||{})){if(/^(?:subject-review-|review-)/.test(course)||!n?.text?.trim())continue;const key=course+'::'+date;if(!groups.has(key)){const p=makePage(course,date,0,{dirty:true});p.typedText=n.text;p.notebookTitle=notebookTitle(p);p.rev=1;await notePut('pages',p);groups.set(key,{key,p,pages:[p],at:n.updatedAt||date})}}
  return [...groups.values()];
}
function notebookSubject(p){
   if(p.notebookSubject)return p.notebookSubject;
   const row=[...(state.courses||[]),...(state.coursesOutsideSchedule||[])].find(c=>String(c.id)===String(p.courseKey));
   return row?.code||row?.name||courseOptions().find(([id])=>id===p.courseKey)?.[1]||(WarriorAssignments.courseKey(p.courseKey)?p.courseKey:'General')
 }
function notebookOrder(a,b){const av=Number.isFinite(a.p.notebookOrder)?a.p.notebookOrder:1e12,bv=Number.isFinite(b.p.notebookOrder)?b.p.notebookOrder:1e12;return av-bv||String(b.at).localeCompare(String(a.at))||a.key.localeCompare(b.key)}
async function renderHomeNotebooks(){const el=$('#homeNotebookGrid');if(!el||notesScreen==='editor'&&currentView==='notes')return;const list=(await notebookGroups()).filter(g=>!g.p.notebookDeletedAt&&bookOf(g.p)!=='Archive').sort(notebookOrder);el.innerHTML=list.length?list.map(g=>`<button type="button" data-home-notebook="${esc(g.key)}"><b>${esc(notebookTitle(g.p))}</b><small>${esc(notebookSubject(g.p))}${g.p.notebookFolder?' · '+esc(g.p.notebookFolder):''}</small></button>`).join(''):'<p>Your saved notebooks will stay here.</p>'}
function notePageHasBackupContent(p){return !!(pageHasContent(p)||p?.notebookTitle||p?.typedText?.trim()||p?.notebookDeletedAt||p?.notebookRestoredAt)}
function notePageNeedsBackup(p){return !!(p?.dirty||notePageHasBackupContent(p)&&(!p.cloudBackedAt||Number(p.cloudRev||0)<Number(p.rev||0)))}
function noteAssetNeedsBackup(a){return !!(a?.dirty||a?.blob&&!a.cloudBackedAt)}
function notebookBackupLabel(pages){const pending=pages.filter(notePageNeedsBackup).length;return pending?`● OneDrive pending · ${pending}/${pages.length} sections`:'✓ OneDrive backed up'}
function courseOptions(){return WarriorAssignments.roster(state.schedule,state.courses,state.scheduleMeta?.term).options}
function bookLabels(){return [...courseOptions().map(x=>x[1]),'General']}
function bookOf(page){
  const name=notebookSubject(page);
  if(!hasNamedSubject(name))return 'General';
  const term=WarriorAssignments.courseTerm(name),scope=WarriorAssignments.roster(state.schedule,state.courses,state.scheduleMeta?.term);
  if(term&&scope.active&&term!==scope.active)return 'Archive';
  const normal=s=>String(s||'').replace(/\s*[-·]?\s*Sec(?:tion)?\.?\s*\d+\s*$/i,'').toLowerCase().replace(/[^a-z0-9]/g,'');
  const course=(state.courses||[]).find(c=>normal(c.name)===normal(name)||normal(c.code)===normal(name));
  return scope.options.find(([id,label])=>subjectIdentity(label)===subjectIdentity(name)||String(course?.id)===id||normal(label.split(' · ').pop())===normal(name))?.[1]||'Archive';
}
let openedBook='',libraryEpoch=0,libraryRows=null;
function bookIcon(code){
 const path=code.startsWith('MAT')?'M5 23h22M9 27V5m-4 5q8 25 20-4m-4 0h4v4':
 code.startsWith('CHM')?'M12 5h8m-6 0v9L6 25q-1 2 2 2h16q3 0 2-2l-8-11V5M11 19h10m-7 4h.5m4-2h.5':
 code.startsWith('BE')?'M11 9l-7 7 7 7m10-14 7 7-7 7M19 5l-6 22':
 'M16 9Q11 5 4 7v17q6-2 12 2 6-4 12-2V7q-7-2-12 2v17';
 return '<svg aria-hidden="true" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"><path d="'+path+'"/></svg>';
}
function bookCover(name,groups){
 const [code,title]=name.split(' · '),cover=groups[0]?.p.notebookCover;
 const hue=/^#[0-9a-f]{6}$/i.test(cover||'')?cover:defaultSubjectColor(name);
 return `<button type="button" class="shelf-book" data-open-book="${esc(name)}" style="--cloth:${hue}">
   <span class="book-leaves"></span><span class="turn-page"></span>
   <span class="book-cloth"><span class="gilt">${bookIcon(code)}<strong>${esc(code)}</strong><span>${esc(title||'Personal notes')}</span><small>${groups.length} ${groups.length===1?'note':'notes'}</small></span></span>
 </button>`;
}
function bindBooks(){
 $('#notebookGrid').addEventListener('click',run(async e=>{
   const b=e.target.closest('[data-open-book]');if(!b||b.disabled)return;
   const label=b.dataset.openBook;
   b.disabled=true;b.classList.add('opening');
   await Promise.allSettled(b.getAnimations({subtree:true}).map(a=>a.finished));
   if(notesScreen!=='library'||showNotebookTrash||openedBook)return;
   openedBook=label;await refilterLibrary();$('#backToShelf').focus({preventScroll:true});
 }));
 $('#backToShelf').onclick=run(async()=>{openedBook='';$('#notebookSearch').value='';$('#notebookFolderFilter').value='';await refilterLibrary()});
 $('#archiveBooks').onclick=run(async()=>{openedBook='Archive';$('#notebookSearch').value='';$('#notebookFolderFilter').value='';await refilterLibrary()});
}
function refilterLibrary(){return renderNotebookLibrary(true)}
async function renderNotebookLibrary(reuse=false){
 const epoch=++libraryEpoch;
 const groups=reuse===true&&libraryRows?libraryRows:await notebookGroups();
 if(epoch!==libraryEpoch||notesScreen!=='library')return;
 // Only file metadata belongs on the shelf. Never retain a second copy of the ink.
 libraryRows=groups.map(({key,p,pages,at})=>({key,p:compactPageMemory(p),at,
   pages:pages.map(page=>({dirty:notePageNeedsBackup(page)}))}));

 const grid=$('#notebookGrid'),labels=bookLabels(),books=new Map([...labels,'Archive'].map(n=>[n,[]]));
 const sort=$('#notebookSort').value,q=$('#notebookSearch').value.trim().toLowerCase();
 const cmp=(a,b)=>String(a||'').localeCompare(String(b||''),undefined,{numeric:true,sensitivity:'base'});
 const byDate=(a,b)=>String(b.at).localeCompare(String(a.at));
 const trash=showNotebookTrash;
 const list=groups.filter(g=>Boolean(g.p.notebookDeletedAt)===trash);
 const folderFilter=$('#notebookFolderFilter'),folderValue=folderFilter.value;
 if(openedBook&&!books.has(openedBook))openedBook='';
 const names=new Map(list.map(g=>[g,bookOf(g.p)]));
 const folders=[...new Set(list.filter(g=>!openedBook?names.get(g)!=='Archive':names.get(g)===openedBook).map(g=>g.p.notebookFolder).filter(Boolean))].sort(cmp);
 folderFilter.replaceChildren(new Option('All folders',''),...folders.map(n=>new Option(n,n)));
 folderFilter.value=folders.includes(folderValue)?folderValue:'';
 folderFilter.hidden=!folders.length;
 for(const g of list.sort(byDate)){
   const book=names.get(g);
   if(notebookFavoritesOnly&&!g.p.notebookPinned||folderFilter.value&&folderFilter.value!==g.p.notebookFolder)continue;
   if(q&&![book,notebookTitle(g.p),g.p.notebookFolder].join(' ').toLowerCase().includes(q))continue;
   books.get(book).push(g);
 }
 // A standalone installation without a synced timetable has just one personal book.
 const standalone=labels.length===1&&![...names.values()].includes('Archive');
 const shelf=!trash&&!openedBook&&!standalone;
 $('#backToShelf').hidden=!openedBook||trash||standalone;
 $('#archiveBooks').hidden=!shelf||![...names.values()].includes('Archive');
 $('#notebookListBtn').hidden=shelf;
 $('#libraryTitle').textContent=trash?'Trash':openedBook||(standalone?'General':'Bookshelf');
 $('#libraryInfo').textContent=shelf?'Open a book to see your notes.':openedBook==='Archive'?'Notes outside your current schedule.':'';
 $('#notebookSort').hidden=shelf;
 $('#shelfSort').hidden=!shelf;
 grid.classList.toggle('book-shelf',shelf);
 grid.classList.toggle('notebook-list',!shelf&&$('#notebookListBtn').getAttribute('aria-pressed')==='true');
 if(shelf){
   const order=$('#shelfSort').value;
   const shown=labels.filter(n=>books.get(n).length||!q&&!notebookFavoritesOnly&&!folderFilter.value);
   shown.sort((a,b)=>{
     const A=books.get(a),B=books.get(b);
     if(order==='count')return B.length-A.length||cmp(a,b);
     if(order==='recent')return cmp(B[0]?.at,A[0]?.at)||cmp(a,b);
     return order==='reverse'?cmp(b,a):cmp(a,b);
   });
   grid.innerHTML=shown.map(n=>bookCover(n,books.get(n))).join('')||'<p>No matching notes.</p>';
 }else{
   const visible=trash?[...books.values()].flat():books.get(openedBook||'General');
   const subjectColors=new Map();
   for(const g of visible){const key=subjectIdentity(notebookSubject(g.p));if(!subjectColors.has(key))subjectColors.set(key,/^#[0-9a-f]{6}$/i.test(g.p.notebookCover||'')?g.p.notebookCover:defaultSubjectColor(notebookSubject(g.p)))}
   visible.sort((a,b)=>sort==='folder'?cmp(a.p.notebookFolder,b.p.notebookFolder)||byDate(a,b):sort==='title'?cmp(notebookTitle(a.p),notebookTitle(b.p)):sort==='reverse'?cmp(notebookTitle(b.p),notebookTitle(a.p)):sort==='recent'?byDate(a,b):sort==='oldest'?byDate(b,a):sort==='pages'?b.pages.length-a.pages.length||byDate(a,b):notebookOrder(a,b));
     $('#notebookGrid').innerHTML=visible.length?visible.map((g,i)=>`<div class="notebook-entry" draggable="${!showNotebookTrash}" data-notebook-entry="${esc(g.key)}"><button type="button" class="notebook-file" data-notebook-key="${esc(g.key)}"><span class="notebook-cover" style="--cover:${hasNamedSubject(notebookSubject(g.p))?subjectColors.get(subjectIdentity(notebookSubject(g.p))):/^#[0-9a-f]{6}$/i.test(g.p.notebookCover||'')?g.p.notebookCover:['#5266b4','#50786a','#976559','#82709b'][i%4]}"><span>✎</span><small>${esc(g.p.paper||'ruled')}</small></span><b>${esc(notebookTitle(g.p))}</b><span class="notebook-subject">${esc(notebookSubject(g.p))}${g.p.notebookFolder?' / '+esc(g.p.notebookFolder):''}</span><small>${g.pages.length} sections · saved permanently</small><span class="notebook-backup ${g.pages.some(notePageNeedsBackup)?'pending':''}">${notebookBackupLabel(g.pages)}</span></button><button type="button" class="notebook-favorite" data-note-favorite="${esc(g.key)}" aria-label="${g.p.notebookPinned?'Remove from':'Add to'} favorites" aria-pressed="${!!g.p.notebookPinned}">${g.p.notebookPinned?'★':'☆'}</button><button type="button" class="notebook-options" data-notebook-options="${esc(g.key)}" aria-label="Options for ${esc(notebookTitle(g.p))}">⋯</button>${showNotebookTrash?'':`<div class="notebook-move"><button type="button" data-note-move="up" data-key="${esc(g.key)}" aria-label="Move notebook earlier">←</button><button type="button" data-note-move="down" data-key="${esc(g.key)}" aria-label="Move notebook later">→</button></div>`}</div>`).join(''):'<div class="notes-library-empty"><h3>No notes here yet</h3><p>Add a note or clear the filters.</p></div>';
 }
 if(reuse!==true&&!notesBusyWriting()&&notesScreen==='library')await refreshNoteSafety();
 if(currentView==='today')await renderHomeNotebooks()
}
async function showManageNotebook(){
 await finishNoteInteraction();const pages=await actionPages(),p=pages[0];if(!p)return;
 const select=$('#manageNotebookSubject'),name=bookOf(p);
 select.replaceChildren(...bookLabels().map(n=>new Option(n,n)));
 if(name==='Archive')select.prepend(new Option('Keep in archive',notebookSubject(p)));
 select.value=name==='Archive'?notebookSubject(p):name;
 $('#manageNotebookFolder').value=p.notebookFolder||'';
 const folders=[...new Set((await notebookGroups()).filter(g=>!g.p.notebookDeletedAt&&bookOf(g.p)!=='Archive').map(g=>g.p.notebookFolder).filter(Boolean))];
 $('#folderChoices').replaceChildren(new Option('Choose existing folder…',''),...folders.map(n=>new Option(n,n)));
 $('#folderChoices').hidden=!folders.length;
 $('#folderChoices').onchange=e=>{$('#manageNotebookFolder').value=e.target.value};
 const picker=$('#manageNotebookCover');
 picker.value=p.notebookCover||defaultSubjectColor(name);
 picker.dataset.edited='';picker.oninput=()=>picker.dataset.edited='yes';
 $('#manageNotebookDialog').hidden=false;$('#noteActionsDialog').hidden=true;await updateSubjectColorInputs()
}
async function saveNotebookOrganization(){const subject=$('#manageNotebookSubject').value.trim(),folder=$('#manageNotebookFolder').value.trim();if(!subject)return;const picker=$('#manageNotebookCover');if(!picker.dataset.edited&&hasNamedSubject(subject))picker.value=await colorForSubject(subject);openedBook=bookLabels().includes(subject)?subject:'Archive';await updateNotebookPages(p=>{p.notebookSubject=subject;p.notebookFolder=folder;p.notebookCover=$('#manageNotebookCover').value;p.notebookTitle=p.notebookTitle||notebookTitle(p)});if(openedBook!=='Archive'&&picker.dataset.edited)await applySubjectColor(subject,$('#manageNotebookCover').value);$('#manageNotebookDialog').hidden=true;renderNotebookContext();await renderHomeNotebooks()}
async function reorderNotebooks(from,to){const list=(await notebookGroups()).filter(g=>!g.p.notebookDeletedAt&&bookOf(g.p)===openedBook).sort(notebookOrder),visible=[...$('#notebookGrid').querySelectorAll('[data-notebook-entry]')].map(e=>e.dataset.notebookEntry);if(visible.length===list.length){const ranks=new Map(visible.map((key,i)=>[key,i]));list.sort((a,b)=>ranks.get(a.key)-ranks.get(b.key))}const a=list.findIndex(g=>g.key===from),b=list.findIndex(g=>g.key===to);if(a<0||b<0||a===b)return;const [g]=list.splice(a,1);list.splice(b,0,g);for(let i=0;i<list.length;i++)for(const p of list[i].pages){p.notebookOrder=i;p.rev=(Number(p.rev)||0)+1;p.updatedAt=new Date().toISOString();p.dirty=true;await notePut('pages',p);await mirrorNoteToDisk(p)}$('#notebookSort').value='manual';saveJson('warriorNotebookSortV1','manual');await renderNotebookLibrary();scheduleNoteCloud(500)}
function bindNotebookOrganization(){
  $('#manageNotebookBtn').addEventListener('click',run(showManageNotebook));$('#manageActiveNotebookBtn').addEventListener('click',()=>{actionNotebookKey=drawCourse+'::'+drawDate;run(showManageNotebook)()});$('#cancelManageNotebookBtn').addEventListener('click',()=>$('#manageNotebookDialog').hidden=true);$('#manageNotebookForm').addEventListener('submit',e=>{e.preventDefault();run(saveNotebookOrganization)()});$('#notebookSort').addEventListener('change',()=>{saveJson('warriorNotebookSortV1',$('#notebookSort').value);run(refilterLibrary)()});$('#notebookSort').value=loadJson('warriorNotebookSortV1','recent');if(!$('#notebookSort').value)$('#notebookSort').value='recent';
  const grid=$('#notebookGrid');let dragged='';grid.addEventListener('dragstart',e=>{dragged=e.target.closest('[data-notebook-entry]')?.dataset.notebookEntry||'';if(dragged)e.dataTransfer.setData('text/plain',dragged)});grid.addEventListener('dragover',e=>{if(e.target.closest('[data-notebook-entry]'))e.preventDefault()});grid.addEventListener('drop',e=>{e.preventDefault();const target=e.target.closest('[data-notebook-entry]')?.dataset.notebookEntry;if(dragged&&target)run(()=>reorderNotebooks(dragged,target))()});grid.addEventListener('click',async e=>{const b=e.target.closest('[data-note-move]');if(!b)return;e.stopPropagation();const entries=[...grid.querySelectorAll('[data-notebook-entry]')],i=entries.findIndex(e=>e.dataset.notebookEntry===b.dataset.key),target=entries[i+(b.dataset.noteMove==='up'?-1:1)];if(target)await reorderNotebooks(b.dataset.key,target.dataset.notebookEntry)});
  $('#openHomeNotebooksBtn')?.addEventListener('click',()=>setView('notes'));$('#homeNotebookGrid')?.addEventListener('click',e=>{const b=e.target.closest('[data-home-notebook]');if(b){setView('notes');openNotebookFile(b.dataset.homeNotebook).catch(err=>noteStatus(String(err),'error'))}});
  $('#exportPdfQuickBtn').addEventListener('click',()=>{actionNotebookKey=drawCourse+'::'+drawDate;run(()=>exportNotebookPDF())()});$('#quickEraserBtn').addEventListener('click',()=>selectNoteTool(drawTool==='eraser'?'pen':'eraser'));
}

async function openNotebookFile(key){libraryRows=null;actionNotebookKey=key;saveJson('warriorLastNotebookV1',key);const split=key.lastIndexOf('::'),vp=$('#drawingViewport');vp.inert=false;vp.setAttribute('aria-busy','true');try{notebookZoom=1;noteCameraNeedsCenter=true;await switchDrawContext(key.slice(0,split),key.slice(split+2));notesScreen='editor';applyNotesScreen();await renderNotes();requestAnimationFrame(()=>{applyNotebookWidth();centerNotebookCamera();maybeGrowInfinitePaper().catch(()=>{})})}finally{vp.inert=false;vp.removeAttribute('aria-busy')}}
async function showNotebookFiles(){liveNotes?.leave();stopNotebookMomentum();await finishNoteInteraction();notesScreen='library';applyNotesScreen();await renderNotebookLibrary()}
async function showNewNotebook(){
 const select=$('#newNotebookSubject');
 select.replaceChildren(new Option('General','general'),...courseOptions().map(([id,name])=>new Option(name,id)));
 select.value=courseOptions().find(([,name])=>name===openedBook)?.[0]||'general';
 $('#newNotebookDialog').hidden=false;$('#newNotebookName').value='';$('#newNotebookName').focus();await updateSubjectColorInputs()
}
async function createNotebookFromForm(){const name=$('#newNotebookName').value.trim();if(!name)return;await finishNoteInteraction();const course=`book-${crypto.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2)}`,date=localDateKey(new Date()),p=makePage(course,date,0,{dirty:true});p.notebookTitle=name;p.notebookSubject=$('#newNotebookSubject').selectedOptions[0]?.textContent||'General';openedBook=p.notebookSubject;p.notebookCover=hasNamedSubject(p.notebookSubject)?await colorForSubject(p.notebookSubject):$('#newNotebookCover').value;p.paper=$('#newNotebookPaper').value;p.rev=1;await notePut('pages',p);await mirrorNoteToDisk(p);$('#newNotebookDialog').hidden=true;scheduleNoteCloud(800);await openNotebookFile(noteGroupKey(p))}
function actionGroup(){const key=actionNotebookKey||`${drawCourse}::${drawDate}`,split=key.lastIndexOf('::');return{key,course:key.slice(0,split),date:key.slice(split+2)}}
async function actionPages(){const g=actionGroup();return pagesFor(g.course,g.date)}
async function showNotebookActions(key){await finishNoteInteraction();actionNotebookKey=key||`${drawCourse}::${drawDate}`;const pages=await actionPages(),p=pages[0];if(!p)return;$('#noteActionsHeading').textContent=notebookTitle(p);$('#noteActionsStatus').textContent='';$('#deleteNotebookBtn').hidden=Boolean(p.notebookDeletedAt);$('#restoreDeletedNotebookBtn').hidden=!p.notebookDeletedAt;$('#editNotebookBtn').hidden=Boolean(p.notebookDeletedAt);$('#restoreNotebookRevisionsBtn').hidden=notesScreen!=='editor';$('#noteActionsDialog').hidden=false;(p.notebookDeletedAt?$('#restoreDeletedNotebookBtn'):$('#editNotebookBtn')).focus()}
async function renameNotebook(){const pages=await actionPages(),name=prompt('Notebook name',notebookTitle(pages[0]))?.trim();if(!name)return;await updateNotebookPages(p=>p.notebookTitle=name.slice(0,100));$('#noteActionsHeading').textContent=name}
async function updateNotebookPages(change){await finishNoteInteraction();const group=actionGroup();for(const p of await actionPages()){await checkpointPage(p);change(p);p.rev=(Number(p.rev)||0)+1;p.dirty=true;p.updatedAt=new Date().toISOString();journalDrawing(p);await notePut('pages',p);await mirrorNoteToDisk(p);clearDrawingJournal(p)}if(notesScreen==='editor'&&group.key===`${drawCourse}::${drawDate}`){await ensurePages();await renderNotes()}else await renderNotebookLibrary();scheduleNoteCloud(500)}
async function trashNotebook(restore=false){await updateNotebookPages(p=>{p.notebookDeletedAt=restore?null:new Date().toISOString();if(restore)p.notebookRestoredAt=new Date().toISOString()});$('#noteActionsDialog').hidden=true;if(notesScreen==='editor')await showNotebookFiles();else await renderNotebookLibrary()}
function bindNotebookFileMenu(){const grid=$('#notebookGrid');let hold=null,start=null,suppressKey='';const cancel=()=>{clearTimeout(hold);hold=null;if(start?.button)start.button.classList.remove('holding');start=null};grid.addEventListener('pointerdown',e=>{if(e.button!==0)return;const button=e.target.closest('[data-notebook-key]');if(!button)return;suppressKey='';cancel();start={x:e.clientX,y:e.clientY,button};button.classList.add('holding');hold=setTimeout(()=>{suppressKey=button.dataset.notebookKey;cancel();showNotebookActions(suppressKey).catch(e=>noteStatus(String(e),'error'))},550)});grid.addEventListener('pointermove',e=>{if(start&&Math.hypot(e.clientX-start.x,e.clientY-start.y)>10)cancel()});for(const type of ['pointerup','pointercancel','lostpointercapture'])grid.addEventListener(type,cancel);grid.addEventListener('contextmenu',e=>{const b=e.target.closest('[data-notebook-key]');if(b){e.preventDefault();cancel();showNotebookActions(b.dataset.notebookKey).catch(e=>noteStatus(String(e),'error'))}});grid.addEventListener('click',e=>{const options=e.target.closest('[data-notebook-options]'),b=e.target.closest('[data-notebook-key]');if(options){showNotebookActions(options.dataset.notebookOptions).catch(e=>noteStatus(String(e),'error'));return}if(!b)return;if(suppressKey===b.dataset.notebookKey){suppressKey='';e.preventDefault();return}suppressKey='';if(showNotebookTrash)showNotebookActions(b.dataset.notebookKey).catch(e=>noteStatus(String(e),'error'));else openNotebookFile(b.dataset.notebookKey).catch(e=>noteStatus(String(e),'error'))});$('#toggleNotebookTrashBtn').addEventListener('click',()=>{showNotebookTrash=!showNotebookTrash;openedBook='';$('#toggleNotebookTrashBtn').textContent=showNotebookTrash?'Notebooks':'Trash';$('#toggleNotebookTrashBtn').setAttribute('aria-pressed',String(showNotebookTrash));renderNotebookLibrary().catch(()=>{})})}
async function refreshNoteSafety(){const pages=await noteAll('pages'),assets=await noteAll('assets'),pendingKeys=new Set(pages.filter(notePageNeedsBackup).map(p=>p.key));if(activePageChanged&&activePage)pendingKeys.add(activePage.key);const pending=pendingKeys.size+assets.filter(noteAssetNeedsBackup).length,written=pages.filter(notePageHasBackupContent);let text=pending?`Saved on this device · ${pending} backup item${pending===1?'':'s'} pending`:(written.length?'Saved on this device + backed up to OneDrive':'No notebook changes to back up');if(activePageChanged)text='Saving your latest changes…';noteStatus(text,pending?'dirty':'');$('#librarySafetyStatus').textContent=text;return pending}
function journalDrawing(page){try{const drafts=loadJson(NOTE_JOURNAL_KEY,{});drafts[page.key]=page;saveJson(NOTE_JOURNAL_KEY,drafts)}catch(e){log('note-journal-error',{error:String(e)})}}
function clearDrawingJournal(page){try{const drafts=loadJson(NOTE_JOURNAL_KEY,{});if(drafts[page.key]&&Number(drafts[page.key].rev)<=Number(page.rev)){delete drafts[page.key];saveJson(NOTE_JOURNAL_KEY,drafts)}}catch(_){} }
async function mirrorNoteToDisk(page){if(!navigator.storage?.getDirectory)return;try{const root=await navigator.storage.getDirectory(),dir=await root.getDirectoryHandle('warrior-notes-recovery',{create:true}),file=await dir.getFileHandle(`${b64Text(page.key)}.json`,{create:true}),writer=await file.createWritable();await writer.write(JSON.stringify(page));await writer.close()}catch(e){log('note-disk-mirror-error',{error:String(e)})}}
async function recoverLocalDrawing(){
  const drafts=Object.values(loadJson(NOTE_JOURNAL_KEY,{}));if(navigator.storage?.getDirectory){try{const dir=await(await navigator.storage.getDirectory()).getDirectoryHandle('warrior-notes-recovery');for await(const handle of dir.values()){if(handle.kind==='file'&&handle.name.endsWith('.json')){try{drafts.push(JSON.parse(await(await handle.getFile()).text()))}catch(_){} }}}catch(_){} }
  for(const p of drafts){if(!p?.key||!Array.isArray(p.strokes))continue;const old=await noteGet('pages',p.key);if(!old||Number(p.rev)>Number(old.rev)||Date.parse(p.updatedAt)>Date.parse(old.updatedAt)){p.dirty=true;await notePut('pages',p)}clearDrawingJournal(p)}
  const live=loadJson(LIVE_INK_KEY,null);if(live?.pageKey&&live.stroke?.id){const p=await noteGet('pages',live.pageKey);if(p&&!p.notebookDeletedAt){const at=(p.strokes||[]).findIndex(st=>st.id===live.stroke.id);if(at<0||(p.strokes[at].points||[]).length<(live.stroke.points||[]).length){if(at<0)p.strokes.push(live.stroke);else p.strokes[at]=live.stroke;p.rev=(Number(p.rev)||0)+1;p.dirty=true;p.updatedAt=new Date().toISOString();await notePut('pages',p)}}localStorage.removeItem(LIVE_INK_KEY)}

}
async function finishNoteInteraction(){recoverNoteInput();clearTimeout(noteInkSaveTimer);if(activePageChanged)await saveActiveDrawing({checkpoint:true});await noteSaveQueue}
function applyNotebookWidth(){
  const vp=$('#drawingViewport'),paper=$('#infinitePaper');if(!vp||!paper||!vp.clientWidth)return;
  let stage=$('#noteCameraSpace');if(!stage){stage=document.createElement('div');stage.id='noteCameraSpace';paper.before(stage);stage.append(paper)}
  const width=Math.max(1,vp.clientWidth)*notebookZoom;
  const gx=Math.round(vp.clientWidth*.7),gy=Math.round(vp.clientHeight*.7);
  stage.style.width=`${width}px`;stage.style.padding=`0 ${gx}px ${gy}px`;
  paper.style.setProperty('width',`${width}px`,'important');
  $('#zoomResetBtn').textContent=`${Math.round(notebookZoom*100)}%`;
}
function resizeNotebookCamera(){const vp=$('#drawingViewport'),paper=$('#infinitePaper'),old=paper.offsetWidth,y=old?vp.scrollTop/old:0;applyNotebookWidth();const stage=$('#noteCameraSpace');if(!stage)return;vp.scrollLeft=parseFloat(stage.style.paddingLeft)+(paper.offsetWidth-vp.clientWidth)/2;vp.scrollTop=y*paper.offsetWidth;repaintNoteAfterZoom()}
function centerNotebookCamera(){
  const vp=$('#drawingViewport'),stage=$('#noteCameraSpace'),paper=$('#infinitePaper');
  if(!noteCameraNeedsCenter||!stage||!vp.clientHeight||$('#notesEditor').hidden)return;
  vp.scrollLeft=parseFloat(stage.style.paddingLeft)+(paper.offsetWidth-vp.clientWidth)/2;
  vp.scrollTop=Math.max(0,parseFloat(stage.style.paddingTop)-20);noteCameraNeedsCenter=false;
}
function beginNoteZoomPreview(){
  if(noteZoomPreview||drawing)return;
  const vp=$('#drawingViewport'),r=vp.getBoundingClientRect();if(!r.width||!r.height)return;
  const canvas=document.createElement('canvas'),ratio=Math.min(2,window.devicePixelRatio||1);
  canvas.id='noteZoomPreview';canvas.setAttribute('aria-hidden','true');
  canvas.width=Math.ceil(r.width*ratio);canvas.height=Math.ceil(r.height*ratio);
  Object.assign(canvas.style,{left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px'});
  noteZoomPreview={canvas,ratio,left:r.left,top:r.top};
  $('#view-notes').append(canvas);paintNoteZoomPreview();
  vp.classList.add('note-zoom-preview');
}
function paintNoteZoomPreview(){
  if(!noteZoomPreview)return;
  const {canvas,ratio,left,top}=noteZoomPreview,ctx=canvas.getContext('2d',{alpha:false});
  // One opaque, fixed-size surface is redrawn in full, never CSS-scaled during a pinch.
  ctx.setTransform(1,0,0,1,0,0);ctx.fillStyle='#c7c7cc';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.setTransform(ratio,0,0,ratio,0,0);
  for(const source of $$('#infinitePaper canvas[data-page-key]')){
    const r=source.getBoundingClientRect();if(r.bottom<top||r.top>top+canvas.height/ratio||r.right<left||r.left>left+canvas.width/ratio)continue;
    ctx.drawImage(source,r.left-left,r.top-top,r.width,r.height);
  }
}
function endNoteZoomPreview(){
  $('#drawingViewport').classList.remove('note-zoom-preview');
  if(!noteZoomPreview){document.getElementById('noteZoomPreview')?.remove();return;}
  noteZoomPreview.canvas.remove();noteZoomPreview=null;
  repaintNoteAfterZoom();
}
function setNotebookZoom(value,anchor){
  if(drawing)return;noteZoomGestureUntil=Date.now()+300;
  const vp=$('#drawingViewport'),paper=$('#infinitePaper'),old=paper.getBoundingClientRect();if(!old.width)return;
  const r=vp.getBoundingClientRect(),x=anchor?.x??r.left+vp.clientWidth/2,y=anchor?.y??r.top+vp.clientHeight/2;
  const px=(x-old.left)/old.width,py=(y-old.top)/old.width;
  notebookZoom=Math.max(.15,Math.min(5,value));applyNotebookWidth();
  const next=paper.getBoundingClientRect();vp.scrollLeft+=next.left+px*next.width-x;vp.scrollTop+=next.top+py*next.width-y;
  if(noteZoomPreview)paintNoteZoomPreview();else repaintNoteAfterZoom();
}
function repaintNoteAfterZoom(){
  // CSS zoom keeps the original bitmap. Only WebKit needs a backing-store
  // reset for stale tiles, and replaying dense pages on each pinch stalls ink.
  if(drawing||!navigator.vendor?.includes('Apple'))return;
  const vp=$('#drawingViewport'),vr=vp.getBoundingClientRect();
  for(const c of $$('#infinitePaper canvas[data-page-key]')){
    const r=c.getBoundingClientRect();if(r.bottom<vr.top||r.top>vr.bottom)continue;
    const hit=pageByKey(c.dataset.pageKey),page=activePage?.key===c.dataset.pageKey?activePage:hit?.page;
    if(!page||page._unloaded)continue;
    // Reset the backing store after CSS zoom so WebKit cannot retain old ink tiles.
    c.width=c.width;drawPageToCanvas(page,c);
  }
}
function resetNotebookView(){endNoteZoomPreview();stopNotebookMomentum();notebookZoom=1;noteCameraNeedsCenter=true;applyNotebookWidth();centerNotebookCamera()}
let markerLiveBase=null;
const noteIconPaths={
  pages:'M7 3h10l4 4v13H7z M17 3v5h4 M3 7v14 M10 12h7 M10 16h7',
  pen:'M4 20l4.5-1 11-11a2 2 0 0 0 0-2.8l-.7-.7a2 2 0 0 0-2.8 0l-11 11L4 20z M14 6.5l3.5 3.5',
  eraser:'M5 16l-2-2 9-9a2 2 0 0 1 3 0l4 4a2 2 0 0 1 0 3l-7 7H8z M7 10l7 7 M12 19h9',
  lasso:'M7 17c-3-1-4-4-3-7 1-4 6-6 11-5 4 1 6 3 5 6-1 4-6 6-11 6-2 0-3 1-2 3 1 1 4 1 4-1 0-1-1-2-2-2',
  pdf:'M7 3h7l4 4v5 M14 3v5h4 M7 3v17h4 M16 12v9 M12.5 17.5L16 21l3.5-3.5',
  undo:'M9 5L4 10l5 5 M4 10h10a5 5 0 0 1 0 10',
  redo:'M15 5l5 5-5 5 M20 10H10a5 5 0 0 0 0 10',
  back:'M11 6l-6 6 6 6 M5 12h14',
  up:'M6 15l6-6 6 6',
  down:'M6 9l6 6 6-6',
  hand:'M8 13V6a1.5 1.5 0 0 1 3 0v4-6a1.5 1.5 0 0 1 3 0v6-4a1.5 1.5 0 0 1 3 0v5-2a1.5 1.5 0 0 1 3 0v6a6 6 0 0 1-6 6h-1a6 6 0 0 1-4-2l-5-6a1.5 1.5 0 0 1 2-2z',
  highlighter:'M5 19h5 M8 16l-2-2 9-9 4 4-9 9z M12 8l4 4',
  select:'M5 4l14 8-7 2-3 6z',
  text:'M5 6h14 M12 6v13 M9 19h6',
  line:'M5 19L19 5',
  rectangle:'M4 6h16v12H4z',
  ellipse:'M20 12a8 6 0 1 1-16 0 8 6 0 1 1 16 0',
  insert:'M12 5v14 M5 12h14',
  grip:'M8 5h1m6 0h1M8 12h1m6 0h1M8 19h1m6 0h1'
};
function setNoteIcon(button,icon,label=''){
  button.innerHTML=`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${noteIconPaths[icon]}"/></svg>`;
  if(label)button.setAttribute('aria-label',label);
}
let liveNotes;
// The shared page is the visible sheet, even when virtualization has recycled
// the last sheet that received pen input. Never change selection just to watch.
function readLivePage(cached){
  const key=drawing||itemGesture||strokeMove?activePage?.key:currentVisiblePageKey();
  const hit=pageByKey(key);
  let canvas=cached?.isConnected&&cached.dataset.pageKey===key?cached:null;
  if(!canvas&&hit){
    const el=$$('.paper-segment').find(el=>el.dataset.pageKey===key);
    canvas=el?.querySelector('canvas');
    if(el&&!canvas&&!el.dataset.liveMount){
      el.dataset.liveMount='1';
      mountSegment(el).catch(()=>{}).finally(()=>delete el.dataset.liveMount);
    }
  }
  return {canvas,key,page:(hit?.index??activePageIndex)+1,title:activePage?.notebookTitle||$('#notesAppTitle').textContent,text:$('#notesText').value};
}

// Apply remote gestures through the tablet's normal history, asset store and
// save queue. The viewer never writes a second version of the note to the cloud.
async function applyLiveEdit(m,session,allowed){
  const key=m.key;
  const ready=()=>allowed()&&!noteReadOnly&&key&&readLivePage().key===key;
  if(!ready())throw Error();
  let asset;
  if(m.tool==='photo'){
    if(!m.file||!['image/png','image/jpeg','image/webp'].includes(m.file.type))throw Error();
    asset=await createAssetFromFile(m.file,{source:'live'});
    if(!allowed()||!await assetRenderable(asset.id))throw Error();
  }
  for(let i=0;i<160&&allowed()&&(drawing||itemGesture||strokeMove||noteImportBusy);i++)await new Promise(r=>setTimeout(r,40));
  if(!ready()||drawing||itemGesture||strokeMove||noteImportBusy||!readLivePage().canvas)throw Error();
  if(activePage?.key!==key&&!setActivePageByKey(key))throw Error();
  const page=activePage,W=page.width||CANVAS_W,H=page.height||CANVAS_H;
  const clamp=(v,max)=>Math.min(max,Math.max(0,Number.isFinite(v)?v:0));
  const color=/^#[0-9a-f]{6}$/i.test(m.color)?m.color:'#11151d',width=clamp(m.width,30)||4;
  const pts=Array.isArray(m.points)?m.points.slice(0,12000).map(p=>({x:clamp(p.x,W),y:clamp(p.y,H),p:clamp(p.p,1)||.5})):[];
  const tool=m.tool,core=WarriorNotebookCore;
  const items=[...page.images,...page.attachments].filter(it=>!it.locked);
  const select=(strokes,objects)=>{
    session.selection={key,ids:new Set([...strokes,...objects].map(o=>o.id))};
    return core.bounds(strokes,objects);
  };
  let box=null;
  if(tool==='lasso'&&pts.length){
    if(pts.length<3){
      const p=pts[0],it=items.reverse().find(i=>p.x>=i.x&&p.x<=i.x+i.w&&p.y>=i.y&&p.y<=i.y+i.h);
      return select([],it?[it]:[]);
    }
    const area=lassoPointBounds(pts);
    return select(page.strokes.filter(st=>lassoHitsPoints(st.points,pts,area)),items.filter(it=>lassoHitsItem(it,pts)));
  }
  if(tool==='move'||tool==='delete'){
    const sel=session.selection;
    if(sel?.key!==key)throw Error();
    const chosen=o=>sel.ids.has(o.id);
    const strokes=page.strokes.filter(chosen),objects=items.filter(chosen),b=core.bounds(strokes,objects);
    if(!b)throw Error();
    pushUndo();
    if(tool==='delete'){
      page.strokes=page.strokes.filter(o=>!chosen(o));
      page.images=page.images.filter(o=>o.locked||!chosen(o));
      page.attachments=page.attachments.filter(o=>o.locked||!chosen(o));
    }else{
      const scale=Math.min(W/(b.w||1),H/(b.h||1),Math.max(.8,Math.min(1.25,Number(m.scale)||1)));
      const shift=(delta,pos,len,max)=>{
        const left=pos+len*(1-scale)/2;
        return clamp(left+(Number(delta)||0),max-len*scale)-left;
      };
      core.transform(strokes,objects,{scale,dx:shift(m.dx,b.x,b.w,W),dy:shift(m.dy,b.y,b.h,H)});
      box=select(strokes,objects);
    }
  }else if(tool==='photo'||tool==='text'&&pts.length&&typeof m.text==='string'){
    const id=crypto.randomUUID(),text=String(m.text||'').slice(0,400);
    const it=asset?{id,assetId:asset.id,name:asset.name,type:asset.type,...defaultInsertRect(asset),rotation:0,opacity:1,z:Date.now()}
      :{id,kind:'text',name:text,text,type:'text/plain',x:Math.min(W-80,pts[0].x),y:Math.min(H-70,pts[0].y),
        w:Math.max(80,Math.min(W-pts[0].x,text.length*24+10)),h:65,fontSize:38,color,z:Date.now()};
    pushUndo();(asset?page.images:page.attachments).push(it);box=select([],[it]);
  }else if(tool==='undo'||tool==='redo'){
    session.selection=null;
    if(tool==='undo')undoDrawing();else redoDrawing();
    await noteSaveQueue;
    return null;
  }else if(tool==='eraser'&&pts.length){
    let strokes=page.strokes;
    for(const p of pts)strokes=core.erase(strokes,p,22+width*2,{mode:'stroke'}).strokes;
    if(strokes.length===page.strokes.length)return null;
    pushUndo();page.strokes=strokes;
  }else if(pts.length&&['pen','pencil','highlighter','line','rectangle','ellipse'].includes(tool)){
    const shape=['line','rectangle','ellipse'].includes(tool);
    const st={id:crypto.randomUUID(),tool,color,width,penStyle:'fountain',
      curve:tool==='pen'||tool==='pencil'?'midpoint':undefined,points:shape?shapePoints(tool,pts[0],pts.at(-1)):pts};
    pushUndo({removeStrokeId:st.id});page.strokes.push(st);
  }else throw Error();
  if(!box)session.selection=null;
  selectedItemId='';selectedItemIds.clear();selectedStrokeIds.clear();
  activePageChanged=true;drawPageToCanvas(page,activeCanvas());updateItemTools();
  await saveActiveDrawing({checkpoint:!!asset});
  return box;
}

function bindFloatingNoteTools(){
  const toolbar=$('.drawing-toolbar');
  const dock=document.createElement('div');
  dock.className='note-dock';
  dock.innerHTML=`<div class="note-history"></div>
    <div class="note-main-tools" role="toolbar" aria-label="Drawing tools"></div>
    <div id="noteExtraTools" class="note-extra-tools" hidden></div>`;
  toolbar.before(dock);
  $('#quickEraserBtn').hidden=true;
  const main=dock.querySelector('.note-main-tools'), extras=$('#noteExtraTools');
  for(const [selector,icon,label] of [
    ['#togglePagesBtn','pages','Pages'],['[data-tool=pen]','pen','Pen'],
    ['[data-tool=eraser]','eraser','Eraser'],['[data-tool=lasso]','lasso','Lasso'],
    ['#exportPdfQuickBtn','pdf','PDF to PC']
  ]){
    const button=$(selector);
    setNoteIcon(button,icon,label);
    button.title=label;
    main.append(button);
  }
  setNoteIcon($('#undoDrawBtn'),'undo','Undo');
  setNoteIcon($('#redoDrawBtn'),'redo','Redo');
  dock.querySelector('.note-history').append($('#undoDrawBtn'),$('#redoDrawBtn'));
  for(const button of toolbar.querySelectorAll('button.draw-tool, :scope > button')){
    const name=button.dataset.tool;
    const icon=name==='pencil'?'pen':name|| (button.id==='insertNoteItemBtn'?'insert':null);
    if(icon&&noteIconPaths[icon]){
      const label=button.getAttribute('aria-label')||button.textContent.trim().split(' ').at(-1);
      setNoteIcon(button,icon,label);
      const caption=document.createElement('span');
      caption.textContent=label;
      button.append(caption);
    }
    extras.append(button);
  }
  const popup=$('#noteToolPopover');
  extras.append($('#pasteInkBtn'),$('#fingerDrawBtn'),$('#readOnlyNotesBtn'),$('#toggleNoteSidebarBtn'),
    $('.notes-zoom'),$('#noteFileActionsBtn'));
  const backup=document.createElement('button');
  backup.type='button';
  backup.textContent='↻ Back up';
  backup.onclick=()=>$('#quickSyncNotesBtn').click();
  extras.append(backup);
  popup.prepend($('.ink-presets'));
  popup.append($('.pen-width-presets'));
  dock.append(popup);
  const toggle=document.createElement('button');
  toggle.type='button';
  toggle.id='noteExtraToggle';
  setNoteIcon(toggle,'up');
  toggle.setAttribute('aria-label','Extra tools');
  toggle.setAttribute('aria-controls',extras.id);
  toggle.setAttribute('aria-expanded','false');
  const grip=document.createElement('button');
  grip.type='button';grip.className='note-dock-grip';
  setNoteIcon(grip,'grip','Move drawing tools');
  grip.title='Drag to dock the drawing tools · arrow keys choose an edge';
  main.prepend(grip);main.append(toggle);
  bindNoteDockDrag(dock,grip,()=>{popup.hidden=true;showExtras(false)});
  const connection=$('#notesConnectionBar'),home=document.createComment('Notebook connection status');
  connection.before(home);
  placeNoteConnection=()=>{
    if(protectedNoteEditor()){if(connection.parentNode!==extras)extras.append(connection)}
    else if(home.nextSibling!==connection)home.after(connection);
  };
  const showExtras=open=>{
    extras.hidden=!open;
    setNoteIcon(toggle,open?'down':'up');
    toggle.setAttribute('aria-expanded',String(open));
  };
  toggle.onclick=()=>{popup.hidden=true;showExtras(extras.hidden)};
  document.addEventListener('pointerdown',event=>{
    if(!dock.contains(event.target))showExtras(false);
  });
  bindNotePalette(popup,main.querySelector('[data-tool=pen]'));
  liveNotes=window.WarriorNotesLive?.mount({
    graph:(...args)=>graph(...args),prepare:ensureNotesFolder,folder:()=>graphPath(notesFolderParts()),
    closeMenu:()=>showExtras(false),drawStroke,
    bookKey:()=>protectedNoteEditor()&&activePage?drawCourse+'::'+drawDate:null,
    read:readLivePage,applyEdit:applyLiveEdit
  });
}
let placeNoteConnection=()=>{};
function bindNoteDockDrag(dock,grip,closeMenus){
  const editor=$('#notesEditor'),edges=['top','right','bottom','left'],saved=loadJson('warriorNoteDockV1',{})||{};
  let drag=null;
  const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
  const place=(edge,fraction,persist=false)=>{
    dock.dataset.edge=edge;editor.dataset.dockEdge=edge;
    dock.style.setProperty('--note-dock-position',`${clamp(Number.isFinite(fraction)?fraction:.5,0,1)*100}%`);
    if(persist)saveJson('warriorNoteDockV1',{edge,fraction});
  };
  place(edges.includes(saved.edge)?saved.edge:'bottom',saved.fraction);
  grip.addEventListener('pointerdown',e=>{
    if(e.button!==0||drag)return;
    e.preventDefault();closeMenus();stopNotebookMomentum();
    drag={id:e.pointerId,frame:editor.getBoundingClientRect(),bounds:dock.getBoundingClientRect(),x:e.clientX,y:e.clientY};
    try{grip.setPointerCapture(e.pointerId)}catch(_){}
  });
  grip.addEventListener('pointermove',e=>{
    if(e.pointerId!==drag?.id||!drag.moved&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<4)return;
    e.preventDefault();drag.moved=true;dock.classList.add('note-dock-dragging');
    const {frame,bounds,x,y}=drag;
    dock.style.setProperty('--dock-drag-x',clamp(bounds.left+bounds.width/2-frame.left+e.clientX-x,bounds.width/2,frame.width-bounds.width/2)+'px');
    dock.style.setProperty('--dock-drag-y',clamp(bounds.top+bounds.height/2-frame.top+e.clientY-y,bounds.height/2,frame.height-bounds.height/2)+'px');
  });
  for(const type of ['pointerup','pointercancel','lostpointercapture'])grip.addEventListener(type,e=>{
    if(e.pointerId!==drag?.id)return;
    if(type==='pointerup'&&drag.moved){
      const {frame}=drag,x=clamp(e.clientX-frame.left,0,frame.width),y=clamp(e.clientY-frame.top,0,frame.height);
      const distances=[y,frame.width-x,frame.height-y,x];
      const edge=edges[distances.indexOf(Math.min(...distances))];
      place(edge,['left','right'].includes(edge)?y/frame.height:x/frame.width,true);
    }
    drag=null;dock.classList.remove('note-dock-dragging');
  });
  grip.addEventListener('keydown',e=>{
    const edge={ArrowUp:'top',ArrowRight:'right',ArrowDown:'bottom',ArrowLeft:'left'}[e.key];
    if(edge){e.preventDefault();closeMenus();place(edge,.5,true)}
  });
}
function setNotebookInk(color){
  drawColor=color;$('#drawColor').value=color;
  saveJson(drawTool==='highlighter'?'warriorMarkerStyle':'warriorPenStyle',{color,width:drawWidth});
  syncReviewTool();
}
function bindNotePalette(popup,pen){
  const strip=document.createElement('div');
  strip.className='note-spectrum';strip.tabIndex=0;
  strip.setAttribute('role','slider');strip.setAttribute('aria-label','Ink hue');
  strip.setAttribute('aria-valuemin','0');strip.setAttribute('aria-valuemax','359');
  popup.querySelector('.ink-presets').after(strip);
  let hue=0,press=null,stripPointer=null,suppressClick=false;
  const stripColor=value=>{
    hue=Math.min(359,Math.max(0,Math.round(value)));
    strip.style.setProperty('--hue-position',hue/359*100+'%');
    const h=hue/60,x=1-Math.abs(h%2-1);
    const color='#'+[[1,x,0],[x,1,0],[0,1,x],[0,x,1],[x,0,1],[1,0,x]][Math.floor(h)]
      .map(n=>Math.round(n*255).toString(16).padStart(2,'0')).join('');
    strip.setAttribute('aria-valuenow',String(hue));strip.setAttribute('aria-valuetext',color);
    return color;
  };
  stripColor(0);
  const atX=x=>{const rect=strip.getBoundingClientRect();return stripColor((x-rect.left)*359/rect.width)};
  const choice=e=>{
    popup.querySelector('.swatch-preview')?.classList.remove('swatch-preview');
    const target=document.elementFromPoint(e.clientX,e.clientY);
    if(target===strip)return atX(e.clientX);
    const swatch=target?.closest('[data-ink]');
    if(!swatch||!popup.contains(swatch))return null;
    swatch.classList.add('swatch-preview');return swatch.dataset.ink;
  };
  pen.addEventListener('pointerdown',event=>{
    if(event.button!==0||press)return;
    suppressClick=false;press={id:event.pointerId,x:event.clientX,y:event.clientY};
    try{pen.setPointerCapture(event.pointerId)}catch(_){}
    press.timer=setTimeout(()=>{
      if(!press)return;
      press.held=true;suppressClick=true;selectNoteTool('pen');
      popup.dataset.settingsTool='pen';popup.hidden=false;
    },420);
  });
  pen.addEventListener('pointermove',event=>{
    if(event.pointerId!==press?.id)return;
    if(press.held){event.preventDefault();choice(event)}
    else if(Math.hypot(event.clientX-press.x,event.clientY-press.y)>9)clearTimeout(press.timer);
  });
  for(const type of ['pointerup','pointercancel','lostpointercapture'])pen.addEventListener(type,e=>{
    if(e.pointerId!==press?.id)return;
    clearTimeout(press.timer);
    if(press.held&&type==='pointerup'){
      const color=choice(e);if(color){setNotebookInk(color);popup.hidden=true}
    }
    popup.querySelector('.swatch-preview')?.classList.remove('swatch-preview');press=null;
  });
  pen.addEventListener('contextmenu',event=>event.preventDefault());
  pen.addEventListener('click',e=>{if(suppressClick){suppressClick=false;e.stopImmediatePropagation()}},true);
  strip.addEventListener('pointerdown',e=>{
    if(e.button!==0||stripPointer!==null)return;
    e.preventDefault();stripPointer=e.pointerId;try{strip.setPointerCapture(e.pointerId)}catch(_){}
    atX(e.clientX);
  });
  strip.addEventListener('pointermove',e=>{if(e.pointerId===stripPointer)atX(e.clientX)});
  for(const type of ['pointerup','pointercancel','lostpointercapture'])strip.addEventListener(type,e=>{
    if(e.pointerId!==stripPointer)return;
    stripPointer=null;if(type==='pointerup')setNotebookInk(atX(e.clientX));
  });
  strip.addEventListener('keydown',e=>{
    const step={ArrowRight:1,ArrowUp:1,ArrowLeft:-1,ArrowDown:-1,Home:-360,End:360}[e.key];
    if(step){e.preventDefault();setNotebookInk(stripColor(hue+step))}
  });
}
function selectNoteTool(tool){const popup=$('#noteToolPopover');if(popup)popup.hidden=true; if(drawing)recoverNoteInput();if(drawTool!==tool){saveJson(drawTool==='highlighter'?'warriorMarkerStyle':'warriorPenStyle',{color:drawColor,width:drawWidth});const settings=loadJson(tool==='highlighter'?'warriorMarkerStyle':'warriorPenStyle',tool==='highlighter'?{color:'#ffe45e',width:12}:{color:'#11151d',width:4});drawColor=settings.color;drawWidth=settings.width;$('#drawColor').value=drawColor;$('#drawWidth').value=drawWidth;}selectedItemIds.clear();drawTool=tool;selectedItemId='';selectedStrokeIds.clear();itemGesture=null;$$('.draw-tool').forEach(x=>x.classList.toggle('active',x.dataset.tool===tool));updateCanvasInputMode();updateItemTools();const c=activeCanvas();if(c)drawPageToCanvas(activePage,c);refreshReviewEraser();syncReviewTool()}
function protectedNoteEditor(){return currentView==='notes'&&notesScreen==='editor'}
function penIsActive(){return drawing&&inkPointerType==='pen'&&inkPointerId!==null&&activePenPointers.has(inkPointerId)}
function blockNoteTouch(e){
  return protectedNoteEditor()&&e.pointerType==='touch'&&(e.target?.closest?.('#drawingViewport')?blockedNoteTouches.has(e.pointerId)||penIsActive():penIsActive()&&Date.now()-lastNoteInputAt<250);
}
function bindNotePalmProtection(){
  const rejectedClicks=new WeakMap();
  document.addEventListener('selectstart',e=>{if(protectedNoteEditor()&&!e.target.closest('input,textarea,[contenteditable=true]'))e.preventDefault()});
  const stop=e=>{if(e.cancelable)e.preventDefault();e.stopImmediatePropagation()};
  document.addEventListener('pointerdown',e=>{
    if(!protectedNoteEditor())return;
    // A fresh down event can reuse an ID whose up event was lost during an interruption.
    if(e.pointerId===inkPointerId)recoverNoteInput();
    if(e.pointerType==='touch'&&!penIsActive()){blockedNoteTouches.delete(e.pointerId);rejectedClicks.delete(e.target)}
    if(e.pointerType==='touch'&&!e.target.closest('#drawingViewport')&&(drawing||activePenPointers.size)&&Date.now()-lastNoteInputAt>250)recoverNoteInput();
    if(e.pointerType==='pen'){
      if(drawing&&fingerDraw)cancelInkForPinch();if(inkPointerId!==null&&inkPointerId!==e.pointerId)recoverNoteInput();
      endNoteZoomPreview();
      // A palm may already be resting on the paper before the pen arrives.
      if(drawing&&fingerDraw)cancelInkForPinch();
      for(const id of noteTouchPoints.keys()){blockedNoteTouches.add(id);rejectedNativeTouches.add(id)}
      noteTouchPoints.clear();notePinch=null;noteGestureLocked=false;stopNotebookMomentum();
      activePenPointers.add(e.pointerId);penDetected=true;
      if(fingerDraw){fingerDraw=false;saveJson('warriorNotesTouchWritingV11',false);updateCanvasInputMode();}
    }else if(blockNoteTouch(e)){if(!e.target.closest('#drawingViewport')&&Date.now()-lastNoteInputAt>250){recoverNoteInput()}else{blockedNoteTouches.add(e.pointerId);stop(e)}}else if(e.pointerType==='touch')rejectedClicks.delete(e.target)
  },{capture:true,passive:false});
  document.addEventListener('pointermove',e=>{
    // Zero-pressure samples may occur during a stroke; only up/cancel ends it.
    if(blockNoteTouch(e)){blockedNoteTouches.add(e.pointerId);stop(e)}
  },{capture:true,passive:false});
  for(const type of ['pointerup','pointercancel','lostpointercapture'])document.addEventListener(type,e=>{
    if(e.pointerType==='pen'){activePenPointers.delete(e.pointerId)}
    if(e.pointerId===inkPointerId){
      // Trusted events can run microtasks before the canvas receives pointerup.
      const epoch=noteInputEpoch;
      setTimeout(()=>{
        if(e.pointerId===inkPointerId&&epoch===noteInputEpoch)recoverNoteInput();
      },0);
    }
    const blocked=blockNoteTouch(e);blockedNoteTouches.delete(e.pointerId);if(blocked){rejectedClicks.set(e.target,performance.now()+1200);noteTouchPoints.delete(e.pointerId);if(noteTouchPoints.size<2)notePinch=null;if(!noteTouchPoints.size)noteGestureLocked=false;stop(e)};
  },{capture:true,passive:false});
  for(const type of ['click','dblclick','contextmenu'])document.addEventListener(type,e=>{
    // Older browsers expose touch-generated clicks as MouseEvents.
    if(blockNoteTouch(e)||(protectedNoteEditor()&&!!e.target?.closest?.('#drawingViewport')&&((rejectedClicks.get(e.target)||0)>performance.now()||e.sourceCapabilities?.firesTouchEvents&&penIsActive())))stop(e);
  },{capture:true,passive:false});
  window.addEventListener('blur',recoverNoteInput);
  window.addEventListener('pagehide',recoverNoteInput);
  window.addEventListener('pageshow',e=>{if(e.persisted)recoverNoteInput()});
  setInterval(()=>{
    if(!protectedNoteEditor()||Date.now()-lastNoteInputAt<=4000)return;
    if(drawing||activePenPointers.size||noteNativeTouchActive||noteGestureLocked||noteTouchPoints.size)recoverNoteInput();
  },1000);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)recoverNoteInput()});
}
function recoverNoteInput(){
  const captured=inkPointerId,hadStroke=drawing;
  const panning=noteNativeTouchActive?[]:[...noteTouchPoints.keys()];
  drawing=false;inkPointerId=null;
  if(hadStroke||captured!==null)noteInputEpoch++;
  activePenPointers.clear();blockedNoteTouches.clear();rejectedNativeTouches.clear();
  noteTouchPoints.clear();noteNativeTouchActive=false;notePinch=null;noteGestureLocked=false;
  clearTimeout(inkJournalTimer);inkJournalTimer=null;
  stopNotebookMomentum();
  try{
    if(hadStroke)journalLiveInk();
    flushEraserPaint();finishLasso(false);flushInkPaint(true);endNoteZoomPreview();
  }catch(e){log('note-input-recovery-error',{error:String(e)})}
  finally{
    markerLiveBase=null;liveStroke=null;itemGesture=null;strokeMove=null;lassoPath=[];
    const release=(target,id)=>{try{if(target?.hasPointerCapture?.(id))target.releasePointerCapture(id)}catch(_){}};
    if(captured!==null)release(activeCanvas(),captured);
    const vp=$('#drawingViewport');for(const id of panning)release(vp,id);
    if(hadStroke)scheduleInkSave();
  }
}
function cancelInkForPinch(){if(drawing&&inkPointerId!==null){finishLasso(false);localStorage.removeItem(LIVE_INK_KEY);if(inkBefore)applyUndoState(inkBefore);else if(liveStroke&&activePage.strokes.at(-1)===liveStroke)activePage.strokes.pop();if(inkUndoPushed&&undoStack.length)undoStack.pop();activePageChanged=inkBeforeChanged;clearDrawingJournal({...activePage,rev:(Number(activePage.rev)||0)+1});drawing=false;liveStroke=null;inkPointerId=null;itemGesture=null;strokeMove=null;lassoPath=[];const c=activeCanvas();if(c)drawPageToCanvas(activePage,c)}}
function stopNotebookMomentum(){if(noteMomentumFrame)cancelAnimationFrame(noteMomentumFrame);noteMomentumFrame=0}
function startNotebookMomentum(vx,vy){stopNotebookMomentum();const vp=$('#drawingViewport');vx=Math.max(-3,Math.min(3,vx));vy=Math.max(-3,Math.min(3,vy));let last=performance.now();const step=now=>{const dt=Math.min(32,Math.max(1,now-last));last=now;const x=vp.scrollLeft,y=vp.scrollTop;vp.scrollLeft+=vx*dt;vp.scrollTop+=vy*dt;const decay=Math.exp(-dt/220);vx*=decay;vy*=decay;if(vp.scrollLeft===x)vx=0;if(vp.scrollTop===y)vy=0;if(Math.hypot(vx,vy)>.025&&currentView==='notes'&&notesScreen==='editor')noteMomentumFrame=requestAnimationFrame(step);else noteMomentumFrame=0};noteMomentumFrame=requestAnimationFrame(step)}
let lastPenInputAt=-Infinity,inkPointerType='',inkTool='pen',noteInkSaveTimer=null;
const LIVE_INK_KEY='warriorNotesLiveInkV1';
function preparePenInput(){
  endNoteZoomPreview();lastPenInputAt=performance.now();stopNotebookMomentum();
  if(drawing&&inkPointerType!=='pen')cancelInkForPinch();
  noteTouchPoints.clear();notePinch=null;noteGestureLocked=false;
}
function bindNotebookGestures(){
  const vp=$('#drawingViewport');
  const stopDefault=e=>{if(e.cancelable)e.preventDefault()};
  const contactsStart=()=>{
    stopNotebookMomentum();if(noteTouchPoints.size>=2){
      if(drawing&&!penIsActive())cancelInkForPinch();noteGestureLocked=true;beginNoteZoomPreview();
      const [a,b]=[...noteTouchPoints.values()];notePinch={distance:Math.hypot(a.x-b.x,a.y-b.y),zoom:notebookZoom,x:(a.x+b.x)/2,y:(a.y+b.y)/2};
    }
  };
  const move=(id,x,y,e)=>{
    const last=noteTouchPoints.get(id);if(!last)return;lastNoteInputAt=Date.now();stopDefault(e);
    const t=performance.now(),dt=Math.max(8,t-last.t),dx=last.x-x,dy=last.y-y;
    noteTouchPoints.set(id,{...last,x,y,t,vx:dx/dt,vy:dy/dt});
    if(noteTouchPoints.size>=2&&notePinch){
      const [a,b]=[...noteTouchPoints.values()],cx=(a.x+b.x)/2,cy=(a.y+b.y)/2;
      setNotebookZoom(notePinch.zoom*Math.hypot(a.x-b.x,a.y-b.y)/Math.max(1,notePinch.distance),{x:notePinch.x,y:notePinch.y});
      vp.scrollLeft+=notePinch.x-cx;vp.scrollTop+=notePinch.y-cy;paintNoteZoomPreview();
      notePinch={distance:Math.hypot(a.x-b.x,a.y-b.y),zoom:notebookZoom,x:cx,y:cy};
    }else if(!noteGestureLocked&&last.pan){vp.scrollLeft+=dx;vp.scrollTop+=dy}
  };
  const end=(id,cancel=false)=>{
    const last=noteTouchPoints.get(id),pinched=noteGestureLocked;noteTouchPoints.delete(id);
    if(noteTouchPoints.size<2)notePinch=null;
    if(!noteTouchPoints.size){endNoteZoomPreview();noteGestureLocked=false;if(!cancel&&last?.pan&&!pinched&&performance.now()-last.t<100)startNotebookMomentum(last.vx,last.vy)}
  };
  // Safari exposes native touch lists even when pointer capture/width reporting differs.
  vp.addEventListener('touchstart',e=>{
    const fingers=[...e.touches].filter(t=>t.touchType!=='stylus');if(!fingers.length)return;lastNoteInputAt=Date.now();const present=new Set(fingers.map(t=>t.identifier));for(const id of noteTouchPoints.keys())if(!present.has(id))noteTouchPoints.delete(id);if(noteTouchPoints.size<2){notePinch=null;noteGestureLocked=false;endNoteZoomPreview()}
    if(!penIsActive()&&!drawing)for(const t of e.changedTouches)rejectedNativeTouches.delete(t.identifier);
    stopDefault(e);
    if(fingers.length===1&&!penIsActive()&&(itemGesture||['lasso','select'].includes(drawTool)||
       noteItemTarget(e.target.closest('canvas[data-page-key]'),fingers[0]))){stopNotebookMomentum();return}
    if(penIsActive()||drawing&&!fingerDraw){for(const t of fingers)rejectedNativeTouches.add(t.identifier);return}
    if(fingerDraw&&drawTool!=='hand'&&fingers.length===1)return;
    if(!noteNativeTouchActive){noteTouchPoints.clear();notePinch=null;noteGestureLocked=false}noteNativeTouchActive=true;
    for(const t of fingers)if(!rejectedNativeTouches.has(t.identifier)&&!noteTouchPoints.has(t.identifier))noteTouchPoints.set(t.identifier,{x:t.clientX,y:t.clientY,t:performance.now(),vx:0,vy:0,pan:true});
    contactsStart();
  },{passive:false});
  vp.addEventListener('touchmove',e=>{
    if((itemGesture||['lasso','select'].includes(drawTool))&&!noteNativeTouchActive)return;
    stopDefault(e);if(penIsActive()||!noteNativeTouchActive)return;
    const changed=Array.from(e.changedTouches).filter(t=>t.touchType!=='stylus'&&!rejectedNativeTouches.has(t.identifier)&&noteTouchPoints.has(t.identifier));
    if(noteTouchPoints.size>=2&&notePinch){
      for(const t of changed){const last=noteTouchPoints.get(t.identifier);noteTouchPoints.set(t.identifier,{...last,x:t.clientX,y:t.clientY,t:performance.now()})}
      const [a,b]=[...noteTouchPoints.values()],cx=(a.x+b.x)/2,cy=(a.y+b.y)/2;
      setNotebookZoom(notePinch.zoom*Math.hypot(a.x-b.x,a.y-b.y)/Math.max(1,notePinch.distance),{x:notePinch.x,y:notePinch.y});
      vp.scrollLeft+=notePinch.x-cx;vp.scrollTop+=notePinch.y-cy;paintNoteZoomPreview();
      notePinch={distance:Math.hypot(a.x-b.x,a.y-b.y),zoom:notebookZoom,x:cx,y:cy};
    }else for(const t of changed)move(t.identifier,t.clientX,t.clientY,e);
  },{passive:false});
  for(const type of ['touchend','touchcancel'])document.addEventListener(type,e=>{
    const onPaper=vp.contains(e.target);
    for(const t of e.changedTouches){
      if(noteNativeTouchActive&&noteTouchPoints.has(t.identifier))end(t.identifier,type==='touchcancel');
      rejectedNativeTouches.delete(t.identifier);
    }
    if(![...e.touches].some(t=>t.touchType!=='stylus'))noteNativeTouchActive=false;
    if(onPaper)stopDefault(e);
  },{capture:true,passive:false});
  vp.addEventListener('pointerdown',e=>{
    if(e.pointerType==='pen'){stopNotebookMomentum();return}
    if(e.pointerType==='touch'&&(noteNativeTouchActive||penIsActive()))return;
    const canvas=e.target.closest('canvas[data-page-key]'),onPaper=!!canvas;
    if(onPaper&&!noteReadOnly&&(['lasso','select'].includes(drawTool)||noteItemTarget(canvas,e)))return;const pan=noteReadOnly||!onPaper||drawTool==='hand'||e.pointerType==='touch'&&!fingerDraw;
    if(e.pointerType!=='touch'&&!pan||e.pointerType==='mouse'&&e.button!==0)return;
    noteTouchPoints.set(e.pointerId,{x:e.clientX,y:e.clientY,t:performance.now(),vx:0,vy:0,pan});contactsStart();
    if(pan)try{vp.setPointerCapture(e.pointerId)}catch(_){}
  },{capture:true});
  vp.addEventListener('pointermove',e=>{if(e.pointerType==='touch'&&noteNativeTouchActive||penIsActive())return;move(e.pointerId,e.clientX,e.clientY,e)},{capture:true,passive:false});
  for(const type of ['pointerup','pointercancel','lostpointercapture'])document.addEventListener(type,e=>{if(e.pointerType==='touch'&&noteNativeTouchActive)return;if(noteTouchPoints.has(e.pointerId))end(e.pointerId,type!=='pointerup')},{capture:true});
  for(const type of ['gesturestart','gesturechange','gestureend'])vp.addEventListener(type,e=>{if(e.cancelable)e.preventDefault()},{passive:false});
  vp.addEventListener('selectstart',e=>e.preventDefault());vp.addEventListener('contextmenu',e=>e.preventDefault());
  vp.addEventListener('wheel',e=>{stopNotebookMomentum();if(e.ctrlKey||e.metaKey){stopDefault(e);setNotebookZoom(notebookZoom*Math.exp(-e.deltaY*.008),{x:e.clientX,y:e.clientY})}},{passive:false});
  window.addEventListener('resize',()=>{endNoteZoomPreview();if(!drawing)resizeNotebookCamera()});
  vp.addEventListener('scroll',()=>{inkCanvasRect=null;paintNoteZoomPreview()},{passive:true});
}
function shapePoints(tool,a,b){if(tool==='line')return[a,b];if(tool==='rectangle')return[a,{x:b.x,y:a.y,p:.5},b,{x:a.x,y:b.y,p:.5},a];const cx=(a.x+b.x)/2,cy=(a.y+b.y)/2,rx=Math.abs(b.x-a.x)/2,ry=Math.abs(b.y-a.y)/2;return Array.from({length:81},(_,i)=>({x:cx+rx*Math.cos(i/80*Math.PI*2),y:cy+ry*Math.sin(i/80*Math.PI*2),p:.5}))}
function pointInLasso(p,poly){let inside=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[i],b=poly[j];if((a.y>p.y)!==(b.y>p.y)&&p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)inside=!inside}return inside}
function lassoSegments(a,b,c,d){const cross=(p,q,r)=>(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x),x=cross(a,b,c),y=cross(a,b,d),z=cross(c,d,a),w=cross(c,d,b);return x*y<=0&&z*w<=0&&Math.max(a.x,b.x)>=Math.min(c.x,d.x)&&Math.max(c.x,d.x)>=Math.min(a.x,b.x)&&Math.max(a.y,b.y)>=Math.min(c.y,d.y)&&Math.max(c.y,d.y)>=Math.min(a.y,b.y)}
function lassoPointBounds(points){
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  for(const {x,y} of points){
    left=Math.min(left,x);top=Math.min(top,y);
    right=Math.max(right,x);bottom=Math.max(bottom,y);
  }
  return {left,top,right,bottom};
}
function lassoHitsPoints(points,polygon,area=lassoPointBounds(polygon)){
  const box=lassoPointBounds(points);
  if(box.right<area.left||box.left>area.right||box.bottom<area.top||box.top>area.bottom)return false;
  if(points.some(point=>pointInLasso(point,polygon)))return true;
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i];
    if(Math.max(a.x,b.x)<area.left||Math.min(a.x,b.x)>area.right||
       Math.max(a.y,b.y)<area.top||Math.min(a.y,b.y)>area.bottom)continue;
    for(let j=0;j<polygon.length;j++)if(lassoSegments(a,b,polygon[j],polygon[(j+1)%polygon.length]))return true;
  }
  return false;
}
function lassoHitsItem(it,poly){const b=WarriorNotebookCore.bounds([], [it]);if(!b)return false;const corners=[{x:b.x,y:b.y},{x:b.x+b.w,y:b.y},{x:b.x+b.w,y:b.y+b.h},{x:b.x,y:b.y+b.h},{x:b.x,y:b.y}];return poly.some(p=>p.x>=b.x&&p.x<=b.x+b.w&&p.y>=b.y&&p.y<=b.y+b.h)||lassoHitsPoints(corners,poly)}
let lassoPreview=null;
function startLassoPreview(canvas,point,pointerType){
  const bounds=strokeSelectionBounds();
  const inside=bounds&&point.x>=bounds.x-50&&point.x<=bounds.x+bounds.w+50&&
    point.y>=bounds.y-50&&point.y<=bounds.y+bounds.h+50;
  const rotate=bounds&&Math.hypot(point.x-bounds.x-bounds.w/2,point.y-bounds.y+65)<45;
  const layer=document.createElement('canvas');
  layer.width=canvas.width;
  layer.height=canvas.height;
  layer.className='note-lasso-preview';
  layer.setAttribute('aria-hidden','true');
  canvas.after(layer);
  lassoPreview={canvas,layer,rect:canvas.getBoundingClientRect(),frame:0};
  if(inside||rotate&&pointerType!=='touch'){
    const resize=Math.hypot(point.x-bounds.x-bounds.w-16,point.y-bounds.y-bounds.h-16)<45;
    const mode=pointerType==='touch'?'move':rotate?'rotate':resize?'resize':'move';
    const strokes=selectedNoteStrokes(),items=selectedNoteObjects();
    strokeMove={mode,bounds,start:point,strokes,items,options:null};
    const selected=new Set(items.map(item=>item.id));
    const itemLayers=include=>({
      images:activePage.images.filter(item=>selected.has(item.id)===include),
      attachments:activePage.attachments.filter(item=>selected.has(item.id)===include)
    });
    drawPageToCanvas({...activePage,...itemLayers(false),
      strokes:activePage.strokes.filter(stroke=>!selectedStrokeIds.has(stroke.id))
    },canvas,{selection:false});
    drawPageToCanvas({...activePage,...itemLayers(true),strokes},layer,
      {exporting:true,transparent:true,selection:true});
    layer.style.transformOrigin=`${(bounds.x+bounds.w/2)/canvas.width*100}% ${(bounds.y+bounds.h/2)/canvas.height*100}%`;
  }else{
    const hadSelection=!!bounds;
    selectedStrokeIds.clear();
    selectedItemIds.clear();
    selectedItemId='';
    lassoPath=[point];
    if(hadSelection)drawPageToCanvas(activePage,canvas,{selection:false});
    updateItemTools();
  }
}
function updateLassoPreview(samples){
  const preview=lassoPreview;
  if(!preview)return;
  const {canvas,layer,rect}=preview;
  const sx=rect.width/canvas.width,sy=rect.height/canvas.height;
  const points=samples.map(sample=>({x:(sample.clientX-rect.left)/sx,y:(sample.clientY-rect.top)/sy}));
  if(strokeMove){
    const {bounds,start,mode}=strokeMove,point=points.at(-1);
    const origin={x:bounds.x+bounds.w/2,y:bounds.y+bounds.h/2};
    if(mode==='move')strokeMove.options={dx:point.x-start.x,dy:point.y-start.y};
    else if(mode==='rotate')strokeMove.options={origin,angle:(Math.atan2(point.y-origin.y,point.x-origin.x)-Math.atan2(start.y-origin.y,start.x-origin.x))*180/Math.PI};
    else strokeMove.options={origin,scale:Math.max(.1,Math.min(10,Math.hypot(point.x-origin.x,point.y-origin.y)/Math.max(1,Math.hypot(start.x-origin.x,start.y-origin.y))))};
  }else{
    for(const point of points){
      const last=lassoPath.at(-1);
      if(!last||Math.hypot((point.x-last.x)*sx,(point.y-last.y)*sy)>=1.5)lassoPath.push(point);
    }
  }
  if(preview.frame)return;
  preview.frame=requestAnimationFrame(()=>{
    preview.frame=0;
    if(strokeMove?.options){
      const {dx=0,dy=0,angle=0,scale=1}=strokeMove.options;
      layer.style.setProperty('--lasso-transform',`translate(${dx*sx}px,${dy*sy}px) rotate(${angle}deg) scale(${scale})`);
    }else if(!strokeMove){
      const ctx=layer.getContext('2d');
      ctx.clearRect(0,0,layer.width,layer.height);
      drawInkSelection(ctx);
    }
  });
}
function finishLasso(commit){
  if(!lassoPreview)return;
  const {canvas,layer,frame}=lassoPreview;
  cancelAnimationFrame(frame);
  layer.remove();
  lassoPreview=null;
  if(commit&&strokeMove?.options){
    const {strokes,items,options}=strokeMove;
    const {dx=0,dy=0,angle=0,scale=1}=options;
    if(dx||dy||angle||scale!==1){
      pushUndo(pageUndoState());
      WarriorNotebookCore.transform(strokes,items,options);
      activePageChanged=true;
    }
  }else if(commit&&!strokeMove&&lassoPath.length>2){
    const area=lassoPointBounds(lassoPath);
    for(const stroke of activePage.strokes)if(lassoHitsPoints(stroke.points||[],lassoPath,area))selectedStrokeIds.add(stroke.id);
    for(const item of [...activePage.images,...activePage.attachments])if(!item.locked&&lassoHitsItem(item,lassoPath))selectedItemIds.add(item.id);
  }
  strokeMove=null;
  lassoPath=[];
  updateItemTools();
  drawPageToCanvas(activePage,canvas);
}
function strokeSelectionBounds(){return selectedStrokeIds.size||selectedItemIds.size||selectedItemId?noteSelectionBounds():null}
function drawInkSelection(ctx){const b=selectedStrokeIds.size||selectedItemIds.size?strokeSelectionBounds():null;ctx.save();ctx.strokeStyle='#4772dd';ctx.lineWidth=3;ctx.setLineDash([12,8]);if(b){ctx.strokeRect(b.x-16,b.y-16,b.w+32,b.h+32);ctx.setLineDash([]);ctx.beginPath();ctx.moveTo(b.x+b.w/2,b.y-16);ctx.lineTo(b.x+b.w/2,b.y-65);ctx.stroke();for(const p of [{x:b.x+b.w+16,y:b.y+b.h+16},{x:b.x+b.w/2,y:b.y-65}]){ctx.fillStyle='white';ctx.beginPath();ctx.arc(p.x,p.y,17,0,Math.PI*2);ctx.fill();ctx.stroke()}}if(lassoPath.length){ctx.setLineDash([12,8]);ctx.beginPath();ctx.moveTo(lassoPath[0].x,lassoPath[0].y);for(const p of lassoPath)ctx.lineTo(p.x,p.y);ctx.stroke()}ctx.restore()}
async function addTextAt(p){const text=prompt('Text');if(!text?.trim())return;pushUndo();activePage.attachments.push({id:`t${Date.now()}`,kind:'text',name:text,text,type:'text/plain',x:p.x,y:p.y,w:Math.min(900,CANVAS_W-p.x),h:Math.max(70,text.split('\n').length*50),fontSize:38,color:drawColor,z:Date.now()});activePageChanged=true;drawPageToCanvas(activePage,activeCanvas());await saveActiveDrawing({checkpoint:true})}
async function notebookPayload(all=false,group=null){await finishNoteInteraction();let pages=await noteAll('pages');const course=group?.course||drawCourse,date=group?.date||drawDate;if(!all)pages=pages.filter(p=>p.courseKey===course&&p.dateKey===date);const keys=new Set(pages.map(p=>p.key)),ids=new Set(pages.flatMap(p=>[...(p.images||[]),...(p.attachments||[])].map(it=>it.assetId).filter(Boolean))),assets=[];for(const a0 of await noteAll('assets')){if(!all&&!ids.has(a0.id))continue;const a={...a0};if(a.blob){a.dataUrl=await blobToDataUrl(a.blob);delete a.blob}assets.push(a)}const revisions=(await noteAll('revisions')).filter(r=>all||keys.has(r.pageKey));return{format:'Warrior Hub Mobile notebook backup',schema:3,version:APP_VERSION,exportedAt:new Date().toISOString(),pages,revisions,assets,typedNotes:all?state.study?.noteBooks||{}:{[course]:{[date]:state.study?.noteBooks?.[course]?.[date]||{}}}}}
function downloadNoteBlob(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000)}
async function exportNotebookFile({share=false,all=false}={}){const payload=await notebookPayload(all,actionGroup()),name=all?`warrior-notebooks-${localDateKey(new Date())}.json`:`${notebookTitle(payload.pages[0]||activePage).replace(/[^\p{L}\p{N} _-]/gu,'_')}.whnote.json`,blob=new Blob([JSON.stringify(payload)],{type:'application/json'}),file=new File([blob],name,{type:'application/json'});if(share&&navigator.canShare?.({files:[file]})){try{await navigator.share({files:[file],title:name});return}catch(e){if(e.name==='AbortError')return;throw e}}downloadNoteBlob(blob,name)}
async function drawNotebookExportPage(page,canvas){const ctx=canvas.getContext('2d');renderPaper(ctx,page.paper||'ruled');for(const it of pageItems(page)){if(it.kind!=='image'){drawAttachmentCard(ctx,it);continue}const bmp=await assetRenderable(it.assetId);if(!bmp)throw new Error(`Image not available locally: ${it.name||'image'}. Reconnect OneDrive before exporting.`);const x=Number(it.x)||0,y=Number(it.y)||0,w=Math.max(20,Number(it.w)||500),h=Math.max(20,Number(it.h)||350);ctx.save();ctx.translate(x+w/2,y+h/2);ctx.rotate((Number(it.rotation)||0)*Math.PI/180);ctx.globalAlpha=Number.isFinite(Number(it.opacity))?Number(it.opacity):1;ctx.drawImage(bmp,-w/2,-h/2,w,h);ctx.restore()}drawMarkerLayer(ctx,page.strokes);for(const stroke of (page.strokes||[]).filter(s=>s.tool!=='highlighter'))drawStroke(ctx,stroke)}
async function notebookPDFBlob(group=actionGroup()){
  await finishNoteInteraction();const pages=await pagesFor(group.course,group.date),pdf=new NotebookPDF();
  const written=pages.filter(p=>(p.strokes||[]).length||(p.images||[]).length||(p.attachments||[]).length);
  const canvas=document.createElement('canvas');canvas.width=CANVAS_W;canvas.height=CANVAS_H;
  for(const p of written){await drawNotebookExportPage(p,canvas);await pdf.addCanvas(canvas)}
  const typed=[...new Set(pages.map(p=>p.typedText).filter(t=>t?.trim()))];if(!typed.length){const legacy=state.study?.noteBooks?.[group.course]?.[group.date]?.text;if(legacy?.trim())typed.push(legacy)}
  for(const text of typed){const ctx=canvas.getContext('2d');let y=100;const reset=()=>{renderPaper(ctx,'blank');ctx.font='32px system-ui';ctx.fillStyle='#11151d';y=100};reset();for(const paragraph of text.split('\n')){let line='';const words=paragraph.split(/\s+/);for(const word of words){if(ctx.measureText(line+(line?' ':'')+word).width>CANVAS_W-160&&line){ctx.fillText(line,80,y);y+=48;line='';if(y>CANVAS_H-90){await pdf.addCanvas(canvas);reset()}}if(ctx.measureText(word).width>CANVAS_W-160){for(const ch of word){if(ctx.measureText(line+ch).width>CANVAS_W-160){ctx.fillText(line,80,y);y+=48;line='';if(y>CANVAS_H-90){await pdf.addCanvas(canvas);reset()}}line+=ch}}else line+=(line?' ':'')+word}ctx.fillText(line,80,y);y+=48;if(y>CANVAS_H-90){await pdf.addCanvas(canvas);reset()}}if(y>100)await pdf.addCanvas(canvas)}
  if(!pdf.pages.length){renderPaper(canvas.getContext('2d'),pages[0]?.paper||'blank');await pdf.addCanvas(canvas)}
  const result=pdf.toBlob();canvas.width=canvas.height=1;return result
}
async function sendPDFToPC(blob,name){
  if(!await accessToken())throw new Error('Connect OneDrive before sending a PDF to PC');
  const folder='warrior-note-pdf-to-pc',exportRoot=['WARRIOR HUB'],target='/me/drive/root:/'+graphPath([...exportRoot,folder]);let root=await graph('/me/drive/root:/'+graphPath(exportRoot));if(root.status===404){root=await graph('/me/drive/root/children',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'WARRIOR HUB',folder:{},'@microsoft.graph.conflictBehavior':'fail'})});if(!root.ok&&root.status!==409)throw new Error('Could not create the PC transfer folder')}let r=await graph(target);
  if(r.status===404){r=await graph('/me/drive/root:/'+graphPath(exportRoot)+':/children',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:folder,folder:{},'@microsoft.graph.conflictBehavior':'fail'})});if(!r.ok&&r.status!==409)throw new Error('Could not create the PC export folder')}else if(!r.ok)throw new Error('Could not access the PC export folder');
  const job=Date.now()+'-'+Math.random().toString(36).slice(2,10)+'__'+name,r2=await graph('/me/drive/root:/'+graphPath([...exportRoot,folder,job])+':/content',{method:'PUT',headers:{'Content-Type':'application/pdf'},body:blob});if(!r2.ok)throw new Error('PDF upload failed ('+r2.status+'). No file was downloaded on this device.');return job;
}
let pdfDeliveryTimer=null;
function renderPDFTransfer(text){let bar=$('#pdfTransferStatus');if(!bar){bar=document.createElement('div');bar.id='pdfTransferStatus';bar.className='pdf-transfer-status';const label=document.createElement('span');label.setAttribute('role','status');const retry=document.createElement('button');retry.type='button';retry.textContent='Check delivery';retry.onclick=()=>checkPDFDelivery().catch(e=>renderPDFTransfer(String(e.message||e)));bar.append(label,retry);$('#notesLibrary').before(bar)}bar.hidden=false;bar.querySelector('span').textContent=text}
async function checkPDFDelivery(){clearTimeout(pdfDeliveryTimer);const pending=loadJson('warriorPendingPDF',null);if(!pending)return;if(!await accessToken()){renderPDFTransfer('PDF waiting · reconnect OneDrive to check delivery');return}try{const response=await graph('/me/drive/root:/'+graphPath(['WARRIOR HUB','warrior-note-pdf-to-pc',pending.job+'.receipt.json'])+':/content',{signal:AbortSignal.timeout(15000)});if(response.ok){const receipt=await response.json();if(receipt.status==='downloaded'){renderPDFTransfer('Downloaded on PC · '+receipt.fileName);saveJson('warriorPendingPDF',null);return}}else if(response.status!==404)throw new Error('Delivery check failed ('+response.status+')');renderPDFTransfer('PDF queued · open Chrome and connect OneDrive on the receiving PC');if(Date.now()-pending.at<180000)pdfDeliveryTimer=setTimeout(()=>checkPDFDelivery().catch(()=>{}),7000)}catch(e){renderPDFTransfer('PDF remains queued · '+String(e.message||e))}}
async function exportNotebookPDF({share=false,local=false}={}){
  const g=actionGroup(),pages=await actionPages(),name=notebookTitle(pages[0]||activePage).replace(/[^\p{L}\p{N} _-]/gu,'_')+'.pdf';$('#noteActionsStatus').textContent='Preparing PDF…';noteStatus('Preparing PDF…');
  const blob=await notebookPDFBlob(g),file=new File([blob],name,{type:'application/pdf'});
  if(share&&navigator.canShare?.({files:[file]})){try{await navigator.share({files:[file],title:name});$('#noteActionsStatus').textContent='PDF ready';return}catch(e){if(e.name==='AbortError')return;throw e}}
  if(share||local||globalThis.WarriorNotesDesktop){downloadNoteBlob(blob,name);$('#noteActionsStatus').textContent='PDF saved';noteStatus('PDF downloaded on this device');return}
  const job=await sendPDFToPC(blob,name);saveJson('warriorPendingPDF',{job,name,at:Date.now()});renderPDFTransfer('PDF uploaded · waiting for Chrome on PC');checkPDFDelivery().catch(()=>{});$('#noteActionsStatus').textContent='Uploaded to OneDrive. Waiting for the PC to confirm its download.';noteStatus('PDF uploaded · awaiting PC confirmation');
}

async function printNotebook(){await finishNoteInteraction();const group=actionGroup(),pages=await pagesFor(group.course,group.date),frame=document.createElement('iframe');frame.className='notes-print-frame';document.body.append(frame);const doc=frame.contentDocument;doc.open();doc.write('<!doctype html><html><head><title>Notebook</title><style>@page{margin:8mm}body{margin:0}img{display:block;width:100%;break-after:page}img:last-child{break-after:auto}p{white-space:pre-wrap;font:14px sans-serif}</style></head><body></body></html>');doc.close();doc.title=notebookTitle(pages[0]||activePage);for(const p of pages.filter(pageHasContent)){for(const it of p.images||[])await assetRenderable(it.assetId);const c=document.createElement('canvas');c.width=CANVAS_W;c.height=CANVAS_H;await drawNotebookExportPage(p,c);const img=doc.createElement('img');img.src=c.toDataURL('image/png');doc.body.append(img);await img.decode()}const text=pages.map(p=>p.typedText).filter(Boolean).join('\n')||state.study?.noteBooks?.[group.course]?.[group.date]?.text;if(text){const el=doc.createElement('p');el.textContent=text;doc.body.append(el)}frame.contentWindow.focus();frame.contentWindow.print();frame.contentWindow.addEventListener('afterprint',()=>frame.remove(),{once:true});setTimeout(()=>frame.remove(),120000)}
async function recoverNotebookCheckpoint(){await finishNoteInteraction();const list=(await noteAllIndex('revisions','pageKey',activePage.key)).sort((a,b)=>b.at-a.at);if(!list.length){$('#noteActionsStatus').textContent='No local checkpoints for this section yet.';return}const choices=list.slice(0,10),answer=prompt('Recover a copy of a checkpoint (enter its number):\n'+choices.map((r,i)=>`${i+1}. ${new Date(r.at).toLocaleString()} · ${(r.page.strokes||[]).length} strokes`).join('\n'));if(answer===null)return;const r=choices[Number(answer)-1];if(!r)return;const copy=structuredClone(r.page),id=`recovered-${Date.now().toString(36)}`;copy.pageId=id;copy.key=pageKey(copy.courseKey,copy.dateKey,id);copy.order=Math.max(...drawPages.map(p=>p.order||0))+1;copy.conflictCopy=true;copy.dirty=true;copy.rev=(Number(copy.rev)||0)+1;copy.updatedAt=new Date().toISOString();await notePut('pages',copy);await mirrorNoteToDisk(copy);await ensurePages();$('#noteActionsStatus').textContent='Recovered as an additional section. Your current section is preserved.';scheduleNoteCloud(600)}
function bindNotesMode(){const run=fn=>()=>Promise.resolve().then(fn).catch(e=>{noteStatus(String(e.message||e),'error');$('#noteActionsStatus').textContent=String(e.message||e)});
  $('#notesReconnectBtn').addEventListener('click',run(reconnectNotes));$('#launchNotesBtn').addEventListener('click',()=>setView('notes'));$('#newNotebookBtn').addEventListener('click',showNewNotebook);$('#cancelNotebookBtn').addEventListener('click',()=>$('#newNotebookDialog').hidden=true);$('#newNotebookForm').addEventListener('submit',e=>{e.preventDefault();run(createNotebookFromForm)()});$('#notebookSearch').addEventListener('input',run(refilterLibrary));bindBooks();const shelfSort=$('#shelfSort');shelfSort.value=loadJson('whShelfSort','recent');shelfSort.onchange=run(async()=>{saveJson('whShelfSort',shelfSort.value);await renderNotebookLibrary()});bindNotebookFileMenu();bindNotebookOrganization();
  $('#libraryRestoreBtn').addEventListener('click',run(async()=>{await connectNotes({forcePull:true});await renderNotebookLibrary()}));$('#libraryExportBtn').addEventListener('click',run(()=>exportNotebookFile({all:true})));$('#libraryImportBtn').addEventListener('click',()=>$('#importNotesBackupInput').click());$('#toggleNoteSidebarBtn').addEventListener('click',()=>{const on=$('#notesEditor').classList.toggle('show-details');$('#toggleNoteSidebarBtn').setAttribute('aria-expanded',String(on));resizeNotebookCamera()});$('#noteFileActionsBtn').addEventListener('click',run(()=>showNotebookActions()));$('#closeNoteActionsBtn').addEventListener('click',()=>$('#noteActionsDialog').hidden=true);$('#renameNotebookBtn').addEventListener('click',run(renameNotebook));$('#exportNotebookBtn').addEventListener('click',run(()=>exportNotebookFile()));$('#shareNotebookBtn').addEventListener('click',run(()=>exportNotebookFile({share:true})));$('#printNotebookBtn').addEventListener('click',run(printNotebook));$('#exportNotebookPdfBtn').addEventListener('click',run(()=>exportNotebookPDF()));$('#shareNotebookPdfBtn').addEventListener('click',run(()=>exportNotebookPDF({local:true})));$('#editNotebookBtn').addEventListener('click',run(async()=>{const g=actionGroup();$('#noteActionsDialog').hidden=true;await openNotebookFile(g.key)}));$('#deleteNotebookBtn').addEventListener('click',run(()=>trashNotebook()));$('#restoreDeletedNotebookBtn').addEventListener('click',run(()=>trashNotebook(true)));$('#exportAllNotebooksBtn').addEventListener('click',run(()=>exportNotebookFile({all:true})));$('#restoreNotebookRevisionsBtn').addEventListener('click',run(recoverNotebookCheckpoint));
  $('#zoomOutBtn').addEventListener('click',()=>setNotebookZoom(notebookZoom/1.2));$('#zoomInBtn').addEventListener('click',()=>setNotebookZoom(notebookZoom*1.2));$('#zoomResetBtn').addEventListener('click',resetNotebookView);$$('[data-ink]').forEach(b=>b.addEventListener('click',()=>{setNotebookInk(b.dataset.ink)}));$('#notesText').addEventListener('input',()=>{if(activePage){activePage.typedText=$('#notesText').value;activePageChanged=true;saveActiveDrawing().catch(()=>{})}saveNote()});bindNotebookGestures();
  document.addEventListener('keydown',e=>{if(currentView!=='notes'||!$('#pdfImportDialog').hidden)return;if(e.key==='Escape'&&!$('#noteActionsDialog').hidden){e.preventDefault();$('#noteActionsDialog').hidden=true;return}if(notesScreen!=='editor')return;const typing=/INPUT|TEXTAREA|SELECT/.test(e.target.tagName);if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();run(flushDrawingCloud)();return}if(typing||!$('#noteActionsDialog').hidden||!$('#newNotebookDialog').hidden)return;const key=e.key.toLowerCase();if((e.ctrlKey||e.metaKey)&&key==='z'){e.preventDefault();e.shiftKey?redoDrawing():undoDrawing()}else if((e.ctrlKey||e.metaKey)&&key==='y'){e.preventDefault();redoDrawing()}else if(!e.ctrlKey&&!e.metaKey&&!e.altKey){const tool={p:'pen',e:'eraser',h:'hand',l:'lasso',t:'text',v:'select',r:'rectangle',o:'ellipse'}[key];if(tool){e.preventDefault();selectNoteTool(tool)}else if(key==='delete'||key==='backspace'){e.preventDefault();run(deleteSelectedItem)()}else if(key==='+'||key==='=')setNotebookZoom(notebookZoom*1.2);else if(key==='-')setNotebookZoom(notebookZoom/1.2);else if(key==='0')resetNotebookView();else if(key==='escape')run(showNotebookFiles)()}});
  window.addEventListener('online',()=>{scheduleNoteCloud(200);connectNotes({forcePull:true}).catch(()=>{})});window.addEventListener('offline',()=>setNotesConnection('offline'));document.addEventListener('visibilitychange',()=>{if(!document.hidden&&currentView==='notes')connectNotes().catch(()=>{})});setInterval(()=>{if(!document.hidden&&currentView==='notes'&&!drawing)connectNotes().catch(()=>{})},60000);window.addEventListener('pagehide',()=>{stopNotebookMomentum();noteTouchPoints.clear();notePinch=null;noteGestureLocked=false;emergencyDrawingSnapshot();saveActiveDrawing({checkpoint:true,cloud:false}).catch(()=>{})});setInterval(()=>{if(!document.hidden&&!notesBusyWriting())refreshNoteSafety().then(n=>{if(n)scheduleNoteCloud(200)}).catch(()=>{})},60000)
}


function safeAssetExt(type,name=''){const byName=String(name).match(/\.([A-Za-z0-9]{1,8})$/)?.[1]?.toLowerCase();if(byName)return byName;return({'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/gif':'gif','application/pdf':'pdf'})[type]||'bin'}
function assetCloudName(a){return a.cloudName||`wha2.${a.id}.${safeAssetExt(a.type,a.name)}`}
function currentVisiblePageKey(){const vp=$('#drawingViewport'),els=$$('.paper-segment');if(!vp||!els.length)return activePage?.key||drawPages[0]?.key||'';const vr=vp.getBoundingClientRect(),mid=(vr.top+vr.bottom)/2;let best=null,dist=Infinity;for(const el of els){const r=el.getBoundingClientRect(),cy=(r.top+r.bottom)/2,d=Math.abs(cy-mid);if(d<dist){dist=d;best=el}}return best?.dataset.pageKey||activePage?.key||''}
async function activateVisibleSegment(){const key=currentVisiblePageKey(),hit=pageByKey(key);if(hit?.page._unloaded){const fresh=await noteGet('pages',key);if(fresh)drawPages[hit.index]=fresh}if(key&&activePage?.key!==key)setActivePageByKey(key);return activePage}
async function normalizedImageBlob(file){
 let bmp;try{bmp=await createImageBitmap(file)}catch(_){bmp=await new Promise((resolve,reject)=>{const img=new Image(),url=URL.createObjectURL(file);img.onload=()=>{URL.revokeObjectURL(url);resolve(img)};img.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('This image format cannot be opened. Use PNG, JPEG or WebP.'))};img.src=url})}
 const ow=bmp.naturalWidth||bmp.width,oh=bmp.naturalHeight||bmp.height;if(!(ow>0&&oh>0))throw new Error('Image has no valid dimensions');
 try{const scale=Math.min(1,2600/Math.max(ow,oh));if(scale===1&&file.size<=6*1024*1024)return{blob:file,width:ow,height:oh,type:file.type||'image/png'};
 const w=Math.max(1,Math.round(ow*scale)),h=Math.max(1,Math.round(oh*scale)),c=document.createElement('canvas');c.width=w;c.height=h;c.getContext('2d').drawImage(bmp,0,0,w,h);const outType=file.type==='image/png'?'image/png':'image/jpeg',blob=await new Promise(resolve=>c.toBlob(resolve,outType,.91));c.width=c.height=1;if(!blob)throw new Error('Could not prepare image');return{blob,width:w,height:h,type:blob.type};
 }finally{bmp.close?.()}
}
async function createAssetFromFile(file,{source='picker'}={}){const id=`a${Date.now().toString(36)}${Math.random().toString(36).slice(2,9)}`;let blob=file,width=0,height=0,type=file.type||'application/octet-stream';if(type.startsWith('image/')){const n=await normalizedImageBlob(file);blob=n.blob;width=n.width;height=n.height;type=n.type}const asset={id,blob,name:file.name||`${source}-${id}`,type,size:blob.size,source,width,height,createdAt:new Date().toISOString(),dirty:true,cloudBackedAt:null};asset.cloudName=assetCloudName(asset);await notePut('assets',asset);return asset}
function defaultInsertRect(asset,ordinal=0,total=1){if(total>1){const cols=Math.ceil(Math.sqrt(total)),rows=Math.ceil(total/cols),cw=(CANVAS_W-160)/cols,ch=(CANVAS_H-200)/rows,iw=Number(asset.width)||900,ih=Number(asset.height)||650,scale=Math.min(1,(cw-30)/iw,(ch-30)/ih),w=iw*scale,h=ih*scale;return{x:80+(ordinal%cols)*cw+(cw-w)/2,y:100+Math.floor(ordinal/cols)*ch+(ch-h)/2,w,h}}const maxW=CANVAS_W*.72,maxH=CANVAS_H*.56,iw=Number(asset.width)||900,ih=Number(asset.height)||650,scale=Math.min(1,maxW/iw,maxH/ih),w=iw*scale,h=ih*scale;return{x:Math.min(CANVAS_W-w-40,Math.max(40,(CANVAS_W-w)/2+(ordinal%5)*28)),y:Math.min(CANVAS_H-h-40,180+(ordinal%12)*34),w,h}}
function updateItemTools(){const del=$('#deleteItemBtn'),fit=$('#fitItemBtn'),open=$('#openItemBtn');if(del)del.disabled=!selectedItemId&&!selectedStrokeIds.size&&!selectedItemIds.size;if(fit)fit.disabled=!selectedItemId;if(open)open.disabled=!selectedItemId;refreshSelectionBar()}
let noteInsertQueue=Promise.resolve();
function insertFiles(files,options){const list=[...files];const task=noteInsertQueue.catch(()=>{}).then(()=>insertFilesNow(list,options));noteInsertQueue=task;return task}
async function insertFilesNow(files,{source='picker'}={}){if(noteReadOnly)return;let arr=[...files].filter(Boolean);if(!arr.length)return;for(const pdf of arr.filter(f=>f.type==='application/pdf'||/\.pdf$/i.test(f.name)))await importPDFToNotebook(pdf);arr=arr.filter(f=>f.type!=='application/pdf'&&!/\.pdf$/i.test(f.name));if(!arr.length)return;await finishNoteInteraction();await activateVisibleSegment();if(!activePage)return;await finishNoteInteraction();pushUndo();selectedStrokeIds.clear();selectedItemIds.clear();const dialog=$('#pdfImportDialog');dialog.querySelector('h2').textContent='Insert files';$('#pdfImportProgress').textContent='Preparing files…';$('#cancelPdfImportBtn').hidden=true;dialog.hidden=false;noteImportBusy=true;try{const prepared=[];for(const f of arr)prepared.push(await createAssetFromFile(f,{source}));let ordinal=0;for(const asset of prepared){const r=defaultInsertRect(asset,ordinal++,arr.length),z=Date.now()+ordinal;if(asset.type.startsWith('image/')){activePage.images=activePage.images||[];const it={id:`i${asset.id}`,assetId:asset.id,name:asset.name,type:asset.type,...r,rotation:0,opacity:1,z};activePage.images.push(it);selectedItemId=it.id;assetRenderable(asset.id).then(()=>{const c=activeCanvas();if(c)drawPageToCanvas(activePage,c)}).catch(()=>{})}else{activePage.attachments=activePage.attachments||[];const it={id:`f${asset.id}`,assetId:asset.id,name:asset.name,type:asset.type,x:120,y:190+ordinal*34,w:CANVAS_W-240,h:170,z};activePage.attachments.push(it);selectedItemId=it.id}}activePageChanged=true;const c=activeCanvas();if(c)drawPageToCanvas(activePage,c);updateItemTools();await saveActiveDrawing({checkpoint:true,cloud:false});noteStatus(`${arr.length} item${arr.length===1?'':'s'} saved locally · cloud pending`,'dirty');scheduleNoteCloud(900);closeInsertSheet()}finally{noteImportBusy=false;dialog.hidden=true;dialog.querySelector('h2').textContent='Import PDF';$('#cancelPdfImportBtn').hidden=false}}
function openInsertSheet(){const s=$('#insertSheet');if(s){s.hidden=false;requestAnimationFrame(()=>s.classList.add('open'))}}
function closeInsertSheet(){const s=$('#insertSheet');if(!s)return;s.classList.remove('open');setTimeout(()=>{if(!s.classList.contains('open'))s.hidden=true},180)}
async function pasteFromClipboard(){try{if(!navigator.clipboard?.read)throw new Error('Clipboard image paste is not supported here');const items=await navigator.clipboard.read(),files=[];for(const item of items){for(const type of item.types||[]){if(type.startsWith('image/')){const b=await item.getType(type);files.push(new File([b],`pasted-${Date.now()}.${safeAssetExt(type)}`,{type}));break}}}if(!files.length)throw new Error('No image found in clipboard');await insertFiles(files,{source:'clipboard'})}catch(e){noteStatus(`${String(e.message||e)} · use Photos`, 'error')}}
function noteItemBox(item){
  const isImage=item.type?.startsWith('image/'),isText=item.kind==='text';
  return {x:Number(item.x)||0,y:Number(item.y)||0,w:Number(item.w)||1,h:Number(item.h)||1,
    angle:isImage||isText?(Number(item.rotation)||0)*Math.PI/180:0};
}
function rotateNotePoint(x,y,angle){
  const cos=Math.cos(angle),sin=Math.sin(angle);
  return {x:x*cos-y*sin,y:x*sin+y*cos};
}
function itemLocalPoint(point,box){
  return rotateNotePoint(point.x-box.x-box.w/2,point.y-box.y-box.h/2,-box.angle);
}
function pointInNoteItem(point,item){
  const box=noteItemBox(item),local=itemLocalPoint(point,box);
  return Math.abs(local.x)<=box.w/2&&Math.abs(local.y)<=box.h/2;
}
function notebookItemAt(point){
  return pageItems(activePage).reverse().find(item=>!item.locked&&pointInNoteItem(point,item))||null;
}
function noteItemTarget(canvas,event){
  if(!canvas||noteReadOnly||canvas.dataset.pageKey!==activePage?.key||selectedItemIds.size||selectedStrokeIds.size)return null;
  const item=findActiveItem();
  if(!item||item.locked)return null;
  const point=canvasPoint(event,canvas),box=noteItemBox(item),local=itemLocalPoint(point,box);
  const rect=canvas.getBoundingClientRect();
  const radius=Math.min((event.pointerType==='pen'?16:23)*canvas.width/rect.width,Math.max(15,Math.min(box.w,box.h)*.42));
  const corner={x:local.x<0?-1:1,y:local.y<0?-1:1};
  const distance=Math.hypot(local.x-corner.x*box.w/2,local.y-corner.y*box.h/2);
  return distance<=radius?{item,corner}:pointInNoteItem(point,item)?{item,corner:null}:null;
}
function findActiveItem(id=selectedItemId){if(!activePage||!id)return null;return (activePage.images||[]).find(x=>x.id===id)||(activePage.attachments||[]).find(x=>x.id===id)||null}
function beginItemGesture(point,item,corner){
  selectedItemId=item?.id||'';updateItemTools();
  itemGesture=item?{id:item.id,corner,start:point,box:noteItemBox(item),changed:false}:null;
  const canvas=activeCanvas();if(canvas)drawPageToCanvas(activePage,canvas);
}
function paintItemGesture(){
  const gesture=itemGesture;
  if(!gesture||gesture.frame)return;
  gesture.frame=requestAnimationFrame(()=>{
    gesture.frame=0;
    if(itemGesture===gesture){const canvas=activeCanvas();if(canvas)drawPageToCanvas(activePage,canvas)}
  });
}
function moveItemGesture(point){
  const gesture=itemGesture,item=findActiveItem(gesture?.id);
  if(!gesture||!item)return;
  const {box,corner,start}=gesture,dx=point.x-start.x,dy=point.y-start.y;
  const canvas=activeCanvas();
  if(!gesture.changed){
    if(!canvas||Math.hypot(dx,dy)*canvas.getBoundingClientRect().width/canvas.width<2)return;
    pushUndo(inkBefore);inkUndoPushed=true;gesture.changed=true;
  }
  if(corner){
    const delta=rotateNotePoint(dx,dy,-box.angle);
    let w,h;
    if(item.type?.startsWith('image/')){
      const dw=corner.x*delta.x,dh=corner.y*delta.y;
      const scale=Math.max(Math.min(1,Math.max(24/box.w,24/box.h)),1+(dw*box.w+dh*box.h)/(box.w**2+box.h**2));
      w=box.w*scale;h=box.h*scale;
    }else{
      w=Math.max(Math.min(box.w,item.kind==='text'?80:240),box.w+corner.x*delta.x);
      h=Math.max(Math.min(box.h,item.kind==='text'?44:120),box.h+corner.y*delta.y);
    }
    const shift=rotateNotePoint(corner.x*(w-box.w)/2,corner.y*(h-box.h)/2,box.angle);
    Object.assign(item,{w,h,x:box.x+(box.w-w)/2+shift.x,y:box.y+(box.h-h)/2+shift.y});
  }else{
    item.x=Math.max(-box.w*.7,Math.min(CANVAS_W-box.w*.3,box.x+dx));
    item.y=Math.max(-box.h*.7,Math.min(CANVAS_H-box.h*.3,box.y+dy));
  }
  activePageChanged=true;paintItemGesture();
}
async function deleteSelectedItem(){if(!activePage||noteReadOnly)return;if(!selectedStrokeIds.size&&!selectedNoteObjects().length)return;pushUndo();const ids=new Set(selectedNoteObjects().map(i=>i.id));activePage.strokes=activePage.strokes.filter(st=>!selectedStrokeIds.has(st.id));activePage.images=(activePage.images||[]).filter(it=>!ids.has(it.id));activePage.attachments=(activePage.attachments||[]).filter(it=>!ids.has(it.id));selectedStrokeIds.clear();selectedItemIds.clear();selectedItemId='';await commitNoteSelection()}
async function fitSelectedItem(){const it=findActiveItem();if(!it)return;pushUndo();const ratio=Math.max(.1,(Number(it.w)||1)/(Number(it.h)||1));it.w=CANVAS_W-120;it.h=it.w/ratio;if(it.h>CANVAS_H-120){it.h=CANVAS_H-120;it.w=it.h*ratio}it.x=(CANVAS_W-it.w)/2;it.y=60;activePageChanged=true;const c=activeCanvas();if(c)drawPageToCanvas(activePage,c);await saveActiveDrawing({checkpoint:false})}
async function openSelectedItem(){const it=findActiveItem();if(!it)return;const popup=window.open('about:blank','_blank');const a=await noteGet('assets',it.assetId);if(!a?.blob){try{popup?.close()}catch(_){}return}const url=URL.createObjectURL(a.blob);if(popup)popup.location.href=url;else location.href=url;setTimeout(()=>URL.revokeObjectURL(url),60000)}

function emergencyDrawingSnapshot(){if(!activePage||!activePageChanged)return;journalDrawing({...structuredClone(activePage),rev:(Number(activePage.rev)||0)+1,dirty:true,updatedAt:new Date().toISOString()});lastStrokeSafetySaveAt=Date.now()}
function updateCanvasInputMode(){
  document.body.classList.toggle('notes-pen-protected',protectedNoteEditor()&&!fingerDraw&&drawTool!=='hand');
  const inkTouch=fingerDraw&&drawTool!=='hand';
  for(const c of $$('#infinitePaper canvas')){
    c.classList.toggle('finger-draw',inkTouch);
    c.classList.toggle('select-mode',['select','lasso','text','line','rectangle','ellipse'].includes(drawTool));
    c.classList.toggle('hand-mode',noteReadOnly||drawTool==='hand');
  }
  const hint=$('#penDetectionState');if(hint)hint.textContent=drawTool==='hand'?'Hand · drag / pinch to navigate':fingerDraw?'Touch writing · palm protection unavailable':'Pen writes · fingers pan / pinch · palm blocked during strokes';
  const er=$('#quickEraserBtn');if(er){er.setAttribute('aria-pressed',String(drawTool==='eraser'));er.textContent=drawTool==='eraser'?'Switch to pen':'Eraser'}
  const sb=$('#fingerDrawBtn');if(sb){sb.setAttribute('aria-pressed',String(fingerDraw));sb.textContent=fingerDraw?'✎ Touch writing':'✒ Pen only';sb.classList.toggle('active',fingerDraw)}
}
function journalLiveInk(){if(!activePage||!liveStroke)return;try{saveJson(LIVE_INK_KEY,{pageKey:activePage.key,stroke:liveStroke});lastStrokeSafetySaveAt=Date.now()}catch(e){log('live-ink-journal-error',{error:String(e)})}}
function scheduleInkSave(){clearTimeout(noteInkSaveTimer);noteInkSaveTimer=setTimeout(()=>{if(drawing||Date.now()-lastNoteInputAt<1200){scheduleInkSave();return}saveActiveDrawing({checkpoint:false}).catch(e=>noteStatus(String(e.message||e),'error'))},500)}
let inkPaintFrame=0,inkPaintPending=null,inkJournalTimer=null;
let inkCanvasRect=null,rawInkStroke=null;
const inkPaintedSegments=new WeakMap();
function flushInkPaint(finalize=false){
  if(inkPaintFrame)cancelAnimationFrame(inkPaintFrame);inkPaintFrame=0;
  const job=inkPaintPending||(finalize&&liveStroke?{canvas:activeCanvas(),stroke:liveStroke}:null);inkPaintPending=null;if(!job?.canvas?.isConnected)return;
  liveNotes?.ink(job.canvas,job.stroke,(inkPaintedSegments.get(job.stroke)||0)+1,finalize);
  if(job.stroke.tool==='highlighter'&&markerLiveBase){const ctx=job.canvas.getContext('2d');ctx.drawImage(markerLiveBase,0,0);drawMarkerLayer(ctx,activePage.strokes)}
  else{const from=(inkPaintedSegments.get(job.stroke)||0)+1,to=job.stroke.points.length-1;if(to>=from||finalize&&to>0){drawStroke(job.canvas.getContext('2d'),job.stroke,{from,to,finish:finalize});inkPaintedSegments.set(job.stroke,to)}}
}
function appendInkEvents(e,c){
  if(!liveStroke||!activePage)return;
  const r=inkCanvasRect||c.getBoundingClientRect(),sx=c.width/r.width,sy=c.height/r.height;
  const coalesced=typeof e.getCoalescedEvents==='function'?e.getCoalescedEvents():[];
  // Raw and frame-aligned events often contain the same batch. Never replay
  // the older half of a curve, even on browsers with rounded timestamps.
  const raw=e.type==='pointerrawupdate';
  if(e.type==='pointermove'&&rawInkStroke===liveStroke&&e.timeStamp<=liveStroke.lastSampleTime)return;
  if(raw)rawInkStroke=liveStroke;
  let added=false,last=liveStroke.points.at(-1);
  for(let i=0;i<=coalesced.length;i++){
    const ev=coalesced[i]||e;
    if(i===coalesced.length&&coalesced.length&&ev.clientX===coalesced[i-1].clientX&&ev.clientY===coalesced[i-1].clientY)continue;
    if(!Number.isFinite(ev.clientX)||!Number.isFinite(ev.clientY))continue;
    if(Number.isFinite(ev.timeStamp)&&ev.timeStamp<(liveStroke.lastSampleTime??-Infinity))continue;
    const pt={x:(ev.clientX-r.left)*sx,y:(ev.clientY-r.top)*sy,p:notePressure(ev,last.p)};
    liveStroke.lastSampleTime=ev.timeStamp;
    if(Math.hypot(pt.x-last.x,pt.y-last.y)>.001||Math.abs(pt.p-last.p)>.01){liveStroke.points.push(pt);added=true;last=pt}
  }
  if(!added)return;
  activePageChanged=true;
  if(!inkPaintPending)inkPaintPending={canvas:c,stroke:liveStroke};
  if(!inkPaintFrame)inkPaintFrame=requestAnimationFrame(()=>flushInkPaint());
  if(!inkJournalTimer)inkJournalTimer=setTimeout(()=>{inkJournalTimer=null;if(drawing)journalLiveInk()},1000);
}
function bindCanvas(c){
  c.addEventListener('pointerdown',e=>{
    if(noteReadOnly)return;const hardwareEraser=e.pointerType==='pen'&&(e.button===5||(e.buttons&32)!==0);if(!drawing)inkTool=hardwareEraser?'eraser':drawTool;
    if(e.pointerType==='pen'&&(drawTool!=='hand'||hardwareEraser))preparePenInput();
    const itemTarget=hardwareEraser?null:noteItemTarget(c,e);
    if(blockNoteTouch(e)||inkTool==='hand'&&!itemTarget||noteGestureLocked||noteTouchPoints.size>1||inkPointerId!==null)return;
    const touchInk=e.pointerType==='touch'&&(fingerDraw||drawTool==='lasso'||drawTool==='select'||itemTarget);
    if(!(e.pointerType==='pen'||e.pointerType==='mouse'||touchInk)||(e.pointerType==='mouse'&&e.button!==0))return;
    if(activePage?.key!==c.dataset.pageKey&&!setActivePageByKey(c.dataset.pageKey))return;
    if(itemTarget)inkTool='select';
    rawInkStroke=null;inkCanvasRect=c.getBoundingClientRect();
    e.preventDefault();noteInputEpoch++;lastNoteInputAt=Date.now();window.getSelection()?.removeAllRanges();const p=canvasPoint(e,c,inkCanvasRect);inkBefore=['select','eraser'].includes(inkTool)?pageUndoState(true):null;inkBeforeChanged=activePageChanged;inkUndoPushed=false;inkStart=p;
    if(inkTool==='text'){addTextAt(p).catch(err=>noteStatus(String(err),'error'));return}
    markerLiveBase=null;if(inkTool==='highlighter'){markerLiveBase=document.createElement('canvas');markerLiveBase.width=c.width;markerLiveBase.height=c.height;drawPageToCanvas({...activePage,strokes:activePage.strokes.filter(s=>s.tool!=='highlighter')},markerLiveBase,{exporting:true})}drawing=true;inkPointerType=e.pointerType;inkPointerId=e.pointerId;try{c.setPointerCapture?.(e.pointerId)}catch(_){};lastStrokeSafetySaveAt=Date.now();
    if(inkTool==='select'){beginItemGesture(p,itemTarget?.item||notebookItemAt(p),itemTarget?.corner);return}
    if(selectedItemId&&!selectedItemIds.size&&!selectedStrokeIds.size&&inkTool!=='lasso'){
      selectedItemId='';updateItemTools();drawPageToCanvas(activePage,c);
    }
    if(inkTool==='lasso'){startLassoPreview(c,p,e.pointerType);return}
    inkUndoPushed=true;activePageChanged=true;
    if(inkTool==='eraser'){pushUndo(inkBefore);eraseAt(p);liveStroke=null}
    else{liveStroke={id:`s${Date.now().toString(36)}${Math.random().toString(36).slice(2,6)}`,tool:inkTool,curve:inkTool==='pen'||inkTool==='pencil'?'midpoint':undefined,color:drawColor,width:drawWidth,penStyle:$('#penStyle')?.value||'fountain',points:[p]};pushUndo({removeStrokeId:liveStroke.id});activePage.strokes.push(liveStroke);if(inkTool==='highlighter'&&markerLiveBase){const ctx=c.getContext('2d');ctx.drawImage(markerLiveBase,0,0);drawMarkerLayer(ctx,activePage.strokes)}else drawStroke(c.getContext('2d'),liveStroke);liveNotes?.ink(c,liveStroke,0,false)}
  },{passive:false});
  const moveInk=e=>{
    if(!drawing||e.pointerId!==inkPointerId||!activePage||activePage.key!==c.dataset.pageKey||noteGestureLocked)return;
    if(e.type!=='pointerrawupdate'&&e.cancelable)e.preventDefault();lastNoteInputAt=Date.now();
    if(['pen','pencil','highlighter'].includes(inkTool)){appendInkEvents(e,c);return}
    const coalesced=e.getCoalescedEvents?.()||[],events=coalesced.length?coalesced:[e],rect=inkCanvasRect||c.getBoundingClientRect();
    if(inkTool==='lasso'){updateLassoPreview([...events,e]);return}
    if(inkTool==='select'){moveItemGesture(canvasPoint(e,c,rect));return}
    const p=canvasPoint(events[events.length-1],c,rect);
    if(['line','rectangle','ellipse'].includes(inkTool)&&liveStroke){liveStroke.points=shapePoints(inkTool,inkStart,p);activePageChanged=true;drawPageToCanvas(activePage,c)}
    else if(inkTool==='eraser'){for(const ev of [...events,e])eraseAt(canvasPoint(ev,c,rect))}else appendInkEvents(e,c);
  };
  c.addEventListener('pointermove',moveInk,{passive:false});
  if('onpointerrawupdate' in window)c.addEventListener('pointerrawupdate',e=>{if(inkTool==='pen'||inkTool==='pencil')moveInk(e)},{passive:true});
  const end=async e=>{if(!drawing||e.pointerId!==inkPointerId||activePage?.key!==c.dataset.pageKey)return;lastNoteInputAt=Date.now();if(e.type==='pointerup'){if(inkTool==='lasso'||inkTool==='select')moveInk(e);if(inkTool==='eraser')eraseAt(canvasPoint(e,c));if(['line','rectangle','ellipse'].includes(inkTool)&&liveStroke){liveStroke.points=shapePoints(inkTool,inkStart,canvasPoint(e,c));drawPageToCanvas(activePage,c)}else if(liveStroke)appendInkEvents(e,c)}flushInkPaint(true);clearTimeout(inkJournalTimer);inkJournalTimer=null;journalLiveInk();drawing=false;inkPointerId=null;try{c.releasePointerCapture?.(e.pointerId)}catch(_){}
    if(inkTool==='eraser')flushEraserPaint();
    if(e.pointerType==='pen')lastPenInputAt=performance.now();
    if(inkTool==='lasso')finishLasso(e.type==='pointerup');
    if(liveStroke?.tool==='highlighter')drawPageToCanvas(activePage,c);markerLiveBase=null;if(inkTool==='select'){const changed=itemGesture?.changed;itemGesture=null;if(changed)drawPageToCanvas(activePage,c)}liveStroke=null;scheduleInkSave()};
  for(const type of ['pointerup','pointercancel','lostpointercapture'])c.addEventListener(type,e=>end(e).catch(err=>{
    recoverNoteInput();noteStatus(String(err.message||err),'error');
  }),{passive:false});
  c.addEventListener('dblclick',e=>{if(drawTool!=='select')return;if(activePage?.key!==c.dataset.pageKey&&!setActivePageByKey(c.dataset.pageKey))return;const it=notebookItemAt(canvasPoint(e,c));if(it){selectedItemId=it.id;updateItemTools();if(it.kind==='text'){const text=prompt('Edit text',it.text||it.name);if(text!==null){pushUndo();Object.assign(findActiveItem(it.id),{text,name:text});activePageChanged=true;drawPageToCanvas(activePage,c);saveActiveDrawing().catch(()=>{})}}else openSelectedItem().catch(()=>{})}})
}
function bindDrawing(){if(loadJson('warriorPendingPDF',null)){renderPDFTransfer('PDF waiting for PC confirmation');setTimeout(()=>checkPDFDelivery().catch(()=>{}),2000)}if(globalThis.WarriorNotesDesktop?.pdfInbox){const inbox=document.createElement('button');inbox.type='button';inbox.textContent='Receive PDFs on this PC';inbox.onclick=async()=>{inbox.disabled=true;try{const status=await WarriorNotesDesktop.pdfInbox();renderPDFTransfer(status?.ok?'PDF inbox checked · '+(status.pending||0)+' queued · Downloads':status?.error||'Could not reach the PDF receiver')}catch(e){renderPDFTransfer(String(e.message||e))}finally{inbox.disabled=false}};$('#libraryRestoreBtn').after(inbox)}const vp=$('#drawingViewport');vp?.addEventListener('scroll',()=>maybeGrowInfinitePaper().catch(()=>{}),{passive:true});renderInfiniteNotebook()}
function moveNoteHistory(source,destination){
  if(noteReadOnly||!activePage||!source.length)return;
  selectedItemIds.clear();selectedStrokeIds.clear();selectedItemId='';
  localStorage.removeItem(LIVE_INK_KEY);
  const edit=source.pop();
  if(edit.removeStrokeId){
    const index=activePage.strokes.findIndex(stroke=>stroke.id===edit.removeStrokeId);
    if(index<0)return;
    const [stroke]=activePage.strokes.splice(index,1);
    destination.push({strokeToInsert:stroke,index});
  }else if(edit.strokeToInsert){
    activePage.strokes.splice(edit.index,0,edit.strokeToInsert);
    destination.push({removeStrokeId:edit.strokeToInsert.id});
  }else{
    destination.push(pageUndoState());
    applyUndoState(edit);
  }
  activePageChanged=true;drawPageToCanvas(activePage,activeCanvas());updateItemTools();
  saveActiveDrawing({checkpoint:false}).catch(e=>noteStatus(String(e.message||e),'error'));
}
function undoDrawing(){moveNoteHistory(undoStack,redoStack)}
function redoDrawing(){moveNoteHistory(redoStack,undoStack)}

function setNotesConnection(kind,error=''){if(!navigator.onLine)kind='offline';notesConnectionState=kind;notesConnectionError=error;const bar=$('#notesConnectionBar');if(!bar)return;bar.hidden=kind==='connected';bar.className=`notes-connection-bar ${kind}`;const toggle=$('#noteExtraToggle');if(toggle)toggle.classList.toggle('note-backup-attention',['error','offline','auth'].includes(kind));const label={pending:'Saved locally · notebook backup pending',connecting:'Connecting OneDrive…',syncing:'Syncing your notebooks…',auth:'Saved locally · reconnect OneDrive',offline:'Offline · your notes are saved on this device',error:'Saved locally · OneDrive sync needs attention'};$('#notesConnectionMessage').textContent=kind==='error'&&error?'Saved locally · '+error:label[kind]||error||'Connect OneDrive';$('#notesConnectionMessage').title=error;const btn=$('#notesReconnectBtn');btn.disabled=kind==='connecting'||kind==='syncing';btn.textContent=kind==='pending'?'Sync now':kind==='auth'?'Connect OneDrive':kind==='offline'?'Retry':kind==='error'?'Retry / reconnect':'Connecting…'}
async function connectNotes({allowRedirect=false,forcePull=false}={}){
  if(notesBusyWriting())return false;
  if(notesConnectionBusy){const result=await notesConnectionBusy;if(forcePull)return connectNotes({forcePull});return result}
  notesConnectionBusy=(async()=>{if(!navigator.onLine){setNotesConnection('offline');return false}setNotesConnection('connecting');const token=await accessToken();if(!token){setNotesConnection('auth');const retryAfter=Number(localStorage.getItem('warriorAutoAuthRetryAfter')||0);if(allowRedirect&&Date.now()>retryAfter&&!document.hidden&&!drawing){localStorage.setItem('warriorAutoAuthRetryAfter',String(Date.now()+6*60*60*1000));await login({prompt:'none',auto:true})}return false}setNotesConnection('syncing');await flushDrawingCloud();if(notesBusyWriting())return false;if(forcePull&&(await noteAll('pages')).some(notePageNeedsBackup))await flushDrawingCloud();if((forcePull||Date.now()-notesPullAt>45000)&&!drawing){await restoreCloudNotes({background:true});notesPullAt=Date.now()}if(notesBusyWriting())return false;const remaining=await refreshNoteSafety();setNotesConnection(remaining?'pending':'connected');if(notesScreen==='library')await renderNotebookLibrary();return true})().catch(e=>{setNotesConnection(navigator.onLine?'error':'offline',String(e.message||e));log('notes-connect-error',{error:String(e.message||e)});return false});try{return await notesConnectionBusy}finally{notesConnectionBusy=null}
}
async function reconnectNotes(){if(!navigator.onLine){setNotesConnection('offline');return}if(/403|Reconnect Microsoft|sign-in expired/i.test(notesConnectionError)||!await accessToken()){await login({prompt:'select_account'});return}await connectNotes({forcePull:true})}

function b64Text(s){const bytes=new TextEncoder().encode(String(s));let bin='';for(const b of bytes)bin+=String.fromCharCode(b);return btoa(bin).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')}
function noteFileName(p){return `whn2.${b64Text(p.courseKey)}.${p.dateKey}.${p.pageId}.r${p.rev}.${Date.now()}.d${b64Text(meta.deviceId)}.json`}
function graphPath(parts){return parts.filter(Boolean).map(x=>encodeURIComponent(x)).join('/')}
function notesFolderParts(){return [...String(cfg.folder||'').split('/').filter(Boolean),NOTES_FOLDER]}
async function ensureNotesFolder(){const parts=String(cfg.folder||'').split('/').filter(Boolean),parent=`/me/drive/root:/${graphPath(parts)}:/children`,target=`/me/drive/root:/${graphPath([...parts,NOTES_FOLDER])}`;let r=await graph(target);if(r.ok)return; if(r.status!==404)throw new Error(`Notes folder check failed (${r.status})`);r=await graph(parent,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:NOTES_FOLDER,folder:{},'@microsoft.graph.conflictBehavior':'fail'})});if(!r.ok&&r.status!==409)throw new Error(`Could not create notes backup folder (${r.status})`)}
async function ensureNotesAssetsFolder(){await ensureNotesFolder();const parent=`/me/drive/root:/${graphPath(notesFolderParts())}:/children`,target=`/me/drive/root:/${graphPath([...notesFolderParts(),NOTES_ASSETS_FOLDER])}`;let r=await graph(target);if(r.ok)return;if(r.status!==404)throw new Error(`Notes asset folder check failed (${r.status})`);r=await graph(parent,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:NOTES_ASSETS_FOLDER,folder:{},'@microsoft.graph.conflictBehavior':'fail'})});if(!r.ok&&r.status!==409)throw new Error(`Could not create note assets folder (${r.status})`)}
async function uploadAsset(a){if(!a?.blob)return;await ensureNotesAssetsFolder();const name=assetCloudName(a),path=`/me/drive/root:/${graphPath([...notesFolderParts(),NOTES_ASSETS_FOLDER,name])}:/content`;const r=await graph(path,{method:'PUT',headers:{'Content-Type':a.type||'application/octet-stream'},body:a.blob});if(!r.ok)throw new Error(`Attachment backup failed (${r.status})`);const latest=await noteGet('assets',a.id);if(latest){latest.dirty=false;latest.cloudBackedAt=new Date().toISOString();latest.cloudName=name;await notePut('assets',latest)}}
async function uploadPageSnapshot(p){await ensureNotesFolder();const path=`/me/drive/root:/${graphPath([...notesFolderParts(),noteFileName(p)])}:/content`;const payload={schema:3,type:'warrior-drawing-page',appVersion:APP_VERSION,deviceId:meta.deviceId,exportedAt:new Date().toISOString(),page:p};const r=await graph(path,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});if(!r.ok)throw new Error(`Drawing backup failed (${r.status})`)}
function noteContentSignature(p){return JSON.stringify({strokes:p.strokes||[],images:p.images||[],attachments:p.attachments||[],paper:p.paper,title:p.notebookTitle,subject:p.notebookSubject,folder:p.notebookFolder,sort:p.notebookOrder,text:p.typedText,pageOrder:p.order,pageDeletedAt:p.pageDeletedAt||null,notebookCover:p.notebookCover,notebookPinned:!!p.notebookPinned,bookmarked:!!p.bookmarked,pdfSource:p.pdfSource,notebookKind:p.notebookKind,subjectReferences:p.subjectReferences,reviewClearedAt:p.reviewClearedAt,deletedAt:p.notebookDeletedAt||null,restoredAt:p.notebookRestoredAt||null})}
async function markPageBackedUp(snapshot){const db=await noteDb();return new Promise((resolve,reject)=>{let result=null;const tx=db.transaction('pages','readwrite'),store=tx.objectStore('pages'),get=store.get(snapshot.key);get.onsuccess=()=>{const p=get.result;if(p&&Number(p.rev)===Number(snapshot.rev)&&noteContentSignature(p)===noteContentSignature(snapshot)){p.dirty=false;p.cloudRev=p.rev;p.cloudBackedAt=new Date().toISOString();store.put(p);result=p}};tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||new Error('Backup acknowledgement aborted'))})}
async function finishNoteBackupStatus(){if(notesScreen==='library')await renderNotebookLibrary();const remaining=await refreshNoteSafety();if(remaining)scheduleNoteCloud(3000);setNotesConnection(remaining?'pending':'connected');return remaining}
async function flushDrawingCloud(){
  if(notesBusyWriting()){scheduleNoteCloud(1500);return false}
  if(noteCloudBusy)return noteCloudBusy;
  noteCloudBusy=(async()=>{
    if(activePageChanged&&!drawing)await saveActiveDrawing({cloud:false});await noteSaveQueue;
    const token=await accessToken();if(!token){setNotesConnection(navigator.onLine?'auth':'offline');await refreshNoteSafety();return false}
    const deferBackup=()=>{
      if(!notesBusyWriting())return false;
      scheduleNoteCloud(1500);return true;
    };
    if(deferBackup())return false;
    const assets=(await noteAll('assets')).filter(noteAssetNeedsBackup);
    if(deferBackup())return false;
    const pages=(await noteAll('pages')).filter(notePageNeedsBackup);
    if(deferBackup())return false;
    if(!assets.length&&!pages.length){const remaining=await finishNoteBackupStatus();return !remaining}
    noteStatus(`Backing up ${assets.length+pages.length} items…`,'dirty');
    for(const a of assets){if(deferBackup())return false;await uploadAsset(a)}
    for(const p of pages){if(deferBackup())return false;await uploadPageSnapshot(p);const latest=await markPageBackedUp(p);
      if(latest){
        // Never replace the live drawing object: a pen may be adding an unsaved stroke.
        if(activePage?.key===latest.key&&!activePageChanged&&!drawing&&noteContentSignature(activePage)===noteContentSignature(p)){activePage.dirty=false;activePage.cloudRev=latest.rev;activePage.cloudBackedAt=latest.cloudBackedAt}
        const di=drawPages.findIndex(x=>x.key===latest.key);if(di>=0&&activePage?.key!==latest.key)drawPages[di]=structuredClone(latest);
      }
    }
    if(deferBackup())return false;
    const remaining=await finishNoteBackupStatus();$('#noteSafetyStatus').textContent=`Last notebook backup: ${new Date().toLocaleTimeString()} · ${assets.length} media`;return true
  })();try{return await noteCloudBusy}catch(e){setNotesConnection(navigator.onLine?'error':'offline',String(e.message||e));throw e}finally{noteCloudBusy=null}
}
async function listCloudNoteFiles(){await ensureNotesFolder();let url=`/me/drive/root:/${graphPath(notesFolderParts())}:/children?$top=200&$select=id,name,size,lastModifiedDateTime`,out=[];while(url){const r=await graph(url);if(!r.ok)throw new Error(`Note backup list failed (${r.status})`);const j=await r.json();out.push(...(j.value||[]));url=j['@odata.nextLink']||''}return out.filter(x=>/^whn2\./.test(x.name||''))}
async function ensurePageAssetsLocal(page){const items=[...(page?.images||[]),...(page?.attachments||[])];for(const it of items){if(!it?.assetId)continue;const has=await noteGet('assets',it.assetId);if(has?.blob)continue;const name=`wha2.${it.assetId}.${safeAssetExt(it.type,it.name)}`,path=`/me/drive/root:/${graphPath([...notesFolderParts(),NOTES_ASSETS_FOLDER,name])}:/content`;const r=await graph(path);if(!r.ok){log('note-asset-restore-missing',{assetId:it.assetId,status:r.status});continue}const blob=await r.blob();await notePut('assets',{id:it.assetId,blob,name:it.name||name,type:it.type||blob.type||'application/octet-stream',size:blob.size,cloudName:name,createdAt:new Date().toISOString(),dirty:false,cloudBackedAt:new Date().toISOString()})}}
async function fetchGraphDownload(id){const r=await graph(`/me/drive/items/${encodeURIComponent(id)}/content`);if(!r.ok)throw new Error(`Note restore failed (${r.status})`);return r.json()}
async function restoreCloudNotes({background=false}={}){
  if(notesBusyWriting())return{imported:0,conflicts:0,deferred:true};if(!background)await saveActiveDrawing({cloud:false});const context=`${drawCourse}::${drawDate}`;noteStatus('Checking OneDrive note revisions…','dirty');
  const files=await listCloudNoteFiles(),latest=new Map();
  for(const f of files){const m=String(f.name).match(/^whn2\.([^.]+)\.(\d{4}-\d{2}-\d{2})\.([^.]+)\.r(\d+)\.(\d+)(?:\.d([^.]+))?\.json$/);if(!m)continue;const k=`${m[1]}|${m[2]}|${m[3]}|${m[6]||'legacy'}`,rev=Number(m[4])||0,stamp=Number(m[5])||0,prev=latest.get(k);if(!prev||stamp>prev.stamp||(stamp===prev.stamp&&rev>prev.rev))latest.set(k,{rev,stamp,file:f})}
  const remotePages=new Map();for(const item of latest.values()){const snap=await fetchGraphDownload(item.file.id),rp=snap?.page;if(!rp?.key||!Array.isArray(rp.strokes))continue;const prior=remotePages.get(rp.key),time=Date.parse(rp.updatedAt||0)||0;if(!prior||time>prior.time||(time===prior.time&&item.stamp>prior.stamp))remotePages.set(rp.key,{...item,snap,time})}
  let imported=0,conflicts=0;
  for(const {snap,stamp,time} of remotePages.values()){
    const rp=snap.page;await ensurePageAssetsLocal(rp);let lp=await noteGet('pages',rp.key);if(activePage?.key===rp.key&&(drawing||activePageChanged))lp={...structuredClone(activePage),dirty:true};const backedAt=new Date().toISOString();
    if(!lp){rp.dirty=false;rp.cloudRev=rp.rev;rp.cloudBackedAt=backedAt;await notePut('pages',rp);await mirrorNoteToDisk(rp);imported++;continue}
    const differs=noteContentSignature(lp)!==noteContentSignature(rp),remoteNew=time>(Date.parse(lp.updatedAt||0)||0);if(!differs)continue;
    if(notePageNeedsBackup(lp)){if(!remoteNew)continue;const cp=structuredClone(rp),newId=`${rp.pageId}-conflict-${b64Text(snap.deviceId||'legacy')}-${rp.rev}-${stamp}`;cp.pageId=newId;cp.key=pageKey(cp.courseKey,cp.dateKey,newId);if(await noteGet('pages',cp.key))continue;cp.order=(Number(lp.order)||0)+.5;cp.dirty=false;cp.cloudRev=cp.rev;cp.cloudBackedAt=backedAt;cp.conflictCopy=true;await notePut('pages',cp);await mirrorNoteToDisk(cp);conflicts++}
    else if(remoteNew){await checkpointPage(lp);rp.dirty=false;rp.cloudRev=rp.rev;rp.cloudBackedAt=backedAt;await notePut('pages',rp);await mirrorNoteToDisk(rp);imported++}
  }
  // A notebook tombstone also covers unsynced blank sections generated on another device.
  const groupStates=new Map();for(const {snap} of remotePages.values()){const p=snap.page,eventAt=p.notebookDeletedAt||p.notebookRestoredAt;if(!eventAt)continue;const key=noteGroupKey(p),prev=groupStates.get(key);if(!prev||eventAt>prev.at)groupStates.set(key,{at:eventAt,deletedAt:p.notebookDeletedAt||null,restoredAt:p.notebookRestoredAt||null})}
  for(const p of await noteAll('pages')){const change=groupStates.get(noteGroupKey(p));if(!change)continue;const localEvent=p.notebookDeletedAt||p.notebookRestoredAt||'';if(localEvent>=change.at)continue;if(notePageNeedsBackup(p)&&(p.strokes?.length||p.images?.length||p.attachments?.length))continue;p.notebookDeletedAt=change.deletedAt;p.notebookRestoredAt=change.restoredAt;await notePut('pages',p);await mirrorNoteToDisk(p);imported++}
  if(notesScreen==='library')await renderNotebookLibrary();else if(context===`${drawCourse}::${drawDate}`&&!drawing&&!activePageChanged&&(imported||conflicts)){await ensurePages({preserveEditing:true});if(notesBusyWriting())return{imported,conflicts};loadNoteText();await renderDayChips();renderNotebookContext();if(drawPages.every(p=>p.notebookDeletedAt))await showNotebookFiles()}
  $('#noteSafetyStatus').textContent=`OneDrive sync complete · ${imported} updated · ${conflicts} conflict copies preserved`;await refreshNoteSafety();return{imported,conflicts}
}
function blobToDataUrl(blob){return new Promise((res,rej)=>{const fr=new FileReader();fr.onload=()=>res(fr.result);fr.onerror=()=>rej(fr.error);fr.readAsDataURL(blob)})}
function dataUrlToBlob(s){const [h,b]=String(s).split(','),m=String(h).match(/data:([^;]+)/),bin=atob(b||''),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);return new Blob([u],{type:m?.[1]||'application/octet-stream'})}
async function exportNotesBackup(){return exportNotebookFile({all:true})}
async function importNotesBackup(file){
  await finishNoteInteraction();const j=JSON.parse(await file.text());if(![2,3].includes(Number(j.schema))||!Array.isArray(j.pages))throw new Error('Unsupported notes backup');
  let assetCount=0;const assetRemap=new Map();
  for(const a0 of j.assets||[]){if(!a0?.id||!a0.dataUrl)continue;const old=await noteGet('assets',a0.id),incoming=dataUrlToBlob(a0.dataUrl);if(old?.blob){if(await blobToDataUrl(old.blob)===a0.dataUrl)continue;const id=`${a0.id}-import-${crypto.randomUUID?.()||Date.now()}`;assetRemap.set(a0.id,id)}const a={...a0,id:assetRemap.get(a0.id)||a0.id,blob:incoming,dirty:true};delete a.dataUrl;delete a.cloudName;a.size=a.blob.size;await notePut('assets',a);assetCount++}
  let count=0;for(const rp0 of j.pages){const rp=structuredClone(rp0);if(!rp?.key||!Array.isArray(rp.strokes))continue;rp.images=Array.isArray(rp.images)?rp.images:[];rp.attachments=Array.isArray(rp.attachments)?rp.attachments:[];for(const it of [...rp.images,...rp.attachments])if(assetRemap.has(it.assetId))it.assetId=assetRemap.get(it.assetId);const lp=await noteGet('pages',rp.key);
    if(lp&&noteContentSignature(lp)===noteContentSignature(rp))continue;
    // Imports never overwrite a different local file, including a clean newer original.
    if(lp){const id=`${rp.pageId}-import-${crypto.randomUUID?.()||Date.now()}`;rp.pageId=id;rp.key=pageKey(rp.courseKey,rp.dateKey,id);rp.order=(Number(lp.order)||0)+.4;rp.conflictCopy=true}
    rp.dirty=true;rp.rev=(Number(rp.rev)||0)+1;rp.updatedAt=new Date().toISOString();await notePut('pages',rp);await mirrorNoteToDisk(rp);count++
  }
  for(const r of j.revisions||[]){if(r?.id&&r.page?.key&&!await noteGet('revisions',r.id))await notePut('revisions',r)}
  for(const [course,days] of Object.entries(j.typedNotes||{}))for(const [date,record] of Object.entries(days||{})){if(!record?.text)continue;const current=state.study?.noteBooks?.[course]?.[date]?.text;if(current===record.text)continue;const p=makePage(course,date,999,{dirty:true});p.typedText=record.text;p.notebookTitle=`${courseOptions().find(([id])=>id===course)?.[1]||course} · imported text`;p.attachments=[{id:`text-${p.pageId}`,kind:'text',text:record.text,name:'Imported typed note',type:'text/plain',x:100,y:100,w:1200,h:600,fontSize:28,color:'#11151d',z:0}];p.rev=1;await notePut('pages',p);await mirrorNoteToDisk(p);count++}
  await switchDrawContext(drawCourse,drawDate);scheduleNoteCloud(600);$('#noteSafetyStatus').textContent=`Imported ${count} sections + ${assetCount} media · originals preserved`;if(notesScreen==='library')await renderNotebookLibrary()
}

function renderSetup(){cfg=loadJson(CFG_KEY,cfg);$('#clientIdInput').value=cfg.clientId||DEFAULT_MS_CLIENT_ID;$('#folderInput').value=cfg.folder||'WARRIOR HUB';$('#tenantInput').value=cfg.tenant||'common';$('#redirectUriText').textContent=redirectUri();getAccount().then(a=>$('#accountInfo').textContent=a?`Signed in: ${a.displayName||a.userPrincipalName||'Microsoft account'}`:'Not signed in').catch(()=>{});Promise.all([noteAll('pages'),noteAll('revisions'),noteAll('assets')]).then(([p,r,a])=>$('#noteSafetyStatus').textContent=`Local notebook: ${p.filter(pageHasContent).length} written sections · ${a.length} media · ${r.length} recovery checkpoints`).catch(()=>{})}


const forgeStudyContextKey='warrior-forge-study-context-v1';
function forgeStudyContext(){return loadJson(forgeStudyContextKey,{courseName:'',topic:''})}
function forgeStartPhone(){const context=forgeStudyContext();timer.phase=timer.phase||'work';timer.forgeActive={id:'phone-'+crypto.randomUUID(),startedAt:new Date().toISOString(),phase:timer.phase,title:timer.phase==='break'?'Перерва на телефоні':String(context.topic||context.courseName||'Навчання на телефоні').slice(0,180),courseName:String(context.courseName||'').slice(0,180),topic:String(context.topic||'').slice(0,300)};}
function forgeClosePhone(at=Date.now()){const active=timer.forgeActive;if(!active)return;const end=Math.min(at,Number(timer.endAt)||at);if(end>Date.parse(active.startedAt)){state.study=state.study||{};state.study.lifeForgeSegments=[...(state.study.lifeForgeSegments||[]).filter(x=>x.id!==active.id),{...active,endedAt:new Date(end).toISOString()}];markClock('study.lifeForgeSegments');saveLocalCloud();schedulePush(250);window.LifeForgeSourceBridge?.notify();}delete timer.forgeActive;saveJson(TIMER_KEY,timer);}
function forgeProjection(){const cut=(v,n=180)=>String(v??'').slice(0,n),number=v=>v===undefined?undefined:v===null?null:(typeof v==='number'||typeof v==='string'&&v.trim())&&Number.isFinite(Number(v))&&Math.abs(Number(v))<=1000000?Number(v):undefined;return {schedule:(state.schedule||[]).slice(0,60).map(x=>({id:cut(x.id,120),code:cut(x.code),title:cut(x.title),days:(x.days||[]).slice(0,7),startTime:x.startTime,endTime:x.endTime,startDate:x.startDate,endDate:x.endDate})),assignments:(state.assignments||[]).slice(0,600).map(x=>({id:cut(x.id,120),title:cut(x.title),dueAt:x.dueAt,courseName:cut(x.courseName),url:cut(x.url,1000),submitted:x.submitted,completed:x.completed,canvasSubmitted:x.canvasSubmitted,courseId:x.courseId==null?undefined:cut(x.courseId,120),courseCode:x.courseCode||(state.courses||[]).find(c=>x.courseId!=null&&String(c.id)===String(x.courseId))?.code,score:number(x.score),pointsPossible:x.pointsPossible==null?x.pointsPossible:Number(x.pointsPossible)>=0?number(x.pointsPossible):undefined,gradePercent:number(x.gradePercent),grade:x.grade===undefined?undefined:cut(x.grade,80),gradedAt:x.gradedAt,excused:x.excused===undefined?undefined:!!x.excused})),courses:(state.courses||[]).slice(0,60).map(({id,name,code})=>({id:id==null?undefined:cut(id,120),name:cut(name),code:cut(code)})),scheduleMeta:{term:state.scheduleMeta?.term,capturedAt:state.scheduleMeta?.capturedAt||null},sync:{canvas:{lastSync:state.sync?.canvas?.lastSync||null}},sessions:(state.study?.lifeForgeSegments||[]).slice(-5000)};}
function forgePhoneSetup(){const card=$('.timer-card');if(card&&!$('#forgeStudyTopic')){const context=forgeStudyContext(),row=document.createElement('div');row.style.cssText='flex-basis:100%;display:grid;gap:8px;margin-top:12px';const hint=document.createElement('small');hint.textContent='Для таймера телефона. При керуванні ПК тема береться зі Study Room.';row.append(hint);const subject=document.createElement('select');subject.id='forgeStudySubject';subject.setAttribute('aria-label','Предмет навчання');subject.append(new Option('Предмет навчання…',''));for(const [,name]of courseOptions())subject.append(new Option(name,name));subject.value=context.courseName;const topic=document.createElement('input');topic.id='forgeStudyTopic';topic.placeholder='Що вчу: тема або завдання';topic.maxLength=300;topic.value=context.topic;topic.setAttribute('aria-label','Тема навчання');const save=()=>saveJson(forgeStudyContextKey,{courseName:subject.value,topic:topic.value.trim()});subject.addEventListener('change',save);topic.addEventListener('input',save);row.append(subject,topic);card.style.flexWrap='wrap';card.append(row);}window.LifeForgeSourceBridge?.attach({kind:'warrior-hub',container:$('#view-setup'),getSnapshot:()=>{const at=Math.min(Date.now(),Math.max(meta.lastSyncAt||0,cloud?.updatedAt||0,...Object.values(meta.clocks||{}).map(Number)));return {deviceId:'hub-mobile-'+meta.deviceId,revision:at,sourceAt:at,payload:forgeProjection()};}});}

function forgeRefreshSubjects(){const subject=$('#forgeStudySubject');if(!subject)return;const saved=subject.value||forgeStudyContext().courseName;subject.replaceChildren(subject.options[0],...courseOptions().map(([,name])=>new Option(name,name)));if(saved&&[...subject.options].some(o=>o.value===saved))subject.value=saved;}

function timerRemaining(){return timer.running?Math.max(0,timer.endAt-Date.now()):Math.max(0,timer.remainingMs||0)}
function renderTimer(){
  if(timer.running&&timerRemaining()<=0){forgeClosePhone(timer.endAt);const phase=timer.phase==='break'?'work':'break';timer={remainingMs:(phase==='break'?10:50)*60*1000,running:false,endAt:0,phase};saveJson(TIMER_KEY,timer)}
  const live=remoteIsFresh();
  const time=remoteTime(live?remoteRemaining():timerRemaining());
  const action=(live?remoteLive.study?.running:timer.running)?'Pause':'Start';
  const el=$('#timerText'),btn=$('#timerToggle');
  if(el&&el.textContent!==time)el.textContent=time;
  if(btn&&btn.textContent!==action)btn.textContent=action;
}
function startTimerLoop(){clearInterval(timerHandle);timerHandle=setInterval(()=>{if(timer.running&&timerRemaining()<=0)renderTimer();if(currentView==='today')renderTimer();if(currentView==='study')renderRemoteStudy()},500)}
function toggleTimer(){if(remoteIsFresh()){sendRemoteCommand(`study.${remoteLive.study?.running?'pause':'start'}`).catch(()=>{});return}if(timer.running){forgeClosePhone();timer.remainingMs=timerRemaining();timer.running=false;timer.endAt=0}else{timer.running=true;forgeStartPhone();timer.endAt=Date.now()+Math.max(1000,timer.remainingMs||50*60*1000)}saveJson(TIMER_KEY,timer);renderTimer()}
function resetTimer(){if(remoteIsFresh()){sendRemoteCommand('study.reset').catch(()=>{});return}forgeClosePhone();timer={remainingMs:50*60*1000,running:false,endAt:0,phase:'work'};saveJson(TIMER_KEY,timer);renderTimer()}

function trackedPaths(s={}){const out=[];for(const key of Object.keys(s||{})){if(key==='sync')continue;if(['study','settings','previewRead'].includes(key)&&s[key]&&typeof s[key]==='object'&&!Array.isArray(s[key]))for(const sk of Object.keys(s[key]))if(key!=='study'||sk!=='lifeForgeActive')out.push(`${key}.${sk}`);else out.push(key)}return out}
function getPath(o,p){return p.split('.').reduce((v,k)=>v==null?undefined:v[k],o)}
function setPath(o,p,v){const ps=p.split('.');let c=o;for(let i=0;i<ps.length-1;i++){if(!c[ps[i]]||typeof c[ps[i]]!=='object'||Array.isArray(c[ps[i]]))c[ps[i]]={};c=c[ps[i]]}c[ps.at(-1)]=structuredClone(v)}
function markClock(path){meta.clocks=meta.clocks||{};meta.clocks[path]=Date.now();saveJson(META_KEY,meta)}
function merge(local,remote,localClocks,remoteClocks,remoteUpdated){const out=structuredClone(local||{}),paths=new Set([...trackedPaths(local||{}),...trackedPaths(remote||{}),...Object.keys(localClocks||{}),...Object.keys(remoteClocks||{})]),clocks={...(remoteClocks||{}),...(localClocks||{})};for(const p of paths){const lv=getPath(local,p),rv=getPath(remote,p);if(typeof rv==='undefined'||p==='study.lifeForgeActive')continue;if(typeof lv==='undefined'){setPath(out,p,rv);clocks[p]=Number(remoteClocks?.[p]||remoteUpdated||0);continue}if(p==='study.lifeForgeSegments'&&Array.isArray(lv)&&Array.isArray(rv)){const union=new Map();for(const item of [...lv,...rv])if(item?.id&&!union.has(item.id))union.set(item.id,item);setPath(out,p,[...union.values()].sort((a,b)=>Date.parse(a.startedAt)-Date.parse(b.startedAt)));clocks[p]=Math.max(Number(localClocks?.[p]||0),Number(remoteClocks?.[p]||0));continue}if(p==='study.noteBooks'){setPath(out,p,mergeNoteBooks(lv,rv));clocks[p]=Math.max(Number(localClocks?.[p]||0),Number(remoteClocks?.[p]||0),Number(remoteUpdated||0));continue}if(p==='todos'&&Array.isArray(lv)&&Array.isArray(rv)){const m=new Map();for(const raw of [...lv,...rv]){if(!raw?.id)continue;const prev=m.get(String(raw.id)),ts=Date.parse(raw.updatedAt||raw.createdAt||0)||0,pts=prev?(Date.parse(prev.updatedAt||prev.createdAt||0)||0):-1;if(!prev||ts>=pts)m.set(String(raw.id),structuredClone(raw))}setPath(out,p,[...m.values()]);clocks[p]=Math.max(Number(localClocks?.[p]||0),Number(remoteClocks?.[p]||0),Number(remoteUpdated||0));continue}const lc=Number(localClocks?.[p]||0),rc=Number(remoteClocks?.[p]||0);if(rc>lc)setPath(out,p,rv);clocks[p]=Math.max(lc,rc)}return{state:out,clocks}}
function saveLocalCloud(){state=globalThis.WarriorCourseRules?.apply(state)||state;cloud=cloud||{schema:SCHEMA,app:'Warrior Hub',version:APP_VERSION,updatedAt:Date.now(),deviceId:meta.deviceId,clocks:meta.clocks||{},warriorState:{}};cloud.warriorState=state;cloud.clocks=meta.clocks||{};saveJson(CACHE_KEY,cloud);saveJson(META_KEY,meta);renderStatus()}

function redirectUri(){let p=location.pathname;if(p.endsWith('index.html'))p=p.slice(0,-10);if(!p.endsWith('/'))p+='/';return `${location.origin}${p}`}
function b64url(bytes){return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')}
function rand(n=64){const a=new Uint8Array(n);crypto.getRandomValues(a);return b64url(a)}
async function sha256(s){return crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))}
const AUTH_DB='warrior-mobile-auth-v01';
function authDb(){return new Promise((res,rej)=>{const r=indexedDB.open(AUTH_DB,1);r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('kv'))r.result.createObjectStore('kv')};r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)})}
async function authGet(k){const db=await authDb();try{return await new Promise((res,rej)=>{const r=db.transaction('kv','readonly').objectStore('kv').get(k);r.onsuccess=()=>res(r.result||null);r.onerror=()=>rej(r.error)})}finally{db.close()}}
async function authSet(k,v){const db=await authDb();try{await new Promise((res,rej)=>{const tx=db.transaction('kv','readwrite');tx.objectStore('kv').put(v,k);tx.oncomplete=res;tx.onerror=()=>rej(tx.error||new Error('Local database write failed'));tx.onabort=()=>rej(tx.error||new Error('Local database transaction aborted'))})}finally{db.close()}}
async function authClear(){const db=await authDb();try{await new Promise((res,rej)=>{const tx=db.transaction('kv','readwrite');tx.objectStore('kv').clear();tx.oncomplete=res;tx.onerror=()=>rej(tx.error||new Error('Local database write failed'));tx.onabort=()=>rej(tx.error||new Error('Local database transaction aborted'))})}finally{db.close()}}
async function login({prompt='select_account',auto=false}={}){await finishNoteInteraction();sessionStorage.setItem('warriorAuthReturnView',currentView);if(currentView==='notes'&&notesScreen==='editor')sessionStorage.setItem('warriorAuthReturnNotebook',`${drawCourse}::${drawDate}`);else sessionStorage.removeItem('warriorAuthReturnNotebook');cfg=loadJson(CFG_KEY,cfg);if(!cfg.clientId){cfg={...cfg,clientId:DEFAULT_MS_CLIENT_ID};saveJson(CFG_KEY,cfg)}if(!cfg.clientId){setView('setup');renderStatus({kind:'error',text:'Enter Microsoft client ID first'});return}const verifier=rand(64),challenge=b64url(await sha256(verifier)),stateId=rand(24);sessionStorage.setItem('pkceVerifier',verifier);sessionStorage.setItem('oauthState',stateId);const u=new URL(`https://login.microsoftonline.com/${encodeURIComponent(cfg.tenant||'common')}/oauth2/v2.0/authorize`);u.search=new URLSearchParams({client_id:cfg.clientId,response_type:'code',redirect_uri:redirectUri(),response_mode:'query',scope:AUTH_SCOPES,state:stateId,code_challenge:challenge,code_challenge_method:'S256',prompt}).toString();const saved=await authGet('tokens');if(saved?.login_hint)u.searchParams.set('login_hint',saved.login_hint);if(auto)sessionStorage.setItem('warriorAutoAuth','1');location.href=u.toString()}
async function handleOAuthCallback(){const q=new URLSearchParams(location.search),code=q.get('code'),err=q.get('error');if(err){const wasAuto=sessionStorage.getItem('warriorAutoAuth')==='1';sessionStorage.removeItem('warriorAutoAuth');if(wasAuto){localStorage.setItem('warriorAutoAuthRetryAfter',String(Date.now()+6*60*60*1000));renderStatus({text:'Microsoft needs one tap to reconnect · open Setup'})}else renderStatus({kind:'error',text:`Microsoft login: ${q.get('error_description')||err}`});history.replaceState({},'',redirectUri()+(sessionStorage.getItem('warriorAuthReturnView')==='notes'?'#notes':''));return}if(!code)return;const st=q.get('state'),expected=sessionStorage.getItem('oauthState'),verifier=sessionStorage.getItem('pkceVerifier');if(!verifier||st!==expected)throw new Error('OAuth state mismatch');cfg=loadJson(CFG_KEY,cfg);const body=new URLSearchParams({client_id:cfg.clientId,grant_type:'authorization_code',code,redirect_uri:redirectUri(),code_verifier:verifier,scope:AUTH_SCOPES});const r=await fetch(`https://login.microsoftonline.com/${encodeURIComponent(cfg.tenant||'common')}/oauth2/v2.0/token`,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body});const tok=await r.json();if(!r.ok)throw new Error(tok.error_description||tok.error||'Token exchange failed');await storeTokens(tok);sessionStorage.removeItem('warriorAutoAuth');localStorage.removeItem('warriorAutoAuthRetryAfter');history.replaceState({},'',redirectUri()+(sessionStorage.getItem('warriorAuthReturnView')==='notes'?'#notes':''));}
async function storeTokens(tok){let loginHint='';try{const payload=JSON.parse(atob(tok.id_token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));loginHint=payload.preferred_username||payload.email||''}catch(_){}const cur=await authGet('tokens')||{};await authSet('tokens',{...cur,...tok,login_hint:loginHint||cur.login_hint||'',expires_at:Date.now()+Math.max(60,Number(tok.expires_in||3600)-60)*1000})}
async function accessToken(){if(notesAuthRefresh)return notesAuthRefresh;notesAuthRefresh=(async()=>{const t=await authGet('tokens');if(t?.access_token&&Date.now()<Number(t.expires_at||0))return t.access_token;if(t?.refresh_token){cfg=loadJson(CFG_KEY,cfg);const body=new URLSearchParams({client_id:cfg.clientId||DEFAULT_MS_CLIENT_ID,grant_type:'refresh_token',refresh_token:t.refresh_token,redirect_uri:redirectUri(),scope:AUTH_SCOPES});const r=await fetch(`https://login.microsoftonline.com/${encodeURIComponent(cfg.tenant||'common')}/oauth2/v2.0/token`,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body});const j=await r.json();if(r.ok){await storeTokens(j);return j.access_token}if(j.error==='invalid_grant'||j.error==='interaction_required'){await authSet('tokens',{...t,access_token:'',refresh_token:'',expires_at:0});setNotesConnection('auth')}}return null})();try{return await notesAuthRefresh}finally{notesAuthRefresh=null}}
async function graph(url,opts={}){let token=await accessToken();if(!token){setNotesConnection('auth');throw new Error('Reconnect Microsoft to sync notes')}const full=/^https?:/i.test(url)?url:`https://graph.microsoft.com/v1.0${url}`,send=()=>fetch(full,{...opts,headers:{Authorization:`Bearer ${token}`,...(opts.headers||{})}});let response=await send();if(response.status===401){const t=await authGet('tokens');if(t)await authSet('tokens',{...t,expires_at:0});token=await accessToken();if(!token){setNotesConnection('auth');throw new Error('Reconnect Microsoft to sync notes')}response=await send();if(response.status===401){setNotesConnection('auth');throw new Error('OneDrive sign-in expired. Reconnect Microsoft.')}}return response}
async function getAccount(){const t=await accessToken();if(!t)return null;const r=await graph('/me');return r.ok?r.json():null}
function rootFolderParts(){return String(cfg.folder||'').split('/').filter(Boolean)}
function legacyGraphFilePath(){return `/me/drive/root:/${graphPath([...rootFolderParts(),FILE_NAME])}:/content`}
function deviceFileName(){return `device-${String(meta.deviceId||'mobile').replace(/[^a-zA-Z0-9._-]/g,'_').slice(0,96)}.json`}
function deviceGraphFilePath(){return `/me/drive/root:/${graphPath([...rootFolderParts(),DEVICE_DIR,deviceFileName()])}:/content`}
async function ensureSyncDeviceFolder(){const parts=rootFolderParts(),parent=`/me/drive/root:/${graphPath(parts)}:/children`,target=`/me/drive/root:/${graphPath([...parts,DEVICE_DIR])}`;let r=await graph(target);if(r.ok)return;if(r.status!==404)throw new Error(`Sync folder check failed (${r.status})`);r=await graph(parent,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:DEVICE_DIR,folder:{},'@microsoft.graph.conflictBehavior':'fail'})});if(!r.ok&&r.status!==409)throw new Error(`Could not create conflict-safe sync folder (${r.status})`)}
async function fetchJsonContent(url,{quiet=false}={}){const r=await graph(url,{cache:'no-store'});if(r.status===404&&quiet)return null;if(!r.ok){if(quiet)return null;throw new Error(`OneDrive read failed (${r.status})`)}const j=await r.json();if(Number(j.schema)!==SCHEMA||!j.warriorState){if(quiet)return null;throw new Error('Unsupported Warrior Hub sync file')}return j}
async function listDeviceSnapshots(){const out=[];const target=`/me/drive/root:/${graphPath([...rootFolderParts(),DEVICE_DIR])}`;let test=await graph(target);if(test.status===404)return out;if(!test.ok)throw new Error(`OneDrive device folder read failed (${test.status})`);let url=`${target}:/children?$top=200&$select=id,name,size,lastModifiedDateTime`;while(url){const r=await graph(url);if(!r.ok)throw new Error(`OneDrive device list failed (${r.status})`);const j=await r.json();for(const f of j.value||[]){if(!/\.json$/i.test(f.name||''))continue;const data=await fetchJsonContent(`/me/drive/items/${encodeURIComponent(f.id)}/content`,{quiet:true});if(data)out.push(data)}url=j['@odata.nextLink']||''}return out}
async function fetchCloudSnapshots(){const out=[];const legacy=await fetchJsonContent(legacyGraphFilePath(),{quiet:true});if(legacy)out.push(legacy);out.push(...await listDeviceSnapshots());const seen=new Set(),dedup=[];for(const x of out){const k=`${x.deviceId||''}|${Number(x.updatedAt||0)}|${JSON.stringify(x.clocks||{}).length}|${JSON.stringify(x.warriorState||{}).length}`;if(seen.has(k))continue;seen.add(k);dedup.push(x)}dedup.sort((a,b)=>Number(a.updatedAt||0)-Number(b.updatedAt||0));return dedup}
async function writeDeviceCloud(payload){await ensureSyncDeviceFolder();const r=await graph(deviceGraphFilePath(),{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});if(!r.ok)throw new Error(`OneDrive device write failed (${r.status})`);return r.json().catch(()=>null)}
async function syncNow(){cfg=loadJson(CFG_KEY,cfg);$('#syncNowBtn').disabled=true;renderStatus({text:'OneDrive: conflict-safe syncing…'});try{const snapshots=await fetchCloudSnapshots(),local=state||{};let merged=local,clocks={...(meta.clocks||{})};for(const remote of snapshots){const res=merge(merged,remote.warriorState||{},clocks,remote.clocks||{},remote.updatedAt||0);merged=res.state;clocks=res.clocks}state=globalThis.WarriorCourseRules?.apply(merged)||merged;meta.clocks=clocks;const own=snapshots.find(x=>String(x.deviceId||'')===String(meta.deviceId||''));const changed=!own||JSON.stringify(state)!==JSON.stringify(own.warriorState||{})||JSON.stringify(meta.clocks)!==JSON.stringify(own.clocks||{});let payload=own||null;if(changed){payload={schema:SCHEMA,app:'Warrior Hub',syncMode:'device-shard-v1',version:`mobile-${APP_VERSION}`,updatedAt:Date.now(),deviceId:meta.deviceId,clocks:meta.clocks,warriorState:state};await writeDeviceCloud(payload)}if(!payload)payload={schema:SCHEMA,app:'Warrior Hub',version:`mobile-${APP_VERSION}`,updatedAt:Date.now(),deviceId:meta.deviceId,clocks:meta.clocks,warriorState:state};cloud=payload;meta.lastSyncAt=Date.now();meta.shardedSync=true;saveLocalCloud();renderAll();forgeRefreshSubjects();renderStatus({kind:'ok',text:`OneDrive conflict-safe sync · ${state.assignments?.length||0} assignments`});flushDrawingCloud().catch(e=>log('drawing-backup-after-sync',{error:String(e)}));window.LifeForgeSourceBridge?.notify();log('sync-success',{changed,updatedAt:payload.updatedAt,snapshotCount:snapshots.length,deviceFile:deviceFileName()})}catch(e){log('sync-error',{error:String(e.message||e)});renderStatus({kind:'error',text:String(e.message||e)})}finally{$('#syncNowBtn').disabled=false}}
function schedulePush(ms=1000){clearTimeout(pushTimer);pushTimer=setTimeout(syncNow,ms)}

/* ---------- v0.6 live desktop Study + Spotify remote ---------- */
function remoteFilePath(name){return `/me/drive/root:/${graphPath([...rootFolderParts(),name])}:/content`}
function remoteFolderPath(name){return `/me/drive/root:/${graphPath([...rootFolderParts(),name])}`}
function remoteIsFresh(){return !!remoteLive&&Date.now()-Number(remoteLive.at||0)<REMOTE_STALE_MS}
function predictStudy(raw={}){
  const nowAt=Date.now(),workMinutes=Math.max(1,Number(raw.workMinutes)||50),breakMinutes=Math.max(1,Number(raw.breakMinutes)||10),autoAdvance=raw.autoAdvance!==false;
  let phase=raw.phase==='break'?'break':'work',running=raw.running===true,cycles=Math.max(0,Number(raw.cycles)||0),endAt=Math.max(0,Number(raw.endAt)||0),remaining=Math.max(0,Number(raw.remainingMs)||0);
  if(running&&endAt){
    let guard=0;
    while(nowAt>=endAt&&guard++<24){
      const completed=phase;phase=completed==='work'?'break':'work';if(completed==='break')cycles++;
      remaining=(phase==='work'?workMinutes:breakMinutes)*60000;
      if(!autoAdvance){running=false;endAt=0;break}
      endAt+=remaining;
    }
    if(running&&endAt)remaining=Math.max(0,endAt-nowAt);
  }
  return {...raw,phase,running,cycles,endAt:endAt||null,remainingMs:remaining,workMinutes,breakMinutes,autoAdvance};
}
function remoteDisplayStudy(){if(remoteStudyOptimistic&&Date.now()-Number(remoteStudyOptimistic.at||0)<90000)return predictStudy(remoteStudyOptimistic.study||{});remoteStudyOptimistic=null;return predictStudy(remoteLive?.study||{})}
function remoteRemaining(){return Math.max(0,Number(remoteDisplayStudy().remainingMs)||0)}
function optimisticStudy(action){
  const s=remoteDisplayStudy(),nowAt=Date.now(),workMinutes=Math.max(1,Number(s.workMinutes)||50),breakMinutes=Math.max(1,Number(s.breakMinutes)||10);
  let next={...s};
  if(action==='study.start'){let remaining=Math.max(0,Number(s.remainingMs)||0);if(remaining<=0)remaining=(s.phase==='break'?breakMinutes:workMinutes)*60000;next={...s,running:true,remainingMs:remaining,endAt:nowAt+remaining}}
  else if(action==='study.pause'){next={...s,running:false,remainingMs:remoteRemaining(),endAt:null}}
  else if(action==='study.reset'){next={...s,phase:'work',running:false,cycles:0,remainingMs:workMinutes*60000,endAt:null}}
  else if(action==='study.skip'){const completed=s.phase==='break'?'break':'work',phase=completed==='work'?'break':'work',cycles=Math.max(0,Number(s.cycles)||0)+(completed==='break'?1:0),remaining=(phase==='work'?workMinutes:breakMinutes)*60000,running=s.autoAdvance!==false;next={...s,phase,cycles,running,remainingMs:remaining,endAt:running?nowAt+remaining:null}}
  remoteStudyOptimistic={action,at:nowAt,seq:'',study:next};renderRemoteStudy();
}
function reconcileStudyOptimistic(nextLive){
  if(!remoteStudyOptimistic)return;const o=remoteStudyOptimistic,s=nextLive?.study||{},age=Date.now()-Number(o.at||0),acked=o.seq&&String(nextLive?.lastCommandSeq||'')===String(o.seq),target=o.study||{};
  const matched=String(s.phase||'work')===String(target.phase||'work')&&Boolean(s.running)===Boolean(target.running)&&(o.action!=='study.reset'||Math.max(0,Number(s.cycles)||0)===0);
  if(acked||matched||age>90000)remoteStudyOptimistic=null;
}
function remoteTime(ms){const total=Math.max(0,Math.ceil(Number(ms||0)/1000)),m=Math.floor(total/60),s=total%60;return `${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`}
function remotePositionFor(p={}){const base=Math.max(0,Number(p.position)||0),dur=Math.max(0,Number(p.duration)||0),stamp=Number(p.at)||Date.now();const est=base+(p.playing&&p.progressConfirmed?Math.max(0,Date.now()-stamp)/1000:0);return dur?Math.min(dur,est):est}
function remoteDisplaySpotify(){if(remoteSpotifyOptimistic&&Date.now()-Number(remoteSpotifyOptimistic.at||0)<25000)return remoteSpotifyOptimistic.spotify||{};remoteSpotifyOptimistic=null;return remoteLive?.spotify||{}}
function remotePosition(){return remotePositionFor(remoteDisplaySpotify())}
function optimisticSpotify(action,payload={}){
  const actual=remoteLive?.spotify||{},shown=remoteDisplaySpotify(),nowAt=Date.now(),currentPos=remotePositionFor(shown),fromTrackId=String(actual.trackId||shown.trackId||'');
  let next={...shown,at:nowAt};
  if(action==='spotify.pause')next={...next,position:currentPos,playing:false,progressConfirmed:true,at:nowAt};
  else if(action==='spotify.resume'||action==='spotify.play')next={...next,position:currentPos,playing:true,progressConfirmed:true,at:nowAt};
  else if(action==='spotify.shuffle')next={...next,shuffleOn:!!payload.value,at:nowAt};
  else if(action==='spotify.previous'&&currentPos>3)next={...next,position:0,playing:true,progressConfirmed:true,at:nowAt};
  else if(action==='spotify.next'||action==='spotify.previous'){
    const preview=action==='spotify.next'?actual.nextPreview:actual.previousPreview;
    next=preview?.trackId?{...actual,...preview,trackId:String(preview.trackId||''),title:String(preview.title||'Switching track…'),artist:String(preview.artist||''),artwork:String(preview.artwork||''),position:0,duration:Math.max(0,Number(preview.duration)||0),playing:true,buffering:true,progressConfirmed:true,at:nowAt}:{...actual,trackId:'',title:'Switching track…',artist:'Waiting for desktop metadata…',artwork:'',position:0,duration:0,playing:true,buffering:true,progressConfirmed:true,at:nowAt};
  }
  remoteSpotifyOptimistic={action,at:nowAt,fromTrackId,seq:'',spotify:next};renderRemoteStudy();
}
function reconcileSpotifyOptimistic(nextLive){
  if(!remoteSpotifyOptimistic)return;const o=remoteSpotifyOptimistic,p=nextLive?.spotify||{},age=Date.now()-Number(o.at||0),acked=o.seq&&String(nextLive?.lastCommandSeq||'')===String(o.seq);
  const trackChanged=String(p.trackId||'')&&String(p.trackId||'')!==String(o.fromTrackId||'');
  const stateMatched=(o.action==='spotify.pause'&&p.playing===false)||(o.action==='spotify.resume'&&p.playing===true)||(o.action==='spotify.shuffle'&&p.shuffleOn===o.spotify?.shuffleOn);
  if(trackChanged||stateMatched||acked||age>25000)remoteSpotifyOptimistic=null;
}
async function fetchRemoteLive({quiet=true}={}){if(remoteFetchBusy)return remoteLive;remoteFetchBusy=true;try{const r=await graph(remoteFilePath(REMOTE_LIVE_FILE),{cache:'no-store'});if(r.status===404){remoteLive=null;remoteLastError='Desktop bridge has not published yet';return null}if(!r.ok)throw new Error(`Desktop bridge read failed (${r.status})`);const j=await r.json();const nextLive=j?.type==='warrior-mobile-live'?j:null;reconcileStudyOptimistic(nextLive);reconcileSpotifyOptimistic(nextLive);remoteLive=nextLive;remoteLastError='';if(currentView==='study')renderRemoteStudy();if(currentView==='today')renderTimer();return remoteLive}catch(e){remoteLastError=String(e.message||e);if(!quiet)renderStatus({kind:'error',text:remoteLastError});return null}finally{remoteFetchBusy=false}}
async function ensureRemoteCommandFolder(){if(remoteCommandFolderReady)return;const target=remoteFolderPath(REMOTE_COMMAND_DIR),parent=`/me/drive/root:/${graphPath(rootFolderParts())}:/children`;let r=await graph(target);if(r.ok){remoteCommandFolderReady=true;return}if(r.status!==404)throw new Error(`Remote command folder check failed (${r.status})`);r=await graph(parent,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:REMOTE_COMMAND_DIR,folder:{},'@microsoft.graph.conflictBehavior':'fail'})});if(!r.ok&&r.status!==409)throw new Error(`Could not create remote command folder (${r.status})`);remoteCommandFolderReady=true}
async function sendRemoteCommand(action,payload={}){if(remoteCommandBusy&&/^study\./.test(action))return false;const token=await accessToken();if(!token){setView('setup');renderStatus({kind:'error',text:'Sign in with Microsoft to control the desktop'});return false}if(/^study\./.test(action))remoteCommandBusy=true;try{await ensureRemoteCommandFolder();const seq=`${Date.now()}-${Math.random().toString(36).slice(2,9)}`,name=`cmd-${String(Date.now()).padStart(13,'0')}-${seq.slice(-7)}.json`;const cmd={schema:1,type:'warrior-mobile-command',seq,at:Date.now(),deviceId:meta.deviceId,action,payload};const path=`/me/drive/root:/${graphPath([...rootFolderParts(),REMOTE_COMMAND_DIR,name])}:/content`;const r=await graph(path,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(cmd)});if(!r.ok)throw new Error(`Remote command failed (${r.status})`);setTimeout(()=>fetchRemoteLive().catch(()=>{}),180);return seq}catch(e){remoteLastError=String(e.message||e);renderRemoteStudy();return false}finally{remoteCommandBusy=false}}
function spotifyUiTime(sec){const s=Math.max(0,Math.floor(Number(sec)||0)),m=Math.floor(s/60);return `${m}:${String(s%60).padStart(2,'0')}`}
function renderRemoteStudy(){const online=remoteIsFresh(),linked=!!remoteLive,s=remoteDisplayStudy(),p=remoteDisplaySpotify(),phase=s.phase==='break'?'BREAK':'FOCUS',remaining=remoteRemaining();const status=$('#remoteDesktopStatus');if(status){status.textContent=online?'Desktop connected':linked?'Desktop syncing…':(remoteLastError||'Waiting for desktop…');status.className=`remote-status ${linked?'online':'offline'}`}const phaseEl=$('#remotePhase');if(phaseEl)phaseEl.textContent=phase;const timeEl=$('#remoteTimerText');if(timeEl)timeEl.textContent=linked?remoteTime(remaining):'--:--';const cycle=$('#remoteCycle');if(cycle)cycle.textContent=linked?`Cycle ${Math.max(0,Number(s.cycles)||0)+1} · ${s.autoAdvance===false?'manual next':'auto advance'}`:'Open Warrior Hub on your PC and keep OneDrive connected.';const toggle=$('#remoteTimerToggle');if(toggle){toggle.textContent=s.running?'Pause':'Start';toggle.disabled=!linked}const skip=$('#remoteTimerSkip'),reset=$('#remoteTimerReset');if(skip)skip.disabled=!linked;if(reset)reset.disabled=!linked;const playerCard=$('.remote-player-card');if(playerCard)playerCard.classList.toggle('optimistic',!!remoteSpotifyOptimistic);const art=$('#remoteSpotifyArt'),artwork=p.artwork||'';if(art&&art.dataset.artwork!==artwork){art.dataset.artwork=artwork;art.innerHTML=artwork?`<img src="${esc(artwork)}" alt="">`:'♫'}const title=$('#remoteSpotifyTitle');if(title)title.textContent=p.title||'Spotify on desktop';const artist=$('#remoteSpotifyArtist');if(artist)artist.textContent=p.artist||(linked?'Waiting for track metadata…':'Desktop offline');const dur=Math.max(0,Number(p.duration)||0),pos=remotePosition(),pct=dur?Math.max(0,Math.min(100,pos/dur*100)):0,fill=$('#remoteSpotifyProgressFill');if(fill)fill.style.width=`${pct}%`;const t=$('#remoteSpotifyTime');if(t)t.textContent=dur?`${spotifyUiTime(pos)} · −${spotifyUiTime(Math.max(0,dur-pos))}`:'';const play=$('#remoteSpotifyToggle');if(play){play.textContent=p.playing?'Ⅱ':'▶';play.disabled=false}const prev=$('#remoteSpotifyPrev'),next=$('#remoteSpotifyNext'),shuffle=$('#remoteSpotifyShuffle');if(prev)prev.disabled=false;if(next)next.disabled=false;if(shuffle){shuffle.disabled=false;shuffle.classList.toggle('active',!!p.shuffleOn);shuffle.textContent=p.shuffleOn?'Shuffle On':'Shuffle'}document.body.classList.toggle('remote-break',linked&&s.phase==='break')}
function startRemotePolling(){
  clearInterval(remotePollTimer);
  let lastPoll=0;
  const poll=()=>{
    if(document.hidden)return;
    const now=Date.now();
    if(currentView!=='study'&&(currentView!=='today'||now-lastPoll<3000))return;
    lastPoll=now;fetchRemoteLive().catch(()=>{});
  };
  remotePollTimer=setInterval(poll,REMOTE_POLL_MS);
  poll();
}
function vapidKeyBytes(s){let b=String(s).replace(/-/g,'+').replace(/_/g,'/');while(b.length%4)b+='=';const raw=atob(b),out=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)out[i]=raw.charCodeAt(i);return out}
async function pushSubscription(){if(!('serviceWorker'in navigator)||!('PushManager'in window))return null;const reg=await navigator.serviceWorker.ready;return reg.pushManager.getSubscription()}
async function savePushSubscription(sub){if(!sub)return false;const token=await accessToken();if(!token)throw new Error('Sign in with Microsoft first');const body={schema:1,type:'warrior-mobile-push',appVersion:APP_VERSION,deviceId:meta.deviceId,at:Date.now(),subscription:sub.toJSON()};const r=await graph(remoteFilePath(REMOTE_PUSH_FILE),{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});if(!r.ok)throw new Error(`Phone alert registration failed (${r.status})`);return true}
async function enablePhoneAlerts(){const status=$('#phoneAlertsStatus'),btn=$('#enablePhoneAlertsBtn');if(btn)btn.disabled=true;try{if(!window.isSecureContext||!('serviceWorker'in navigator)||!('PushManager'in window)||!('Notification'in window))throw new Error('Web Push is not available here. Open the installed Home Screen app.');if(Notification.permission!=='granted'){const p=await Notification.requestPermission();if(p!=='granted')throw new Error('Notifications were not allowed')}const reg=await navigator.serviceWorker.ready;let sub=await reg.pushManager.getSubscription();if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:vapidKeyBytes(MOBILE_VAPID_PUBLIC_KEY)});await savePushSubscription(sub);if(status)status.textContent='Phone alerts ON · Focus/Break can notify while the app is closed';if(btn)btn.textContent='Refresh phone alerts'}catch(e){if(status)status.textContent=String(e.message||e)}finally{if(btn)btn.disabled=false}}
async function refreshPhoneAlertStatus(){const status=$('#phoneAlertsStatus'),btn=$('#enablePhoneAlertsBtn');if(!status||!btn)return;if(!('PushManager'in window)||!('Notification'in window)){status.textContent='Push alerts unsupported here';btn.disabled=true;return}const sub=await pushSubscription().catch(()=>null);if(Notification.permission==='granted'&&sub){status.textContent='Phone alerts ON';btn.textContent='Refresh phone alerts';if(await accessToken())savePushSubscription(sub).catch(()=>{})}else{status.textContent=Notification.permission==='denied'?'Notifications are blocked in iOS settings':'Enable once for Focus/Break alerts while closed';btn.textContent='Enable phone alerts'}}


function bind(){
  bindNotePalmProtection();
  const nav=$('.tabs');nav?.addEventListener('click',e=>{const b=e.target.closest('.tab[data-view]');if(!b)return;e.preventDefault();setView(b.dataset.view)});$('#syncNowBtn').addEventListener('click',syncNow);
  $('#todoAddBtn')?.addEventListener('click',openTodoComposer);$('#todayTodoAdd')?.addEventListener('click',()=>{setView('todos');openTodoComposer()});$('#todoCancelBtn')?.addEventListener('click',closeTodoComposer);$('#todoSaveBtn')?.addEventListener('click',saveTodoComposer);$('#todoText')?.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();saveTodoComposer()}});
  document.addEventListener('click',e=>{const td=e.target.closest('[data-todo-toggle]');if(td){e.preventDefault();e.stopPropagation();toggleTodoMobile(td.dataset.todoToggle);return}const ts=e.target.closest('[data-todo-subadd]');if(ts){e.preventDefault();e.stopPropagation();addSubTodoMobile(ts.dataset.todoSubadd);return}const ad=e.target.closest('[data-assignment-done]');if(ad){e.preventDefault();e.stopPropagation();toggleAssignmentDoneMobile(ad.dataset.assignmentDone);return}});
$('#assignmentImportance').addEventListener('change',renderAssignments);$('#assignmentSort').addEventListener('change',renderAssignments);$('#assignmentFilter').addEventListener('change',renderAssignments);$('#assignmentSearch').addEventListener('input',renderAssignments);$('#calPrev').addEventListener('click',()=>{calCursor=new Date(calCursor.getFullYear(),calCursor.getMonth()-1,1);renderCalendar()});$('#calNext').addEventListener('click',()=>{calCursor=new Date(calCursor.getFullYear(),calCursor.getMonth()+1,1);renderCalendar()});$('#calendarGrid').addEventListener('click',e=>{const b=e.target.closest('[data-date]');if(b){calSelected=b.dataset.date;renderCalendar()}});$('#dayTabs').addEventListener('click',e=>{const b=e.target.closest('[data-day]');if(b){selectedDay=b.dataset.day;renderSchedule()}});
  $('#exitNotesBtn')?.addEventListener('click',()=>{if(notesScreen==='editor')showNotebookFiles().catch(e=>noteStatus(String(e),'error'));else setView('today')});$('#quickSyncNotesBtn')?.addEventListener('click',()=>connectNotes({forcePull:true}).catch(e=>noteStatus(String(e.message||e),'error')));$('#notesCourse').addEventListener('change',()=>switchDrawContext($('#notesCourse').value,drawDate));$('#notesDate').addEventListener('change',()=>switchDrawContext(drawCourse,$('#notesDate').value));$('#prevNoteDayBtn').addEventListener('click',()=>switchDrawContext(drawCourse,addDays(drawDate,-1)));$('#nextNoteDayBtn').addEventListener('click',()=>switchDrawContext(drawCourse,addDays(drawDate,1)));$('#todayNoteBtn').addEventListener('click',()=>switchDrawContext(drawCourse,localDateKey(new Date())));$('#noteDayChips').addEventListener('click',e=>{const b=e.target.closest('[data-note-date]');if(b)switchDrawContext(drawCourse,b.dataset.noteDate)});$('#prevCourseBtn').addEventListener('click',()=>cycleCourse(-1));$('#nextCourseBtn').addEventListener('click',()=>cycleCourse(1));
  bindFloatingNoteTools();
  $$('.draw-tool').forEach(b=>b.addEventListener('click',()=>{const tool=b.dataset.tool,popup=$('#noteToolPopover'),open=popup&&popup.hidden&&drawTool===tool&&['pen','pencil','highlighter','eraser'].includes(tool);selectNoteTool(tool);if(popup){popup.dataset.settingsTool=tool;popup.hidden=!open}}));$('#drawColor').addEventListener('input',e=>drawColor=e.target.value);$('#drawWidth').addEventListener('input',e=>drawWidth=Number(e.target.value)||4);$('#paperStyle').addEventListener('change',async e=>{if(!activePage)return;activePage.paper=e.target.value;activePageChanged=true;const c=activeCanvas();if(c)drawPageToCanvas(activePage,c);await saveActiveDrawing({checkpoint:true})});$('#fingerDrawBtn').addEventListener('click',()=>{fingerDraw=!fingerDraw;saveJson('warriorNotesTouchWritingV11',fingerDraw);updateCanvasInputMode()});$('#undoDrawBtn').addEventListener('click',undoDrawing);$('#redoDrawBtn').addEventListener('click',redoDrawing);
  $('#insertNoteItemBtn').addEventListener('click',openInsertSheet);$('#closeInsertBtn').addEventListener('click',closeInsertSheet);$('#closeInsertBackdrop').addEventListener('click',closeInsertSheet);$('#pickPhotosBtn').addEventListener('click',()=>$('#photoPickerInput').click());$('#takePhotoBtn').addEventListener('click',()=>$('#cameraPickerInput').click());$('#pickFilesBtn').addEventListener('click',()=>$('#noteFilePickerInput').click());$('#pasteImageBtn').addEventListener('click',pasteFromClipboard);$('#deleteItemBtn').addEventListener('click',deleteSelectedItem);$('#fitItemBtn').addEventListener('click',fitSelectedItem);$('#openItemBtn').addEventListener('click',()=>openSelectedItem().catch(e=>noteStatus(String(e.message||e),'error')));
  for(const [id,source] of [['photoPickerInput','photos'],['cameraPickerInput','camera'],['noteFilePickerInput','files']]){$(`#${id}`).addEventListener('change',e=>{const files=e.target.files;if(files?.length)insertFiles(files,{source}).catch(err=>noteStatus(String(err.message||err),'error'));e.target.value=''})}
  const vp=$('#drawingViewport');vp.addEventListener('dragover',e=>{e.preventDefault();vp.classList.add('drag-over')});vp.addEventListener('dragleave',()=>vp.classList.remove('drag-over'));vp.addEventListener('drop',e=>{e.preventDefault();vp.classList.remove('drag-over');if(e.dataTransfer?.files?.length)insertFiles(e.dataTransfer.files,{source:'drop'}).catch(err=>noteStatus(String(err.message||err),'error'))});document.addEventListener('paste',e=>{const files=[...(e.clipboardData?.files||[])].filter(f=>f.type.startsWith('image/'));if(files.length&&currentView==='notes'){e.preventDefault();insertFiles(files,{source:'paste-event'}).catch(err=>noteStatus(String(err.message||err),'error'))}});
  $('#saveNotesBtn').addEventListener('click',saveNote);$('#timerToggle').addEventListener('click',toggleTimer);$('#timerReset').addEventListener('click',resetTimer);const sendStudyRemoteAction=action=>{optimisticStudy(action);sendRemoteCommand(action).then(seq=>{if(remoteStudyOptimistic&&remoteStudyOptimistic.action===action)remoteStudyOptimistic.seq=String(seq||'');log('study-timer-command-result',{action,seq})}).catch(err=>{remoteStudyOptimistic=null;renderRemoteStudy();log('study-timer-command-error',{action,error:String(err)})})};$('#remoteTimerToggle')?.addEventListener('click',()=>sendStudyRemoteAction(`study.${remoteDisplayStudy().running?'pause':'start'}`));$('#remoteTimerSkip')?.addEventListener('click',()=>sendStudyRemoteAction('study.skip'));$('#remoteTimerReset')?.addEventListener('click',()=>sendStudyRemoteAction('study.reset'));const studyView=$('#view-study');let lastStudyRemoteTapAt=0,lastStudyRemoteTapId='';
  const studyRemoteTap=e=>{const b=e.target.closest?.('#remoteSpotifyPrev,#remoteSpotifyToggle,#remoteSpotifyNext,#remoteSpotifyShuffle');if(!b||!studyView?.contains(b))return;const now=Date.now();if(lastStudyRemoteTapId===b.id&&now-lastStudyRemoteTapAt<550){e.preventDefault();return}lastStudyRemoteTapAt=now;lastStudyRemoteTapId=b.id;e.preventDefault();e.stopPropagation();b.classList.add('tap-now');setTimeout(()=>b.classList.remove('tap-now'),180);let action='',payload={};if(b.id==='remoteSpotifyPrev')action='spotify.previous';else if(b.id==='remoteSpotifyNext')action='spotify.next';else if(b.id==='remoteSpotifyToggle')action=`spotify.${remoteLive?.spotify?.playing?'pause':'resume'}`;else if(b.id==='remoteSpotifyShuffle'){action='spotify.shuffle';payload={value:!remoteLive?.spotify?.shuffleOn}}log('study-remote-tap',{id:b.id,action,online:remoteIsFresh()});optimisticSpotify(action,payload);sendRemoteCommand(action,payload).then(seq=>{if(remoteSpotifyOptimistic&&remoteSpotifyOptimistic.action===action)remoteSpotifyOptimistic.seq=String(seq||'');log('study-remote-command-result',{id:b.id,action,seq})}).catch(err=>{remoteSpotifyOptimistic=null;renderRemoteStudy();log('study-remote-command-error',{id:b.id,action,error:String(err)})})};
  studyView?.addEventListener('pointerup',studyRemoteTap,{passive:false});studyView?.addEventListener('click',studyRemoteTap,false);$('#enablePhoneAlertsBtn')?.addEventListener('click',enablePhoneAlerts);$('#saveSetupBtn').addEventListener('click',()=>{cfg={clientId:$('#clientIdInput').value.trim()||DEFAULT_MS_CLIENT_ID,folder:$('#folderInput').value.trim()||'WARRIOR HUB',tenant:$('#tenantInput').value.trim()||'common'};saveJson(CFG_KEY,cfg);renderStatus({kind:'ok',text:'Setup saved'});renderSetup()});$('#loginBtn').addEventListener('click',()=>login());$('#logoutBtn').addEventListener('click',async()=>{await authClear();setNotesConnection('auth');renderSetup();renderStatus({text:'Signed out'})});$('#copyRedirectBtn').addEventListener('click',async()=>{await navigator.clipboard.writeText(redirectUri());$('#copyRedirectBtn').textContent='Copied';setTimeout(()=>$('#copyRedirectBtn').textContent='Copy',1000)});
  $('#backupNotesNowBtn').addEventListener('click',()=>flushDrawingCloud().catch(e=>$('#noteSafetyStatus').textContent=String(e.message||e)));$('#restoreCloudNotesBtn').addEventListener('click',()=>restoreCloudNotes().catch(e=>{$('#noteSafetyStatus').textContent=String(e.message||e);noteStatus('Restore error','error')}));$('#exportNotesBackupBtn').addEventListener('click',exportNotesBackup);$('#importNotesBackupInput').addEventListener('change',e=>{const f=e.target.files?.[0];if(f)importNotesBackup(f).catch(err=>$('#noteSafetyStatus').textContent=String(err.message||err));e.target.value=''});
  $('#exportMobileDebug').addEventListener('click',async()=>{const pages=await noteAll('pages').catch(()=>[]),assets=await noteAll('assets').catch(()=>[]);const blob=new Blob([JSON.stringify({app:'Warrior Hub Mobile',version:APP_VERSION,at:new Date().toISOString(),config:{...cfg,clientId:cfg.clientId?`${cfg.clientId.slice(0,6)}…`:''},meta,stateSummary:{assignments:state.assignments?.length||0,schedule:state.schedule?.length||0,courses:state.courses?.length||0,drawingPages:pages.length,dirtyDrawingPages:pages.filter(p=>p.dirty).length,noteAssets:assets.length,dirtyNoteAssets:assets.filter(a=>a.dirty).length},events:debug},null,2)],{type:'application/json'}),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`warrior-mobile-debug-${Date.now()}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)});
  document.body.addEventListener('click',e=>{const c=e.target.closest('[data-open]');if(c&&c.dataset.open)window.open(c.dataset.open,'_blank')});window.addEventListener('beforeunload',emergencyDrawingSnapshot);document.addEventListener('visibilitychange',()=>{if(document.hidden){stopNotebookMomentum();noteTouchPoints.clear();notePinch=null;noteGestureLocked=false;emergencyDrawingSnapshot();finishNoteInteraction().then(()=>flushDrawingCloud()).catch(()=>{})}})
}
function cycleCourse(delta){const opts=courseOptions(),i=Math.max(0,opts.findIndex(([id])=>id===drawCourse)),n=(i+delta+opts.length)%opts.length;switchDrawContext(opts[n][0],drawDate)}

async function importPDFToNotebook(file){
 if(noteReadOnly)return;await finishNoteInteraction();closeInsertSheet();
 const context={course:drawCourse,date:drawDate},rows=await pagesFor(drawCourse,drawDate),source=structuredClone(activePage),replaceEmpty=rows.length===1&&!source.strokes?.length&&!source.images?.length&&!source.attachments?.length&&!source.typedText?.trim(),after=rows.findIndex(p=>p.key===source.key),created=[],abort=new AbortController();
 const dialog=$('#pdfImportDialog');noteImportBusy=true;dialog.hidden=false;$('#cancelPdfImportBtn').onclick=()=>{abort.abort();dialog.hidden=true;noteImportBusy=false;recoverNoteInput();$('#pdfImportProgress').textContent='Import cancelled'};
 let failure;
 try{
  await WarriorPDFImport.render(file,{signal:abort.signal,onProgress:(n,total)=>$('#pdfImportProgress').textContent=`Importing page ${n} of ${total}…`,page:async(blob,info)=>{
   if(abort.signal.aborted)return;const asset=await createAssetFromFile(new File([blob],`${file.name} · ${info.index}.png`,{type:'image/png'}),{source:'pdf-import'}),p=makePage(context.course,context.date,0,{dirty:true}),scale=Math.min(CANVAS_W/info.width,CANVAS_H/info.height),w=info.width*scale,h=info.height*scale;
   Object.assign(p,{notebookTitle:source.notebookTitle,notebookSubject:source.notebookSubject,notebookFolder:source.notebookFolder,notebookCover:source.notebookCover,notebookPinned:source.notebookPinned,paper:'blank',pdfSource:{name:file.name,page:info.index},images:[{id:crypto.randomUUID(),assetId:asset.id,name:asset.name,type:'image/png',x:(CANVAS_W-w)/2,y:(CANVAS_H-h)/2,w,h,rotation:0,z:0,locked:true}]});
   p.order=(Number(source.order)||0)+(info.index/(info.total+1));await persistNotebookPage(p);created.push(p);
  }});
 }catch(e){failure=e}finally{dialog.hidden=true;noteImportBusy=false}
 if(created.length){
  if(replaceEmpty){source.pageDeletedAt=new Date().toISOString();await persistNotebookPage(source)}rows.splice(after+(replaceEmpty?0:1),replaceEmpty?1:0,...created);for(let i=0;i<rows.length;i++)if(rows[i].order!==i){rows[i].order=i;await persistNotebookPage(rows[i])}
  activePageIndex=rows.findIndex(p=>p.key===created[0].key);await ensurePages();await jumpNotebookPage(created[0].key);scheduleNoteCloud(900);
  noteStatus(`${created.length} PDF pages saved · write on them with Pen`);
 }
 if(failure)throw new Error(`${created.length?created.length+' pages were saved. ':''}PDF import: ${failure.message||failure}`);
}

// Notebook workspace controls (embedded into both app.js entry points).
let notebookFavoritesOnly=false;
let noteContinuousPaper=loadJson('warriorNotesContinuousPaper',false),noteReadOnly=false,selectionClipboard=null,selectedItemIds=new Set(),pagePanelEpoch=0,pagePanelTrash=false,lastRemovedPage=loadJson('warriorNotesLastRemovedPage','');
function selectedNoteObjects(){return [...(activePage?.images||[]),...(activePage?.attachments||[])].filter(it=>!it.locked&&(selectedItemIds.has(it.id)||it.id===selectedItemId))}
function selectedNoteStrokes(){return (activePage?.strokes||[]).filter(st=>selectedStrokeIds.has(st.id))}
function noteSelectionBounds(){return WarriorNotebookCore.bounds(selectedNoteStrokes(),selectedNoteObjects())}
function refreshSelectionBar(){const el=$('#noteSelectionBar');if(!el)return;el.hidden=!selectedStrokeIds.size&&!selectedNoteObjects().length;$('#noteSelectionCount').textContent=`${selectedStrokeIds.size+selectedNoteObjects().length} selected`}
async function commitNoteSelection(){activePageChanged=true;drawPageToCanvas(activePage,activeCanvas());updateItemTools();refreshSelectionBar();await saveActiveDrawing({checkpoint:true})}
async function editNoteSelection(action){
 if(noteReadOnly||!activePage)return;
 if(action==='copy'||action==='cut'){
  const strokes=selectedNoteStrokes(),items=selectedNoteObjects();if(!strokes.length&&!items.length)return;
  selectionClipboard=structuredClone({strokes,items});$('#pasteInkBtn').disabled=false;
  if(action==='cut')await deleteSelectedItem();return;
 }
 if(action==='paste'||action==='duplicate'){
  const copy=action==='duplicate'?{strokes:selectedNoteStrokes(),items:selectedNoteObjects()}:selectionClipboard;if(!copy)return;
  pushUndo();selectedStrokeIds.clear();selectedItemIds.clear();selectedItemId='';
  const fresh=structuredClone(copy);WarriorNotebookCore.transform(fresh.strokes,fresh.items,{dx:45,dy:45});
  for(const st of fresh.strokes){st.id=crypto.randomUUID();activePage.strokes.push(st);selectedStrokeIds.add(st.id)}
  for(const it of fresh.items){it.id=crypto.randomUUID();(it.assetId&&it.type?.startsWith('image/')?activePage.images:activePage.attachments).push(it);selectedItemIds.add(it.id)}
  drawTool='lasso';$$('.draw-tool').forEach(b=>b.classList.toggle('active',b.dataset.tool===drawTool));updateCanvasInputMode();await commitNoteSelection();return;
 }
 const strokes=selectedNoteStrokes(),items=selectedNoteObjects();if(!strokes.length&&!items.length)return;
 if(action==='delete'){await deleteSelectedItem();return}pushUndo();
 WarriorNotebookCore.transform(strokes,items,action==='larger'?{scale:1.1}:action==='smaller'?{scale:1/1.1}:action==='rotateLeft'?{angle:-15}:action==='rotateRight'?{angle:15}:action==='recolor'?{color:drawColor}:{});
 await commitNoteSelection();
}
async function persistNotebookPage(p){p.rev=(Number(p.rev)||0)+1;p.updatedAt=new Date().toISOString();p.dirty=true;journalDrawing(p);await notePut('pages',p);await mirrorNoteToDisk(p);clearDrawingJournal(p)}
async function jumpNotebookPage(key){
 await finishNoteInteraction();const p=await noteGet('pages',key);if(!p||p.pageDeletedAt)return;
 const hit=pageByKey(key);if(!hit)return;drawPages[hit.index]=p;setActivePageByKey(key);
 const el=$$('.paper-segment').find(e=>e.dataset.pageKey===key);if(el){await mountSegment(el);const vp=$('#drawingViewport');vp.scrollTop+=el.getBoundingClientRect().top-vp.getBoundingClientRect().top-16}
 await renderNotebookPages();
}
let notePageActionQueue=Promise.resolve();
function notebookPageAction(action,key=activePage?.key){const task=notePageActionQueue.then(()=>performNotebookPageAction(action,key));notePageActionQueue=task.catch(()=>{});return task}
async function performNotebookPageAction(action,key){
 if(noteReadOnly||!key)return;if(action==='restore'){const p=await noteGet('pages',key);if(!p||p.courseKey!==drawCourse||p.dateKey!==drawDate)return;p.pageDeletedAt=null;const rows=await pagesFor(drawCourse,drawDate);if(rows[0])for(const field of ['notebookTitle','notebookSubject','notebookFolder','notebookCover','notebookPinned','notebookOrder','notebookDeletedAt','notebookRestoredAt'])p[field]=rows[0][field];p.order=rows.length;await persistNotebookPage(p);pagePanelTrash=false;$('#toggleRemovedPagesBtn').textContent='Removed pages';await ensurePages();await jumpNotebookPage(p.key);scheduleNoteCloud(800);return}await finishNoteInteraction();const rows=await pagesFor(drawCourse,drawDate),index=rows.findIndex(p=>p.key===key),source=rows[index];if(!source)return;
 let target=key;
 if(action==='add'||action==='duplicate'){
  const p=action==='duplicate'?structuredClone(source):makePage(drawCourse,drawDate,index+1,{dirty:true}),pageId=crypto.randomUUID();
  Object.assign(p,{pageId,key:pageKey(drawCourse,drawDate,pageId),order:(Number(source.order)||0)+.5,rev:0,cloudRev:0,cloudBackedAt:null,createdAt:new Date().toISOString(),pageDeletedAt:null});
  if(action==='add'){p.notebookTitle=source.notebookTitle;p.notebookSubject=source.notebookSubject;p.notebookFolder=source.notebookFolder;p.paper=source.paper}
  await persistNotebookPage(p);rows.splice(index+1,0,p);target=p.key;
 }else if(action==='delete'){
  if(rows.length<=1){noteStatus('Keep at least one page in a notebook. Add another page first.');return}
  await checkpointPage(source);source.pageDeletedAt=new Date().toISOString();await persistNotebookPage(source);rows.splice(index,1);lastRemovedPage=key;saveJson('warriorNotesLastRemovedPage',key);target=rows[Math.min(index,rows.length-1)].key;
 }else if(action==='earlier'||action==='later'){
  const next=index+(action==='earlier'?-1:1);if(next<0||next>=rows.length)return;[rows[index],rows[next]]=[rows[next],rows[index]];
 }else if(action==='bookmark'){source.bookmarked=!source.bookmarked;await persistNotebookPage(source)}
 for(let i=0;i<rows.length;i++)if(rows[i].order!==i){rows[i].order=i;await persistNotebookPage(rows[i])}
 activePageIndex=Math.max(0,rows.findIndex(p=>p.key===target));await ensurePages();await jumpNotebookPage(target);scheduleNoteCloud(800);
}
async function restoreRemovedNotebookPage(){if(!lastRemovedPage||noteReadOnly)return;await notebookPageAction('restore',lastRemovedPage);lastRemovedPage='';saveJson('warriorNotesLastRemovedPage','');$('#restoreRemovedPageBtn').disabled=true}
async function renderNotebookPages(){
 const panel=$('#notebookPagePanel');if(!panel||panel.hidden)return;const epoch=++pagePanelEpoch,course=drawCourse,date=drawDate,rows=pagePanelTrash?(await noteAllIndex('pages','courseDate',[course,date])).filter(p=>p.pageDeletedAt):await pagesFor(course,date);
 if(epoch!==pagePanelEpoch||course!==drawCourse||date!==drawDate)return;
 $('#notebookPageCount').textContent=`${rows.length} ${pagePanelTrash?'removed pages':'pages'}`;const list=$('#notebookPageList');list.replaceChildren();
 for(let i=0;i<rows.length;i++){
  const p=rows[i];for(const it of p.images||[])await assetRenderable(it.assetId);if(epoch!==pagePanelEpoch||course!==drawCourse||date!==drawDate)return;const card=document.createElement('div');card.className='note-page-card'+(p.key===activePage?.key?' active':'');
  const open=document.createElement('button');open.type='button';open.className='note-page-preview';open.setAttribute('aria-label',`Open page ${i+1}`);
  const c=document.createElement('canvas');c.width=124;c.height=Math.round(124*CANVAS_H/CANVAS_W);c.getContext('2d').scale(124/CANVAS_W,124/CANVAS_W);drawPageToCanvas(p,c,{exporting:true});
  open.append(c);const label=document.createElement('span');label.textContent=`${p.bookmarked?'★ ':''}${i+1}`;open.append(label);open.onclick=()=> (pagePanelTrash?notebookPageAction('restore',p.key):jumpNotebookPage(p.key)).catch(e=>noteStatus(e.message,'error'));card.append(open);
  const controls=document.createElement('div');controls.className='note-page-actions';
  for(const [action,title,text] of (pagePanelTrash?[['restore','Restore page','Restore']]:[['earlier','Move page earlier','↑'],['later','Move page later','↓'],['duplicate','Duplicate page','⧉'],['bookmark','Bookmark page','☆'],['delete','Remove page','×']])){
   const b=document.createElement('button');b.type='button';b.textContent=text;b.title=title;b.setAttribute('aria-label',title+' '+(i+1));b.disabled=noteReadOnly;b.onclick=()=>notebookPageAction(action,p.key).catch(e=>noteStatus(e.message,'error'));controls.append(b);
  }card.append(controls);list.append(card);
 }
 const removed=lastRemovedPage?await noteGet('pages',lastRemovedPage):null;$('#restoreRemovedPageBtn').disabled=!removed?.pageDeletedAt||removed.courseKey!==drawCourse||removed.dateKey!==drawDate;
}
function bindNotebookWorkspace(){
 $('#toggleRemovedPagesBtn').onclick=()=>{pagePanelTrash=!pagePanelTrash;$('#toggleRemovedPagesBtn').textContent=pagePanelTrash?'Back to pages':'Removed pages';renderNotebookPages().catch(()=>{})};
 $('#penStyle').value=loadJson('warriorNotesPenStyle','fountain');$('#penStyle').onchange=()=>saveJson('warriorNotesPenStyle',$('#penStyle').value);
 $('#libraryImportPdfBtn').onclick=()=>$('#libraryPdfInput').click();$('#libraryPdfInput').onchange=async e=>{const file=e.target.files[0];if(!file)return;try{await showNewNotebook();$('#newNotebookName').value=file.name.replace(/\.pdf$/i,'');await createNotebookFromForm();await importPDFToNotebook(file)}catch(error){noteStatus(String(error.message||error),'error')}finally{e.target.value=''}};

 $('#notebookFolderFilter').onchange=()=>refilterLibrary().catch(()=>{});
 $('#notebookFavoritesBtn').onclick=()=>{notebookFavoritesOnly=!notebookFavoritesOnly;$('#notebookFavoritesBtn').setAttribute('aria-pressed',String(notebookFavoritesOnly));renderNotebookLibrary().catch(()=>{})};
 $('#notebookListBtn').onclick=()=>{const list=$('#notebookGrid').classList.toggle('notebook-list');$('#notebookListBtn').setAttribute('aria-pressed',String(list));saveJson('warriorNotesListView',list)};
 $('#notebookGrid').classList.toggle('notebook-list',loadJson('warriorNotesListView',false));
 $('#notebookGrid').addEventListener('click',e=>{const b=e.target.closest('[data-note-favorite]');if(!b)return;actionNotebookKey=b.dataset.noteFavorite;actionPages().then(pages=>{const pinned=!pages[0]?.notebookPinned;return updateNotebookPages(p=>p.notebookPinned=pinned)}).catch(e=>noteStatus(e.message,'error'))});

 $('#pageFlow').value=noteContinuousPaper?'continuous':'pages';$('#pageFlow').onchange=()=>{noteContinuousPaper=$('#pageFlow').value==='continuous';saveJson('warriorNotesContinuousPaper',noteContinuousPaper)};
 const run=fn=>()=>Promise.resolve().then(fn).catch(e=>noteStatus(String(e.message||e),'error'));
 $('#togglePagesBtn').addEventListener('click',run(async()=>{const p=$('#notebookPagePanel');p.hidden=!p.hidden;$('#notesEditor').classList.toggle('show-pages',!p.hidden);$('#togglePagesBtn').setAttribute('aria-expanded',String(!p.hidden));resizeNotebookCamera();await renderNotebookPages()}));
 $('#addNotebookPageBtn').addEventListener('click',run(()=>notebookPageAction('add')));$('#restoreRemovedPageBtn').addEventListener('click',run(restoreRemovedNotebookPage));
 $('#readOnlyNotesBtn').addEventListener('click',run(async()=>{await finishNoteInteraction();noteReadOnly=!noteReadOnly;$('#notesText').readOnly=noteReadOnly;$('#paperStyle').disabled=noteReadOnly;$('#pasteInkBtn').disabled=noteReadOnly||!selectionClipboard;$('#readOnlyNotesBtn').setAttribute('aria-pressed',String(noteReadOnly));$('#readOnlyNotesBtn').textContent=noteReadOnly?'Read only':'Write';$('#notesEditor').classList.toggle('read-only',noteReadOnly);updateCanvasInputMode();await renderNotebookPages()}));
 for(const b of $$('[data-selection-action]'))b.addEventListener('click',run(()=>editNoteSelection(b.dataset.selectionAction)));
 $('#pasteInkBtn').addEventListener('click',run(()=>editNoteSelection('paste')));
 for(const b of $$('[data-width]'))b.addEventListener('click',()=>{drawWidth=Number(b.dataset.width);$('#drawWidth').value=drawWidth;saveJson('warriorNotesPenWidth',drawWidth);$$('[data-width]').forEach(x=>x.classList.toggle('active',x===b))});
 $('#eraserMode').value=loadJson('warriorNotesEraserMode','stroke');$('#eraserMode').onchange=()=>saveJson('warriorNotesEraserMode',$('#eraserMode').value);
 document.addEventListener('keydown',e=>{if(currentView!=='notes'||!$('#pdfImportDialog').hidden||notesScreen!=='editor'||/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)||!$('#noteActionsDialog').hidden||!e.ctrlKey&&!e.metaKey)return;const action={c:'copy',x:'cut',v:'paste',d:'duplicate'}[e.key.toLowerCase()];if(action&&(selectedStrokeIds.size||selectedNoteObjects().length||action==='paste'&&selectionClipboard)){e.preventDefault();run(()=>editNoteSelection(action))()}});
}

// Browser receiver for PCs where the local OneDrive sync client is offline.
// Skip the library, backups, timer and background sync in this route.
async function bootWebViewer(callback){
  document.title='Warrior Notes · Web viewer';
  $('#appShell').hidden=true;
  const entry=document.createElement('div');
  entry.className='wn-web-entry';
  entry.innerHTML=`<article><small>WARRIOR NOTES</small><h1>Web viewer</h1>
    <p>Watch live and edit after approval on the tablet. Use the same Microsoft account as on your tablet.</p>
    <p role="status"></p><button type="button" disabled>Checking OneDrive…</button></article>`;
  document.body.prepend(entry);
  const status=entry.querySelector('[role=status]'),button=entry.querySelector('button');
  const live=WarriorNotesLive.mount({
    viewerOnly:true,drawStroke,prepare:ensureNotesFolder,
    graph:(...args)=>graph(...args),folder:()=>graphPath(notesFolderParts())
  });
  let signedIn=false;
  const offerAction=()=>{
    button.disabled=false;
    button.textContent=signedIn?'Watch live':'Sign in to OneDrive';
  };
  button.onclick=async()=>{
    if(signedIn){live.watch();return}
    button.disabled=true;
    try{
      sessionStorage.setItem('wnViewerReturn','1');
      await login();
    }catch{
      sessionStorage.removeItem('wnViewerReturn');
      status.textContent='Could not start sign-in. Check your connection and try again.';
      offerAction();
    }
  };
  try{
    if(callback)await handleOAuthCallback();
    signedIn=!!await accessToken();
    if(callback&&signedIn)live.watch();
  }catch{
    status.textContent='Could not connect to Microsoft. Please sign in again.';
  }finally{
    sessionStorage.removeItem('wnViewerReturn');
    if(callback)history.replaceState({},'',redirectUri()+'#watch-live');
    offerAction();
  }
}
async function boot(){
  const args=new URLSearchParams(location.search);
  const returning=sessionStorage.getItem('wnViewerReturn')==='1'&&(args.has('code')||args.has('error'));
  if(location.hash==='#watch-live'||returning)return bootWebViewer(returning);
  bind();bindDrawing();bindNotesMode();bindNotebookWorkspace();bindSubjectReview();await recoverLocalDrawing();startTimerLoop();startRemotePolling();$('#redirectUriText').textContent=redirectUri();if(navigator.storage?.persist)navigator.storage.persist().then(ok=>log('storage-persist',{ok})).catch(()=>{});navigator.serviceWorker?.register('./service-worker.js',{updateViaCache:'none'}).catch(e=>log('sw-error',{error:String(e)}));try{await handleOAuthCallback()}catch(e){log('oauth-error',{error:String(e)});renderStatus({kind:'error',text:String(e.message||e)})}drawCourse=preferredCourse();await ensurePages();const hash=String(location.hash||'').replace('#','');if(['study','notes','setup'].includes(hash))setView(hash);document.body.classList.toggle('notes-workspace-mode',currentView==='notes');renderAll();forgePhoneSetup();notesBootReady=true;if(await openSubjectReviewFromURL())return;if(cfg.clientId||DEFAULT_MS_CLIENT_ID){if(!cfg.clientId){cfg={...cfg,clientId:DEFAULT_MS_CLIENT_ID};saveJson(CFG_KEY,cfg)}await connectNotes({allowRedirect:true,forcePull:true});const resume=sessionStorage.getItem('warriorAuthReturnNotebook');if(resume&&currentView==='notes'){sessionStorage.removeItem('warriorAuthReturnNotebook');if((await noteAll('pages')).some(p=>noteGroupKey(p)===resume&&!p.notebookDeletedAt))await openNotebookFile(resume)}if(await accessToken()){await syncNow();fetchRemoteLive().catch(()=>{});refreshPhoneAlertStatus().catch(()=>{})}}}

const reviewSubjectParam=new URLSearchParams(location.search).get('subject-review');
let reviewFrame=null,reviewFrameSubject='',reviewQueuedReferences=[],reviewChannel=new URLSearchParams(location.search).get('review-channel')||'';
const subjectIdentity=s=>WarriorAssignments.courseKey(s)||String(s||'General').normalize('NFKC').trim().toLowerCase();
const hasNamedSubject=s=>!!s&&!/^general\s*$|choose a subject|^unassigned$/i.test(String(s));
function defaultSubjectColor(subject){let n=0;for(const ch of subjectIdentity(subject))n=(n*31+ch.charCodeAt(0))>>>0;return ['#5266b4','#347966','#a06b43','#8759a1','#a04f65','#3d7791'][n%6]}
async function colorForSubject(subject){if(!hasNamedSubject(subject))return '#5266b4';const page=(await noteAll('pages')).filter(p=>!p.notebookDeletedAt).sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||''))).find(p=>bookOf(p)!=='Archive'&&subjectIdentity(bookOf(p))===subjectIdentity(subject)&&p.notebookCover);return page?.notebookCover||defaultSubjectColor(subject)}
async function applySubjectColor(subject,color){if(!hasNamedSubject(subject))return;for(const page of await noteAll('pages'))if(bookOf(page)!=='Archive'&&subjectIdentity(bookOf(page))===subjectIdentity(subject)&&page.notebookCover!==color){page.notebookCover=color;await persistNotebookPage(page)}if(activePage&&subjectIdentity(notebookSubject(activePage))===subjectIdentity(subject))activePage.notebookCover=color;scheduleNoteCloud(700)}
function subjectGroupHeading(rows,i,sort){if(sort!=='subject'||i&&subjectIdentity(notebookSubject(rows[i-1].p))===subjectIdentity(notebookSubject(rows[i].p)))return '';return `<h3 class="notebook-subject-heading">${esc(notebookSubject(rows[i].p))}</h3>`}
async function updateSubjectColorInputs(){const select=$('#newNotebookSubject'),label=$('#newNotebookCover')?.closest('label');if(select&&label&&!$('#newNotebookDialog').hidden){const subject=select.selectedOptions[0]?.textContent||'';label.hidden=hasNamedSubject(subject);if(hasNamedSubject(subject))$('#newNotebookCover').value=await colorForSubject(subject)}const subject=$('#manageNotebookSubject')?.value;if($('#manageCoverLabel'))$('#manageCoverLabel').textContent=hasNamedSubject(subject)?'Subject color · applies to all notebooks':'Notebook color'}
function referenceForCurrentPaper(){return{groupKey:drawCourse+'::'+drawDate,pageKey:currentVisiblePageKey()||activePage?.key,title:notebookTitle(activePage),subject:notebookSubject(activePage),at:Date.now()}}
function syncReviewTool(){if(reviewSubjectParam||!reviewFrame?.contentWindow)return;reviewFrame.contentWindow.postMessage({channel:reviewChannel,type:'warrior-review-tool',tool:drawTool,color:drawColor,width:drawWidth,penStyle:$('#penStyle')?.value,eraserMode:$('#eraserMode')?.value},location.origin)}
function refreshSubjectReview(){if(reviewSubjectParam||!reviewFrame)return;const subject=notebookSubject(activePage);$('#subjectReviewTitle').textContent=subject+' · Review notes';if(!$('#subjectReviewPanel').hidden&&reviewFrameSubject!==subject){reviewFrameSubject=subject;const url=new URL(location.href);url.search='';url.searchParams.set('subject-review',subject);reviewChannel=crypto.randomUUID();url.searchParams.set('review-channel',reviewChannel);url.hash='notes';reviewFrame.src=url.href}}
async function referenceCurrentPaper(){await finishNoteInteraction();const ref=referenceForCurrentPaper();if(reviewFrame?.contentWindow)reviewFrame.contentWindow.postMessage({channel:reviewChannel,type:'warrior-review-reference',reference:ref},location.origin)}
let reviewInkTool='pen';
function refreshReviewEraser(){const button=$('#reviewEraser');if(button)button.setAttribute('aria-pressed',String(drawTool==='eraser'))}
function bindSubjectReview(){
 document.addEventListener('pointerdown',e=>{const popup=$('#noteToolPopover');if(popup&&!e.target.closest('#noteToolPopover,.draw-tool'))popup.hidden=true});
 for(const id of ['drawColor','drawWidth','penStyle','eraserMode'])$('#'+id)?.addEventListener('input',syncReviewTool);
 $('#eraserMode')?.addEventListener('change',syncReviewTool);
 $('#newNotebookSubject')?.addEventListener('change',()=>updateSubjectColorInputs().catch(()=>{}));$('#newNotebookBtn')?.addEventListener('click',()=>setTimeout(()=>updateSubjectColorInputs().catch(()=>{}),0));$('#manageNotebookSubject')?.addEventListener('change',async()=>{await updateSubjectColorInputs();const subject=$('#manageNotebookSubject').value,picker=$('#manageNotebookCover'),before=picker.value;if(!picker.dataset.edited&&hasNamedSubject(subject)){const color=await colorForSubject(subject);if($('#manageNotebookSubject').value===subject&&picker.value===before)picker.value=color}});
 if(reviewSubjectParam){document.body.classList.add('subject-review-child');const header=document.createElement('div');header.id='subjectReviewChildHeader';header.innerHTML=`<button id="reviewEraser" type="button" aria-label="Eraser on scratch paper" aria-pressed="false"></button><details><summary aria-label="Paper actions">⋯</summary><div><button id="referenceReviewPaper" type="button">Reference current paper</button><button id="clearSubjectReview" type="button">Clear</button><button id="reviewHistoryToggle" type="button">History</button></div><div id="reviewReferenceList"></div><div id="reviewHistoryList" hidden></div></details>`;$('#notesEditor').before(header);const eraser=$('#reviewEraser');setNoteIcon(eraser,'eraser');eraser.onclick=()=>{if(drawTool==='eraser')selectNoteTool(reviewInkTool);else{reviewInkTool=drawTool;selectNoteTool('eraser')}};$('#referenceReviewPaper').onclick=()=>parent.postMessage({channel:reviewChannel,type:'warrior-review-request-reference'},location.origin);$('#clearSubjectReview').onclick=run(clearSubjectReview);$('#reviewHistoryToggle').onclick=run(async()=>{$('#reviewHistoryList').hidden=!$('#reviewHistoryList').hidden;await renderReviewHistory()});window.addEventListener('message',e=>{if(e.origin!==location.origin||e.source!==parent||!reviewChannel||e.data?.channel!==reviewChannel)return;if(e.data.type==='warrior-review-tool'){const v=e.data;if(['pen','pencil','highlighter','eraser','lasso','hand'].includes(v.tool)){if(v.tool!=='eraser')reviewInkTool=v.tool;if(drawTool!==v.tool)selectNoteTool(v.tool);drawColor=v.color;drawWidth=v.width;$('#drawColor').value=drawColor;$('#drawWidth').value=drawWidth;$('#penStyle').value=v.penStyle||'fountain';if(v.eraserMode)$('#eraserMode').value=v.eraserMode;refreshReviewEraser()}return}if(e.data.type!=='warrior-review-reference')return;if(!notesBootReady||activePage?.notebookKind!=='subject-review')reviewQueuedReferences.push(e.data.reference);else addReviewReference(e.data.reference).catch(()=>{})});return}
 const tab=document.createElement('button');tab.id='subjectReviewTab';tab.type='button';tab.textContent='✎';tab.setAttribute('aria-label','Open subject scratch paper');tab.setAttribute('aria-expanded','false');const panel=document.createElement('aside');panel.id='subjectReviewPanel';panel.hidden=true;panel.innerHTML='<header><strong id="subjectReviewTitle" hidden>Subject review notes</strong><button id="closeSubjectReview" type="button" aria-label="Close review notes">×</button></header><iframe title="Subject review notebook"></iframe>';$('#notesEditor').append(tab,panel);reviewFrame=panel.querySelector('iframe');tab.onclick=()=>{panel.hidden=!panel.hidden;tab.setAttribute('aria-expanded',String(!panel.hidden));refreshSubjectReview()};$('#closeSubjectReview').onclick=()=>{panel.hidden=true;tab.setAttribute('aria-expanded','false')};window.addEventListener('message',e=>{if(e.origin!==location.origin||!reviewChannel||e.data?.channel!==reviewChannel)return;if(e.data?.type==='warrior-review-ready')syncReviewTool();if(e.data?.type==='warrior-review-request-reference')referenceCurrentPaper().catch(()=>{});if(e.data?.type==='warrior-review-open-reference'){const ref=e.data.reference;if(!ref||typeof ref.groupKey!=='string'||typeof ref.pageKey!=='string')return;run(async()=>{await openNotebookFile(ref.groupKey);await jumpNotebookPage(ref.pageKey)})()}});
}
async function openSubjectReviewFromURL(){if(!reviewSubjectParam)return false;const key=subjectIdentity(reviewSubjectParam),course='subject-review-'+encodeURIComponent(key),date='2000-01-01';await finishNoteInteraction();let pages=await pagesFor(course,date);if(!pages.length){const page=makePage(course,date,0,{dirty:true});Object.assign(page,{notebookKind:'subject-review',notebookTitle:reviewSubjectParam+' · Review',notebookSubject:reviewSubjectParam,notebookCover:await colorForSubject(reviewSubjectParam),paper:'ruled'});await persistNotebookPage(page)}await openNotebookFile(course+'::'+date);document.title=reviewSubjectParam+' · Review notes';for(const ref of reviewQueuedReferences)await addReviewReference(ref);reviewQueuedReferences=[];await renderReviewReferences();parent.postMessage({channel:reviewChannel,type:'warrior-review-ready'},location.origin);scheduleNoteCloud(1000);return true}
async function addReviewReference(ref){if(!ref||typeof ref.groupKey!=='string'||typeof ref.pageKey!=='string'||activePage?.notebookKind!=='subject-review')return;await finishNoteInteraction();const refs=activePage.subjectReferences||[];if(!refs.some(r=>r.pageKey===ref.pageKey))refs.push({groupKey:ref.groupKey,pageKey:ref.pageKey,title:String(ref.title||'Referenced notebook').slice(0,240),subject:String(ref.subject||''),at:Number(ref.at)||Date.now()});activePage.subjectReferences=refs;activePageChanged=true;await saveActiveDrawing({checkpoint:true});await renderReviewReferences()}
async function renderReviewReferences(){const box=$('#reviewReferenceList');if(!box)return;const refs=new Map();for(const page of await pagesFor(drawCourse,drawDate))for(const ref of page.subjectReferences||[])refs.set(ref.pageKey,ref);box.replaceChildren();for(const ref of refs.values()){const button=document.createElement('button');button.type='button';button.className='review-reference';button.textContent='↗ '+ref.title;button.onclick=()=>parent.postMessage({channel:reviewChannel,type:'warrior-review-open-reference',reference:ref},location.origin);box.append(button)}}
async function clearSubjectReview(){await finishNoteInteraction();const stamp=new Date().toISOString(),pages=await pagesFor(drawCourse,drawDate),first=pages[0];for(const page of pages){await checkpointPage(page);page.pageDeletedAt=stamp;page.reviewClearedAt=stamp;await persistNotebookPage(page)}const fresh=makePage(drawCourse,drawDate,0,{dirty:true});Object.assign(fresh,{notebookKind:'subject-review',notebookTitle:first?.notebookTitle||reviewSubjectParam+' · Review',notebookSubject:reviewSubjectParam,notebookCover:first?.notebookCover||defaultSubjectColor(reviewSubjectParam)});await persistNotebookPage(fresh);activePageIndex=0;await ensurePages();await renderReviewReferences();await renderReviewHistory();scheduleNoteCloud(500);noteStatus('Cleared · previous notes remain in History')}
async function renderReviewHistory(){const box=$('#reviewHistoryList');if(!box)return;const batches=new Map();for(const page of await noteAll('pages'))if(page.courseKey===drawCourse&&page.pageDeletedAt&&page.reviewClearedAt){if(!batches.has(page.reviewClearedAt))batches.set(page.reviewClearedAt,[]);batches.get(page.reviewClearedAt).push(page)}box.replaceChildren();if(!batches.size){box.textContent='No cleared notes yet.';return}for(const [stamp,pages]of [...batches].sort((a,b)=>b[0].localeCompare(a[0]))){const button=document.createElement('button');button.type='button';button.textContent='Restore '+new Date(stamp).toLocaleString()+' · '+pages.length+' pages';button.onclick=run(async()=>{await finishNoteInteraction();let order=(await pagesFor(drawCourse,drawDate)).length;for(const page of pages){page.pageDeletedAt=null;page.order=order++;await persistNotebookPage(page)}await ensurePages();await jumpNotebookPage(pages[0].key);await renderReviewReferences();await renderReviewHistory();scheduleNoteCloud(500)});box.append(button)}}

boot().catch(e=>{log('boot-error',{error:String(e)});renderStatus({kind:'error',text:String(e.message||e)});setNotesConnection(navigator.onLine?'error':'offline',String(e.message||e))});
})();


