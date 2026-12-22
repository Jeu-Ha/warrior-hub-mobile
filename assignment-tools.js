/* Shared assignment filtering for the extension and phone. No state mutations. */
(() => {
 const label=s=>s>=90?'Critical':s>=75?'Very high':s>=55?'High':s>=35?'Medium':'Low';
 function importance(a){
  const raw=a.importanceScore;let score=raw!==null&&raw!==undefined&&raw!==''&&Number.isFinite(Number(raw))?Number(raw):null;
  if(score===null){const text=String(a.title||'')+' '+String(a.majorKind||''),named={'critical':95,'very high':80,'high':60,'medium':40,'low':22}[String(a.importanceLabel||'').toLowerCase()];
   if(named!=null)score=named;else if(/\b(final|midterm|exam|test)\b/i.test(text))score=92;else if(/\b(project|capstone|presentation|paper|essay)\b/i.test(text))score=84;else if(/\bquiz\b/i.test(text))score=44;else{const p=Number(a.pointsPossible??a.points??a.points_possible)||0;score=p>=100?72:p>=50?58:p>=20?45:p>0?30:22}}
  score=Math.max(0,Math.min(100,score));const hue=Math.round(120-score*1.2);return{score,label:label(score),color:`hsl(${hue} 82% 62%)`,soft:`hsla(${hue},82%,55%,.10)`};
 }
 function query(rows,{status='all',priority='all',search='',sort='due',hidden=[],done=a=>a.submitted||a.completed,graded=a=>a.score!=null,now=Date.now()}={}){
  const hiddenIds=new Set(hidden.map(String)),terms=search.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  const date=a=>{const t=Date.parse(a.dueAt);return Number.isFinite(t)?t:null};
  const result=rows.filter(a=>{if(hiddenIds.has(String(a.id)))return false;const i=importance(a),t=date(a),finished=done(a);
   const hay=`${a.title||''} ${a.courseName||''} ${a.courseCode||''} ${a.groupName||''} ${a.majorKind||''} ${i.label} importance ${i.score>=55?'high importance important важливе':''}`.toLocaleLowerCase();if(!terms.every(w=>hay.includes(w)))return false;
   if(status==='high'&&i.score<55||status==='open'&&finished||status==='week'&&(finished||t===null||t<now||t>now+7*86400000)||status==='overdue'&&(finished||t===null||t>=now)||status==='past'&&(t===null||t>=now)||status==='done'&&!finished||status==='graded'&&!graded(a))return false;
   if(priority==='high'&&i.score<55||priority==='critical'&&i.score<90||priority==='very-high'&&(i.score<75||i.score>=90)||priority==='medium'&&(i.score<35||i.score>=55)||priority==='low'&&i.score>=35)return false;return true;
  });
  return result.sort((a,b)=>{const ad=date(a),bd=date(b),due=(ad??Infinity)-(bd??Infinity);let cmp=0;if(sort==='importance')cmp=importance(b).score-importance(a).score;else if(sort==='course')cmp=String(a.courseCode||a.courseName||'').localeCompare(String(b.courseCode||b.courseName||''));else if(sort==='title')cmp=String(a.title||'').localeCompare(String(b.title||''));else if(sort==='newest')cmp=(bd??-Infinity)-(ad??-Infinity);return (Number.isFinite(cmp)&&cmp||Number.isFinite(due)&&due||String(a.id).localeCompare(String(b.id)))});
 }
 // Canvas separates department, number, term and section with underscores.
 // An underscore is a regex word character, so \b after the number loses these courses.
 const courseKey=value=>{const m=String(value||'').toUpperCase().match(/(?:^|[^A-Z0-9])([A-Z]{2,5})[\s_-]*(\d{4})(?=$|[^A-Z0-9])/);return m?(m[1]+(m[1]==='CHM'&&m[2]==='1145'?'1140':m[2])):''};
 function courseTerm(value){const text=String(value||'').replace(/_/g,' ');let m=text.match(/(?:^|[^0-9])(20\d{2})(01|05|09)(?=$|[^0-9])/);if(m)return m[1]+m[2];m=text.match(/(?:^[A-Z]{2,5}[\s_-]*\d{4}[\s_-]+|^)(\d{2})(01|05|09)(?=$|[^0-9])/i);if(m)return '20'+m[1]+m[2];const year=text.match(/\b(20\d{2})\b/)?.[1],season=/\bfall\b/i.test(text)?'09':/\b(?:winter|spring)\b/i.test(text)?'01':/\bsummer\b/i.test(text)?'05':'';return year&&season?year+season:''}
 function roster(schedule=[],courses=[],term=''){
  const code=c=>courseKey(c?.code)||courseKey(c?.courseCode)||courseKey(c?.name)||courseKey(c?.courseName)||courseKey(c?.title);
  const semester=c=>courseTerm(c?.term)||courseTerm(c?.code)||courseTerm(c?.courseCode)||courseTerm(c?.name)||courseTerm(c?.courseName);
  const classes=new Map(),ids=new Map();
  for(const row of schedule||[]){const k=code(row);if(k&&!classes.has(k))classes.set(k,row)}
  for(const c of courses)if(c.id!=null)ids.set(String(c.id),c);
  const start=new Date(schedule?.find(c=>c.startDate)?.startDate);
  const active=courseTerm(term)||(!isNaN(start)?String(start.getUTCFullYear())+(start.getUTCMonth()>=7?'09':start.getUTCMonth()>=4?'05':'01'):'')||
    courses.filter(c=>classes.has(code(c))).map(semester).filter(Boolean).sort().pop()||'';
  const current=c=>!active||!semester(c)||semester(c)===active;
  const allowed=c=>classes.has(code(c))&&current(c)&&!/(?:supplemental|student.*training|orientation)/i.test([c.code,c.name].join(' '));
  const visible=courses.filter(allowed);
  const matches=a=>{
   const c=ids.get(String(a.courseId??a.course_id));
   if(c&&!allowed(c)||!current(a))return false;
   if(active&&active!=='202609'&&(a.source==='group3-project-calendar-f26'||a.source==='syllabus'&&a.syllabusPolicy))return false;
   const k=courseKey(a.courseCode)||courseKey(a.courseName)||code(c);
   return classes.has(k)&&(!c||code(c)===k);
  };
  const options=[...classes].map(([k,row])=>{
   const c=visible.find(c=>code(c)===k),label=row.code||row.courseCode||k;
   return [String(c?.id||row.courseId||label),label+(row.title&&row.title!==label?' · '+row.title:'')];
  }).sort((a,b)=>a[1].localeCompare(b[1]));
  return {active,options,matches,allowed,courses:visible};
 }
 function forSchedule(rows,schedule,courses,term){
  return rows.filter(roster(schedule,courses,term).matches);
 }
 globalThis.WarriorAssignments={importance,query,courseKey,courseTerm,forSchedule,roster};
})();
