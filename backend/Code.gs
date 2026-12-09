/** Teacher exam service. Bind this project to the new Teacher Google Sheet. */
var CFG = {
  APP_NAME: 'Lexoy Teacher',
  LEXOY_SHEET_ID: '11puzDETWf_MOQjoGHO61RBMioLSHHcoOTIbV-UFibvY',
  MAX_BODY: 600000,
  OTP_MIN: 10,
  SESSION_HOURS: 720,
  MAX_QUESTIONS: 80,
  MAX_OPTIONS: 8
};
var COLS = {
  Teachers: ['username','email','phone','active'],
  TeacherOtps: ['id','username','hash','expires','attempts','lastSent'],
  TeacherSessions: ['hash','username','expires'],
  Exams: ['id','teacher','site','title','description','duration','startAt','endAt','status','createdAt'],
  ExamQuestions: ['examId','position','prompt','options','answer','points','negative'],
  Attempts: ['id','examId','username','mode','startedAt','deadline','submittedAt','score','maximum','answers','status']
};

function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Open this bound script from the Teacher Google Sheet.');
  var props = PropertiesService.getScriptProperties();
  props.setProperty('TEACHER_SHEET_ID', ss.getId());
  if (!props.getProperty('TEACHER_PEPPER')) props.setProperty('TEACHER_PEPPER', randomHex_(32));
  Object.keys(COLS).forEach(function(n) { sheet_(n); });
}
function doGet() { return json_({ok:true,app:CFG.APP_NAME}); }
function doPost(e) {
  var lock=null, b=null;
  try {
    var raw=(e&&e.postData&&e.postData.contents)||'';
    if(!raw||raw.length>CFG.MAX_BODY) return json_({ok:false,error:'Invalid request size.'});
    b=JSON.parse(raw);
    if(!b||typeof b!=='object'||Array.isArray(b)||typeof b.action!=='string') return json_({ok:false,error:'Invalid request.'});
    if(!/^(teacher_me|teacher_exams|exam_load|exam_results|exam_detail|student_exams|attempt_result)$/.test(b.action)) {
      lock=LockService.getScriptLock();
      try { lock.waitLock(15000); } catch(x) { return json_({ok:false,error:'Service busy. Try again.'}); }
    }
    var r;
    switch(b.action) {
      case 'teacher_login': r=teacherLogin_(b); break;
      case 'teacher_verify': r=teacherVerify_(b); break;
      case 'teacher_resend': r=teacherResend_(b); break;
      case 'teacher_me': r=teacherMe_(b); break;
      case 'teacher_logout': r=teacherLogout_(b); break;
      case 'teacher_exams': r=teacherExams_(b); break;
      case 'exam_load': r=examLoad_(b); break;
      case 'exam_save': r=examSave_(b); break;
      case 'exam_publish': r=examPublish_(b); break;
      case 'exam_close': r=examClose_(b); break;
      case 'exam_results': r=examResults_(b); break;
      case 'exam_detail': r=examDetail_(b); break;
      case 'student_exams': r=studentExams_(b); break;
      case 'exam_start': r=examStart_(b); break;
      case 'attempt_save': r=attemptSave_(b); break;
      case 'attempt_submit': r=attemptSubmit_(b); break;
      case 'attempt_result': r=attemptResult_(b); break;
      default: r={ok:false,error:'Unknown action.'};
    }
    return json_(r);
  } catch(err) {
    var action=String(b&&b.action||'');
    if(/^(student_exams|exam_start|attempt_save|attempt_submit|attempt_result)$/.test(action)) {
      if(String(err&&err.message||'').indexOf('LEXOY_PEPPER is not configured')!==-1)
        return json_({ok:false,error:'Teacher setup is incomplete: add LEXOY_PEPPER to this Apps Script. Copy the PEPPER value from the main Lexica Apps Script.'});
      return json_({ok:false,error:'Teacher app could not verify your Lexica account. Check LEXOY_PEPPER, CFG.LEXOY_SHEET_ID, and access to the main Lexoy Sheet in this Apps Script.'});
    }
    return json_({ok:false,error:'Server error. Check the Apps Script Executions page for details.'});
  }
  finally { if(lock) lock.releaseLock(); }
}

function teacherLogin_(b) {
  var u=String(b.username||'').trim(), e=String(b.email||'').trim().toLowerCase(), p=phone_(b.phone);
  if(!u||!e||!p||u.length>40||e.length>120||p.length>24) return fail_('Enter your approved username, email, and phone.');
  var rows=rows_('Teachers'), teacher=null;
  rows.forEach(function(r){if(String(r[0]).trim().toLowerCase()===u.toLowerCase()&&String(r[1]).trim().toLowerCase()===e&&phone_(r[2])===p&&teacherActive_(r[3]))teacher={username:String(r[0]).trim(),email:String(r[1]).trim()};});
  if(!teacher) return fail_('Access denied. Check your approved teacher details.');
  var id=randomHex_(16), code=code_(), now=Date.now();
  sheet_('TeacherOtps').appendRow([id,teacher.username,hashTeacher_(code),String(now+CFG.OTP_MIN*60000),'0',String(now)]);
  MailApp.sendEmail(teacher.email,'Lexoy teacher sign-in code','Your sign-in code is '+code+'. It expires in '+CFG.OTP_MIN+' minutes.');
  return {ok:true,id:id,hint:mask_(teacher.email)};
}
function teacherVerify_(b) {
  var sh=sheet_('TeacherOtps'), rs=rows_(sh.getName()), id=String(b.id||''), code=String(b.code||'');
  if(!/^\d{6}$/.test(code)) return fail_('Enter the 6-digit code.');
  for(var i=rs.length-1;i>=0;i--) if(rs[i][0]===id) {
    var row=i+2, att=Number(rs[i][4])||0;
    if(Date.now()>Number(rs[i][3])||att>=5){sh.deleteRow(row);return fail_('Code expired. Sign in again.');}
    if(hashTeacher_(code)!==rs[i][2]){sh.getRange(row,5).setValue(String(att+1));return fail_('Incorrect code.');}
    var u=rs[i][1]; sh.deleteRow(row);
    if(!findTeacher_(u)) return fail_('Teacher access has been disabled.');
    var token=randomHex_(24);
    sheet_('TeacherSessions').appendRow([hashTeacher_(token),u,String(Date.now()+CFG.SESSION_HOURS*3600000)]);
    return {ok:true,token:token,username:u};
  }
  return fail_('Verification expired. Sign in again.');
}
function teacherResend_(b) {
  var id=String(b.id||''), sh=sheet_('TeacherOtps'), rs=rows_(sh.getName());
  for(var i=rs.length-1;i>=0;i--) if(rs[i][0]===id) {
    if(Date.now()-(Number(rs[i][5])||0)<45000) return fail_('Wait before requesting another code.');
    var t=findTeacher_(rs[i][1]); if(!t)return fail_('Teacher access has been disabled.');
    var c=code_(), now=Date.now(); sh.getRange(i+2,3,1,4).setValues([[hashTeacher_(c),String(now+CFG.OTP_MIN*60000),String((Number(rs[i][4])||0)),String(now)]]);
    MailApp.sendEmail(t.email,'Lexoy teacher sign-in code','Your new sign-in code is '+c+'. It expires in '+CFG.OTP_MIN+' minutes.');
    return {ok:true};
  }
  return fail_('Verification expired.');
}
function teacherMe_(b){var t=requireTeacher_(b.token);return t?{ok:true,username:t.username}:{ok:false,auth:true,error:'Session expired.'};}
function teacherLogout_(b){deleteSession_(b.token,'TeacherSessions',0);return {ok:true};}
function findTeacher_(u){
  var out=null; rows_('Teachers').forEach(function(r){if(String(r[0]).trim().toLowerCase()===String(u).trim().toLowerCase()&&teacherActive_(r[3]))out={username:String(r[0]).trim(),email:String(r[1]).trim()};}); return out;
}
function teacherActive_(v){return /^(true|active|yes|1)$/i.test(String(v||'').trim());}
function requireTeacher_(token){
  token=String(token||''); if(!/^[0-9a-f]{48}$/.test(token))return null;
  var h=hashTeacher_(token),rs=rows_('TeacherSessions'),now=Date.now();
  for(var i=rs.length-1;i>=0;i--)if(rs[i][0]===h){var expires=Number(rs[i][2]);if(now>expires){sheet_('TeacherSessions').deleteRow(i+2);return null;}if(expires-now<24*3600000)sheet_('TeacherSessions').getRange(i+2,3).setValue(String(now+CFG.SESSION_HOURS*3600000));return findTeacher_(rs[i][1]);}
  return null;
}
function teacherExams_(b){
  var t=requireTeacher_(b.token);if(!t)return authFail_();
  return {ok:true,exams:examRows_().filter(function(e){return e.teacher===t.username;}).map(function(e){return publicExam_(e);})};
}
function examLoad_(b){
  var t=requireTeacher_(b.token);if(!t)return authFail_();var e=findExam_(b.id);
  if(!e||!examEditable_(e,t))return fail_('Only drafts and scheduled exams with no attempts can be edited.');
  return {ok:true,exam:publicExam_(e),questions:examQuestions_(e.id)};
}
function examEditable_(e,t){
  if(e.teacher!==t.username)return false;
  if(e.status==='draft')return true;
  return e.status==='published'&&Date.now()<e.startAt&&!rows_('Attempts').some(function(a){return a[1]===e.id;});
}
function examSave_(b){
  var t=requireTeacher_(b.token);if(!t)return authFail_();
  var title=plain_(b.title,100),desc=plain_(b.description,500),site=String(b.site||''),duration=Number(b.duration),start=Number(b.startAt),end=Number(b.endAt),qs=b.questions;
  if(!title)return fail_('Add an exam title.');
  if(site!=='lexica'&&site!=='othoy')return fail_('Choose Lexica or Othoy.');
  if(!isFinite(duration)||duration<1||duration>180)return fail_('Duration must be 1–180 minutes.');
  if(!isFinite(start)||!isFinite(end)||end<=start)return fail_('Choose a valid start and end time.');
  if(start<Date.now()-60000)return fail_('Start time must be in the future.');
  if(end-start>30*86400000)return fail_('Exam availability cannot exceed 30 days.');
  if(!Array.isArray(qs)||qs.length<1||qs.length>CFG.MAX_QUESTIONS)return fail_('Add 1–'+CFG.MAX_QUESTIONS+' questions.');
  var clean=[],err='';
  qs.forEach(function(q){
    if(err)return;
    var prompt=plain_(q.prompt,1200),opts=q.options,ans=Number(q.answer),pts=Number(q.points),neg=Number(q.negative||0);
    if(!prompt||!Array.isArray(opts)||opts.length<2||opts.length>CFG.MAX_OPTIONS){err='Each question needs text and 2–'+CFG.MAX_OPTIONS+' options.';return;}
    opts=opts.map(function(x){return plain_(x,500);});
    if(opts.some(function(x){return !x;})){err='Every option needs text.';return;}
    if(!Number.isInteger(ans)||ans<0||ans>=opts.length){err='Choose one correct answer for every question.';return;}
    if(!isFinite(pts)||pts<=0||pts>100||!isFinite(neg)||neg<0||neg>pts){err='Marks must be positive; negative marks cannot exceed points.';return;}
    clean.push({prompt:prompt,options:opts,answer:ans,points:pts,negative:neg});
  });
  if(err)return fail_(err);
  var id=String(b.id||'').trim(),ex= id?findExam_(id):null,sh=sheet_('Exams');
  if(ex&&!examEditable_(ex,t))return fail_('Only drafts and scheduled exams with no attempts can be edited.');
  if(!id)id=randomHex_(12);
  var data=[id,t.username,site,title,desc,String(Math.round(duration)),String(start),String(end),ex?ex.status:'draft',String(ex?ex.createdAt:Date.now())];
  if(ex)sh.getRange(ex.row,1,1,data.length).setValues([data]); else sh.appendRow(data);
  var qsh=sheet_('ExamQuestions'),old=rows_(qsh.getName());
  for(var i=old.length-1;i>=0;i--)if(old[i][0]===id)qsh.deleteRow(i+2);
  if(clean.length)qsh.getRange(qsh.getLastRow()+1,1,clean.length,7).setValues(clean.map(function(q,i){return [id,String(i+1),q.prompt,JSON.stringify(q.options),String(q.answer),String(q.points),String(q.negative)];}));
  return {ok:true,id:id};
}
function examPublish_(b){
  var t=requireTeacher_(b.token);if(!t)return authFail_();var e=findExam_(b.id);
  if(!e||e.teacher!==t.username||e.status!=='draft')return fail_('Draft exam not found.');
  if(!examQuestions_(e.id).length)return fail_('Add questions before publishing.');
  if(Date.now()>=e.endAt)return fail_('Exam end time has passed.');
  sheet_('Exams').getRange(e.row,9).setValue('published');
  return {ok:true};
}
function examClose_(b){
  var t=requireTeacher_(b.token);if(!t)return authFail_();var e=findExam_(b.id);
  if(!e||e.teacher!==t.username||e.status==='draft')return fail_('Exam not found.');
  sheet_('Exams').getRange(e.row,9).setValue('closed');
  return {ok:true};
}
function examResults_(b){
  var t=requireTeacher_(b.token);if(!t)return authFail_();var e=findExam_(b.id);
  if(!e||e.teacher!==t.username)return fail_('Exam not found.');
  if(phase_(e)!=='live')return {ok:false,hidden:true,error:phase_(e)==='archive'?'Results are hidden after this exam is archived.':'Results become available when the exam is live.'};
  return {ok:true,results:rows_('Attempts').filter(function(a){return a[1]===e.id&&a[3]==='live'&&a[10]==='submitted';}).map(function(a){return {username:a[2],score:Number(a[7])||0,maximum:Number(a[8])||0,submittedAt:Number(a[6])||0};})};
}
function examDetail_(b){
  var t=requireTeacher_(b.token);if(!t)return authFail_();var e=findExam_(b.id);
  if(!e||e.teacher!==t.username)return fail_('Exam not found.');
  return {ok:true,exam:publicExam_(e),questions:examQuestions_(e.id)};
}
function studentExams_(b){
  var s=student_(b.token);if(!s)return authFail_();
  return {ok:true,exams:examRows_().filter(function(e){return e.status!=='draft';}).map(function(e){var phase=phase_(e);return {id:e.id,site:e.site,title:e.title,description:e.description,duration:e.duration,startAt:e.startAt,endAt:e.endAt,phase:phase};})};
}
function examStart_(b){
  var s=student_(b.token);if(!s)return authFail_();var e=findExam_(b.examId);
  if(!e||e.status==='draft')return fail_('Exam not found.');
  var mode=phase_(e);if(mode==='scheduled')return fail_('This exam has not started.');
  if(mode==='closed')return fail_('This exam is closed.');
  var sh=sheet_('Attempts'),rs=rows_(sh.getName()),existing=null;
  rs.forEach(function(a,i){if(a[1]===e.id&&a[2]===s.username&&a[3]===mode)existing={row:i+2,data:a};});
  if(existing){
    var a=existing.data;
    if(a[10]==='submitted')return {ok:false,submitted:true,attemptId:a[0],error:'You have already taken this exam in this period.'};
    var deadline=Number(a[5])||0;
    if(Date.now()>=deadline){gradeRow_(existing.row,e);return {ok:false,submitted:true,attemptId:a[0],error:'Time is up. Your saved answers were submitted.'};}
    return {ok:true,attemptId:a[0],deadline:deadline,questions:studentQuestions_(e.id),answers:parseAnswers_(a[9]),mode:mode};
  }
  var id=randomHex_(12),now=Date.now(),limit=now+e.duration*60000;
  if(mode==='live')limit=Math.min(limit,e.endAt);
  sh.appendRow([id,e.id,s.username,mode,String(now),String(limit),'','0','0','{}','active']);
  return {ok:true,attemptId:id,deadline:limit,questions:studentQuestions_(e.id),answers:{},mode:mode};
}
function attemptSave_(b){
  var s=student_(b.token);if(!s)return authFail_();var a=findAttempt_(b.attemptId);
  if(!a||a.username!==s.username||a.status!=='active')return fail_('Attempt not found.');
  if(Date.now()>=a.deadline){var e=findExam_(a.examId);gradeRow_(a.row,e);return {ok:false,submitted:true,error:'Time is up. Your saved answers were submitted.'};}
  var answers=cleanAnswers_(b.answers,a.examId);if(!answers.ok)return fail_(answers.error);
  if(!sameLockedAnswers_(answers.answers,a.answers))return fail_('A selected answer is locked and cannot be changed or cleared.');
  sheet_('Attempts').getRange(a.row,10).setValue(JSON.stringify(answers.answers));
  return {ok:true,savedAt:Date.now()};
}
function attemptSubmit_(b){
  var s=student_(b.token);if(!s)return authFail_();var a=findAttempt_(b.attemptId);
  if(!a||a.username!==s.username)return fail_('Attempt not found.');
  if(a.status==='submitted')return attemptResult_(b);
  var e=findExam_(a.examId),answers;
  if(Date.now()<a.deadline){answers=cleanAnswers_(b.answers,a.examId);if(!answers.ok)return fail_(answers.error);if(!sameLockedAnswers_(answers.answers,a.answers))return fail_('A selected answer is locked and cannot be changed or cleared.');sheet_('Attempts').getRange(a.row,10).setValue(JSON.stringify(answers.answers));}
  var result=gradeRow_(a.row,e);
  return {ok:true,score:result.score,maximum:result.maximum,review:Date.now()>=e.endAt||e.status==='closed'?result.review:null,reviewAvailable:Date.now()>=e.endAt||e.status==='closed'};
}
function attemptResult_(b){
  var s=student_(b.token);if(!s)return authFail_();var a=findAttempt_(b.attemptId);
  if(!a||a.username!==s.username||a.status!=='submitted')return fail_('Result not available.');
  var e=findExam_(a.examId),reveal=Date.now()>=e.endAt||e.status==='closed';
  return {ok:true,score:Number(a.score)||0,maximum:Number(a.maximum)||0,reviewAvailable:reveal,review:reveal?review_(e.id,parseAnswers_(a.answers)):null};
}

function gradeRow_(row,e){
  var sh=sheet_('Attempts'),a=sh.getRange(row,1,1,COLS.Attempts.length).getValues()[0],ans=parseAnswers_(a[9]),qs=examQuestions_(e.id),score=0,max=0;
  qs.forEach(function(q){max+=q.points;var chosen=ans[q.id];if(chosen===q.answer)score+=q.points;else if(chosen!==undefined)score-=q.negative;});
  score=Math.max(0,score);sh.getRange(row,7,1,5).setValues([[String(Date.now()),String(score),String(max),JSON.stringify(ans),'submitted']]);
  return {score:score,maximum:max,review:review_(e.id,ans)};
}
function review_(examId,answers){return examQuestions_(examId).map(function(q){return {id:q.id,prompt:q.prompt,options:q.options,answer:q.answer,selected:answers[q.id]===undefined?null:answers[q.id]};});}
function cleanAnswers_(data,examId){
  if(!data||typeof data!=='object'||Array.isArray(data))return {ok:false,error:'Invalid answers.'};
  var qs=examQuestions_(examId),out={};
  for(var k in data)if(Object.prototype.hasOwnProperty.call(data,k)){
    var q=null;for(var i=0;i<qs.length;i++)if(qs[i].id===k)q=qs[i];
    if(!q||!Number.isInteger(data[k])||data[k]<0||data[k]>=q.options.length)return {ok:false,error:'Invalid answer selection.'};
    out[k]=data[k];
  }
  return {ok:true,answers:out};
}
function sameLockedAnswers_(next,raw){var prior=parseAnswers_(raw);for(var k in prior)if(Object.prototype.hasOwnProperty.call(prior,k)&&next[k]!==prior[k])return false;return true;}
function studentQuestions_(examId){return examQuestions_(examId).map(function(q){return {id:q.id,prompt:q.prompt,options:q.options,points:q.points,negative:q.negative};});}
function parseAnswers_(s){try{var x=JSON.parse(String(s||'{}'));return x&&typeof x==='object'&&!Array.isArray(x)?x:{};}catch(e){return {};}}
function phase_(e){var n=Date.now();if(e.status==='closed')return 'archive';if(n<e.startAt)return 'scheduled';if(n<e.endAt)return 'live';return 'archive';}
function publicExam_(e){return {id:e.id,site:e.site,title:e.title,description:e.description,duration:e.duration,startAt:e.startAt,endAt:e.endAt,status:e.status==='draft'?'draft':phase_(e),createdAt:e.createdAt};}
function examRows_(){return rows_('Exams').map(function(r,i){return {row:i+2,id:String(r[0]),teacher:String(r[1]),site:String(r[2]),title:String(r[3]),description:String(r[4]),duration:Number(r[5])||0,startAt:Number(r[6])||0,endAt:Number(r[7])||0,status:String(r[8]),createdAt:Number(r[9])||0};});}
function findExam_(id){var x=null;examRows_().forEach(function(e){if(e.id===String(id))x=e;});return x;}
function examQuestions_(id){return rows_('ExamQuestions').filter(function(r){return r[0]===id;}).map(function(r){var opts=[];try{opts=JSON.parse(r[3]);}catch(e){}return {id:String(r[1]),position:Number(r[1])||0,prompt:String(r[2]),options:opts,answer:Number(r[4]),points:Number(r[5])||0,negative:Number(r[6])||0};}).sort(function(a,b){return a.position-b.position;});}
function findAttempt_(id){var r=rows_('Attempts');for(var i=r.length-1;i>=0;i--)if(r[i][0]===String(id))return {row:i+2,id:r[i][0],examId:r[i][1],username:r[i][2],mode:r[i][3],deadline:Number(r[i][5])||0,status:r[i][10],score:Number(r[i][7])||0,maximum:Number(r[i][8])||0,answers:r[i][9]};return null;}
function student_(token){
  token=String(token||'');if(!/^[0-9a-f]{96}$/.test(token))return null;
  var id=String(CFG.LEXOY_SHEET_ID||'').trim(),ss=SpreadsheetApp.openById(id),sh=ss.getSheetByName('Sessions');if(!sh)return null;
  var r=read_(sh),h=hashMain_(token);
  for(var i=r.length-1;i>=0;i--)if(String(r[i][0])===h&&Date.now()<=Number(r[i][2])){
    var users=read_(ss.getSheetByName('Users'));for(var j=0;j<users.length;j++)if(String(users[j][0])===String(r[i][1])&&String(users[j][5])==='true')return {username:String(r[i][1])};
  }
  return null;
}
function hashMain_(s){var p=PropertiesService.getScriptProperties().getProperty('LEXOY_PEPPER');if(!p)throw new Error('LEXOY_PEPPER is not configured.');return hex_(Utilities.computeHmacSha256Signature(Utilities.newBlob(String(s)).getBytes(),Utilities.newBlob(p).getBytes()));}
function deleteSession_(token,tab,col){token=String(token||'');if(!/^[0-9a-f]{48}$/.test(token))return;var sh=sheet_(tab),r=rows_(tab),h=hashTeacher_(token);for(var i=r.length-1;i>=0;i--)if(r[i][col]===h)sh.deleteRow(i+2);}
function sheet_(name){var id=PropertiesService.getScriptProperties().getProperty('TEACHER_SHEET_ID');if(!id)throw new Error('Run setup() from the Teacher spreadsheet first.');var ss=SpreadsheetApp.openById(id),sh=ss.getSheetByName(name);if(!sh){sh=ss.insertSheet(name);sh.appendRow(COLS[name]);}return sh;}
function rows_(name){return read_(sheet_(name));}
function read_(sh){return sh&&sh.getLastRow()>1?sh.getRange(2,1,sh.getLastRow()-1,sh.getLastColumn()).getDisplayValues():[];}
function phone_(s){return String(s||'').replace(/[\s()\-]/g,'').trim();}
function plain_(s,n){return typeof s==='string'?s.replace(/\s+/g,' ').trim().slice(0,n):'';}
function mask_(s){var i=s.indexOf('@');return i<1?s:s.charAt(0)+'•••'+s.slice(Math.max(1,i-1));}
function code_(){return ('000000'+Math.floor(Math.random()*1000000)).slice(-6);}
function randomHex_(n){var s='';while(s.length<n*2)s+=Utilities.getUuid().replace(/-/g,'');return s.slice(0,n*2);}
function hashTeacher_(s){var p=PropertiesService.getScriptProperties().getProperty('TEACHER_PEPPER');if(!p)throw new Error('Teacher pepper missing. Run setup().');return hex_(Utilities.computeHmacSha256Signature(Utilities.newBlob(String(s)).getBytes(),Utilities.newBlob(p).getBytes()));}
function hex_(a){return a.map(function(b){return ('0'+(b&255).toString(16)).slice(-2);}).join('');}
function authFail_(){return {ok:false,auth:true,error:'Session expired. Sign in again.'};}
function fail_(s){return {ok:false,error:s};}
function json_(o){return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);}
