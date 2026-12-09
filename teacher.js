(function(){
  var API_URL='https://script.google.com/macros/s/AKfycby7NSV_qV9jt9S-SeWiJqc4rkKMoJjf9onYJHUxK7P6RMOTGll27NZQs5xfw9WZzQ3Gbg/exec',KEY='lexoyTeacher.session';
  function api(p){if(API_URL.indexOf('PASTE_')===0)return Promise.resolve({ok:false,error:'Set the Teacher Apps Script URL in teacher.js.'});var controller=new AbortController(),slow=['teacher_login','teacher_verify','teacher_resend'].indexOf(p.action)!==-1,timer=setTimeout(function(){controller.abort();},slow?60000:20000);return fetch(API_URL,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(p),signal:controller.signal}).then(function(r){return r.json();}).catch(function(){return {ok:false,error:'The server did not respond in time. Check your connection and try again.'};}).finally(function(){clearTimeout(timer);});}
  function get(){try{return JSON.parse(localStorage.getItem(KEY)||'null');}catch(e){return null;}}
  function set(s){localStorage.setItem(KEY,JSON.stringify({token:s.token,username:s.username}));}
  function clear(){localStorage.removeItem(KEY);}
  function logout(){var s=get();clear();if(s)api({action:'teacher_logout',token:s.token});location.replace('login.html');}
  window.Teacher={api:api,get:get,set:set,clear:clear,logout:logout};
  if(window.TEACHER_LOGIN)return;
  var s=get();if(!s||!s.token){location.replace('login.html');return;}
  api({action:'teacher_me',token:s.token}).then(function(r){if(!r.ok){clear();location.replace('login.html');}});
})();
