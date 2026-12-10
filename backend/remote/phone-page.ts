import crypto from 'node:crypto';
import { PHONE_MASCOT } from './phone-mascot.ts';

/**
 * The page a phone opens from the QR code, laid out like a mobile AI chat app: a top bar (bots,
 * the current bot, new chat), the conversation, and a rounded composer at the bottom. The Nimbus
 * mascot greets you on an empty chat and sits beside each reply.
 *
 * The key arrives in the #fragment (never sent as part of a URL), is moved to sessionStorage, and
 * goes out only as an Authorization header to this computer.
 */

const STYLE = `
:root{color-scheme:light dark;--bg:#fff;--fg:#0d0d0d;--mut:#6b6b6b;--sub:#f2f2f2;--line:#e6e6e6;--card:#fff;--btn:#0d0d0d;--btnfg:#fff;--sheet:#fff;--shadow:0 1px 2px rgba(0,0,0,.04),0 4px 16px rgba(0,0,0,.06)}
@media (prefers-color-scheme:dark){:root{--bg:#000;--fg:#f4f4f4;--mut:#9a9a9a;--sub:#1c1c1c;--line:#2a2a2a;--card:#141414;--btn:#f4f4f4;--btnfg:#000;--sheet:#141414;--shadow:none}}
*{box-sizing:border-box;margin:0;padding:0;-webkit-tap-highlight-color:transparent}
html,body{height:100%;background:var(--bg);color:var(--fg);font:16px/1.5 -apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",Roboto,sans-serif;-webkit-text-size-adjust:100%}
body{display:flex;flex-direction:column;height:100dvh;overflow:hidden}
button{font:inherit;color:inherit;background:none;border:0;cursor:pointer}
.ic{width:40px;height:40px;border-radius:999px;display:flex;align-items:center;justify-content:center;flex-shrink:0}
.ic:active{background:var(--sub)}
header{display:grid;grid-template-columns:40px 1fr 40px;align-items:center;gap:8px;padding:calc(env(safe-area-inset-top) + 6px) 8px 6px}
#who{justify-self:center;display:flex;align-items:center;gap:4px;font-size:16px;font-weight:600;letter-spacing:-.01em;padding:6px 10px;border-radius:999px;max-width:100%}
#who span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#who:active{background:var(--sub)}
main{flex:1;overflow-y:auto;overscroll-behavior:contain;padding:8px 18px 20px}
.empty{min-height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:6px;padding-bottom:40px}
.empty h1{font-size:24px;font-weight:600;letter-spacing:-.02em;margin-top:10px}
.empty p{color:var(--mut);font-size:15px;max-width:290px}
.float{animation:float 4.5s ease-in-out infinite}
@keyframes float{0%,100%{transform:translateY(0)}50%{transform:translateY(-6px)}}
@media (prefers-reduced-motion:reduce){.float,.shim{animation:none}}
.u{display:flex;justify-content:flex-end;margin:18px 0 6px}
.u div{max-width:82%;background:var(--sub);padding:10px 16px;border-radius:22px 22px 6px 22px;white-space:pre-wrap;word-break:break-word}
.a{margin:14px 0}
.a .h{display:flex;align-items:center;gap:8px;margin-bottom:4px;color:var(--mut);font-size:13px;font-weight:500}
.a .h svg{display:block}
.a .t{word-break:break-word}
.fold{max-height:340px;overflow:hidden;-webkit-mask-image:linear-gradient(#000 calc(100% - 64px),transparent);mask-image:linear-gradient(#000 calc(100% - 64px),transparent)}
.more{margin-top:8px;min-height:36px;font-size:14px;font-weight:600;padding:6px 14px;border-radius:999px;box-shadow:inset 0 0 0 1px var(--line)}
.t>*+*{margin-top:10px}
.t h3,.t h4,.t h5,.t h6{font-size:17px;font-weight:600;letter-spacing:-.01em;margin-top:18px}
.t ul,.t ol{padding-left:22px}
.t li+li{margin-top:4px}
.t code{font:14px ui-monospace,SFMono-Regular,Menlo,monospace;background:var(--sub);padding:1px 5px;border-radius:6px}
.t pre{font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;background:var(--sub);padding:12px 14px;border-radius:14px;overflow-x:auto;white-space:pre}
.t a{color:inherit;text-decoration:underline;text-underline-offset:2px}
.shim{background:linear-gradient(90deg,var(--mut) 0%,var(--fg) 50%,var(--mut) 100%);background-size:200% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:shim 1.6s linear infinite}
@keyframes shim{to{background-position:-200% 0}}
footer{padding:0 10px calc(env(safe-area-inset-bottom) + 10px)}
#ask{display:none;margin:0 2px 10px;padding:14px 16px;border-radius:22px;background:var(--sub)}
#ask p{font-size:15px;white-space:pre-wrap;margin-bottom:12px}
.row{display:flex;gap:8px}
.pill{font-weight:600;font-size:15px;border-radius:999px;padding:10px 18px}
.pri{background:var(--btn);color:var(--btnfg)}
.sec{box-shadow:inset 0 0 0 1px var(--line)}
form{background:var(--card);border:1px solid var(--line);border-radius:28px;padding:12px 10px 10px 18px;box-shadow:var(--shadow)}
textarea{display:block;width:100%;border:0;outline:0;resize:none;background:transparent;color:var(--fg);font:inherit;font-size:17px;line-height:1.4;max-height:160px;padding:2px 8px 10px 0}
textarea::placeholder{color:var(--mut)}
.bar{display:flex;align-items:center;justify-content:space-between;gap:8px}
#chip{display:flex;align-items:center;gap:6px;margin-left:-8px;padding:5px 12px 5px 6px;border-radius:999px;box-shadow:inset 0 0 0 1px var(--line);font-size:14px;font-weight:500;max-width:70%}
#chip span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#chip svg{flex-shrink:0;display:block}
#go{width:40px;height:40px;border-radius:999px;background:var(--btn);color:var(--btnfg);display:flex;align-items:center;justify-content:center;flex-shrink:0;transition:opacity .15s}
#go:disabled{opacity:.25}
#veil{position:fixed;inset:0;background:rgba(0,0,0,.35);opacity:0;pointer-events:none;transition:opacity .2s}
#veil.on{opacity:1;pointer-events:auto}
#sheet{position:fixed;left:0;right:0;bottom:0;max-height:75dvh;overflow-y:auto;background:var(--sheet);border-radius:24px 24px 0 0;padding:8px 8px calc(env(safe-area-inset-bottom) + 12px);transform:translateY(100%);transition:transform .25s cubic-bezier(.2,.8,.2,1)}
#sheet.on{transform:none}
#sheet .grab{width:36px;height:5px;border-radius:9px;background:var(--line);margin:4px auto 10px}
#sheet h2{font-size:13px;font-weight:600;color:var(--mut);padding:4px 14px 8px}
.bot{display:flex;align-items:center;gap:12px;width:100%;text-align:left;padding:10px 14px;border-radius:16px;font-size:16px}
.bot:active,.bot.cur{background:var(--sub)}
.bot .e{width:36px;height:36px;border-radius:11px;display:flex;align-items:center;justify-content:center;flex-shrink:0}
.bot .n{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pg{list-style:none;margin:6px 0 0;padding:0;font-size:15px}
.pg li{display:flex;gap:10px;align-items:flex-start;padding:3px 0;color:var(--mut)}
.pg li.now{color:var(--fg);font-weight:500}
.pg li.done{text-decoration:line-through;text-decoration-color:var(--line)}
.pg i{font-style:normal;width:16px;flex-shrink:0;text-align:center}
.pg li.now i{animation:pulse 1.2s ease-in-out infinite}
@keyframes pulse{50%{opacity:.35}}
.see{margin-left:auto;font-size:13px;font-weight:600;color:var(--fg);padding:4px 12px;border-radius:999px;box-shadow:inset 0 0 0 1px var(--line)}
.see:active{background:var(--sub)}
.sheetbtn{display:flex;align-items:center;gap:12px;width:100%;text-align:left;padding:12px 14px;border-radius:16px;font-size:16px;margin-top:6px;border-top:1px solid var(--line)}
#sheet h2.tk{margin-top:10px;border-top:1px solid var(--line);padding-top:14px}
.task{display:flex;align-items:center;gap:10px;padding:8px 14px}
.task div{flex:1;min-width:0}
.task b{display:block;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.task small{color:var(--mut);font-size:13px}
.task button{font-size:13px;font-weight:600;padding:5px 11px;border-radius:999px;box-shadow:inset 0 0 0 1px var(--line)}
.tkhint{color:var(--mut);font-size:14px;padding:2px 14px 6px}
#toast{position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom) + 96px);transform:translate(-50%,12px);max-width:88%;background:var(--btn);color:var(--btnfg);font-size:14px;line-height:1.4;padding:10px 16px;border-radius:16px;white-space:pre-wrap;opacity:0;pointer-events:none;transition:opacity .2s,transform .2s}
#toast.on{opacity:1;transform:translate(-50%,0)}
#shot{position:fixed;inset:0;background:rgba(0,0,0,.92);display:none;align-items:center;justify-content:center;padding:calc(env(safe-area-inset-top) + 12px) 8px calc(env(safe-area-inset-bottom) + 12px);flex-direction:column;gap:12px;color:#fff;font-size:14px}
#shot.on{display:flex}
#shot img{max-width:100%;max-height:85dvh;border-radius:10px;object-fit:contain}
#err{margin:auto;padding:32px;text-align:center;color:var(--mut)}
#err h1{color:var(--fg);font-size:20px;margin:12px 0 6px}
`;

const SCRIPT = `
(function(){
var M=${JSON.stringify({ idle: PHONE_MASCOT.idle, thinking: PHONE_MASCOT.thinking, small: PHONE_MASCOT.small })};
var h=location.hash.match(/k=([0-9a-f]{64})/);
if(h){sessionStorage.setItem('nk',h[1]);history.replaceState(null,'',location.pathname);}
var key=sessionStorage.getItem('nk');
var $=function(id){return document.getElementById(id)};
var main=$('m'),box=$('t'),go=$('go'),ask=$('ask'),sheet=$('sheet'),veil=$('veil');
var state=null,sending=false,last='',F={},fv='',chipFor='';
function face(id){return F[id]||M}
function tint(hex,a){var m=/^#?([0-9a-f]{6})$/i.exec(hex||'');if(!m)return 'rgba(113,113,122,'+a+')';var n=parseInt(m[1],16);return 'rgba('+(n>>16&255)+','+(n>>8&255)+','+(n&255)+','+a+')'}
function svg(html,cls){var d=document.createElement('div');if(cls)d.className=cls;d.innerHTML=html;return d}
function fail(title,msg){document.body.innerHTML='';var d=document.createElement('div');d.id='err';d.append(svg(M.idle));var a=document.createElement('h1');a.textContent=title;var b=document.createElement('p');b.textContent=msg;d.append(a,b);document.body.append(d)}
if(!key){fail('Scan the code again','Open Nimbus on your computer, go to Settings, Phone, and scan the QR code.');return}
function api(method,body,path){return fetch('/api/'+(path||(method==='GET'?'state':'do')),{method:method,headers:Object.assign({authorization:'Bearer '+key},body?{'content-type':'application/json'}:{}),body:body?JSON.stringify(body):undefined,cache:'no-store'}).then(function(r){if(r.status===401){sessionStorage.removeItem('nk');fail('This code was turned off','Scan the new QR code in Nimbus, under Settings, Phone.');throw new Error('401')}if(r.status===429)throw new Error('Too many tries. Wait a minute.');return r.json().then(function(j){if(!r.ok)throw new Error(j.error||'Failed');return j})})}
function txt(tag,cls,text){var d=document.createElement(tag);if(cls)d.className=cls;d.textContent=text;return d}
function inline(el,s){var re=/(\\*\\*[^*]+\\*\\*|\\x60[^\\x60]+\\x60|\\[[^\\]]+\\]\\(https?:\\/\\/[^)\\s]+\\)|\\*[^*\\s][^*]*\\*)/g,i=0,m;while((m=re.exec(s))){if(m.index>i)el.append(s.slice(i,m.index));var t=m[0],n;if(t.slice(0,2)==='**')n=txt('strong','',t.slice(2,-2));else if(t[0]==='\\x60')n=txt('code','',t.slice(1,-1));else if(t[0]==='['){var k=t.indexOf('](');n=txt('a','',t.slice(1,k));n.href=t.slice(k+2,-1);n.target='_blank';n.rel='noopener noreferrer'}else n=txt('em','',t.slice(1,-1));el.append(n);i=m.index+t.length}if(i<s.length)el.append(s.slice(i))}
function md(text){var root=document.createElement('div');root.className='t';var lines=text.split('\\n'),list=null,para=null,i=0;
  function end(){list=null;para=null}
  while(i<lines.length){var l=lines[i];
    if(/^\\x60\\x60\\x60/.test(l)){end();var code=[];i++;while(i<lines.length&&!/^\\x60\\x60\\x60/.test(lines[i]))code.push(lines[i++]);i++;var pre=document.createElement('pre');pre.textContent=code.join('\\n');root.append(pre);continue}
    var h=/^(#{1,4})\\s+(.*)$/.exec(l),b=/^\\s*[-*\\u2022]\\s+(.*)$/.exec(l),o=/^\\s*(\\d+)[.)]\\s+(.*)$/.exec(l);
    if(!l.trim()){end()}
    else if(h){end();var e=document.createElement('h'+(h[1].length+2));inline(e,h[2]);root.append(e)}
    else if(b||o){var tag=b?'ul':'ol';if(!list||list.tagName.toLowerCase()!==tag){para=null;list=document.createElement(tag);if(o)list.start=+o[1];root.append(list)}var li=document.createElement('li');inline(li,b?b[1]:o[2]);list.append(li)}
    else{list=null;if(para){para.append(document.createElement('br'))}else{para=document.createElement('p');root.append(para)}inline(para,l)}
    i++}
  return root}
var MARK={completed:'\u2713',in_progress:'\u25B6',pending:'\u25CB',cancelled:'\u2013'};
function reply(bot,name,text,thinking,progress,now){var a=document.createElement('div');a.className='a';var hd=document.createElement('div');hd.className='h';var cur=null;(progress||[]).forEach(function(p){if(!cur&&p.status==='in_progress')cur=p.content});hd.append(svg(face(bot).small).firstChild,txt('span',thinking?'shim':'',thinking?(now||cur||'Getting started'):name));
  if(thinking){var see=txt('button','see','See screen');see.type='button';see.addEventListener('click',screen);hd.append(see)}
  a.append(hd);
  if(progress&&progress.length){var ul=document.createElement('ul');ul.className='pg';progress.slice(0,12).forEach(function(p){var li=document.createElement('li');li.className=p.status==='in_progress'?'now':p.status==='completed'?'done':'';li.append(txt('i','',MARK[p.status]||MARK.pending),txt('span','',p.content));ul.append(li)});a.append(ul)}
  if(text){var body=md(text);a.append(body);a.fold={body:body,id:bot+text}}return a}
// Long replies show their start and See more; what you opened stays open when the chat refreshes
var opened={};
function fold(a){var f=a.fold;if(!f||f.body.scrollHeight<500)return;var b=txt('button','more','');b.type='button';function draw(){var o=!!opened[f.id];f.body.classList.toggle('fold',!o);b.textContent=o?'See less':'See more';b.setAttribute('aria-expanded',String(o))}b.addEventListener('click',function(){opened[f.id]=!opened[f.id];draw();if(!opened[f.id])a.scrollIntoView({block:'nearest'})});draw();a.append(b)}
var shotUrl='';
function screen(){close();var o=$('shot'),im=$('shotimg'),cap=$('shotcap');o.classList.add('on');im.style.display='none';cap.textContent='Looking at your screen\u2026';
  fetch('/api/screen',{headers:{authorization:'Bearer '+key},cache:'no-store'}).then(function(r){if(!r.ok)return r.json().then(function(j){throw new Error(j.error||'Could not see the screen.')});return r.blob()}).then(function(b){if(shotUrl)URL.revokeObjectURL(shotUrl);shotUrl=URL.createObjectURL(b);im.src=shotUrl;im.style.display='block';cap.textContent='Your screen now. Tap to close.'}).catch(function(e){cap.textContent=e.message+' Tap to close.'})}
function renderSheet(s){var list=$('list');list.innerHTML='';s.bots.forEach(function(b){var cur=s.bot&&b.id===s.bot.id;var x=document.createElement('button');x.type='button';x.className='bot'+(cur?' cur':'');var av=svg(face(b.id).small,'e');av.style.background=tint(b.accent,cur?.22:.13);x.append(av,txt('span','n',b.name));if(cur)x.append(svg('<svg width="18" height="18" viewBox="0 0 18 18" fill="none"><path d="M4 9.5 7.5 13 14 5.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>').firstChild);x.addEventListener('click',function(){close();if(!cur)act({action:'use',bot:b.id})});list.append(x)})}
function renderTasks(s){var box=$('tasks');box.innerHTML='';var list=s.tasks||[];
  if(!list.length){box.append(txt('p','tkhint','Start a message with \u201cevery\u201d to make one, like: every morning at 8, brief me on my calendar and mail'));return}
  list.forEach(function(t,i){var row=document.createElement('div');row.className='task';var d=document.createElement('div');d.append(txt('b','',t.name),txt('small','',t.when+(t.on?'':' \u00b7 off')));var run=txt('button','','Run');run.type='button';run.addEventListener('click',function(){close();act({action:'run',n:i+1})});var stop=txt('button','','Stop');stop.type='button';stop.addEventListener('click',function(){if(confirm('Stop \u201c'+t.name+'\u201d?')){close();act({action:'cancel',n:i+1})}});row.append(d,run,stop);box.append(row)})}
var toastTimer=0;function toast(m){var t=$('toast');t.textContent=m;t.classList.add('on');clearTimeout(toastTimer);toastTimer=setTimeout(function(){t.classList.remove('on')},5000)}
function open(){if(state){renderSheet(state);renderTasks(state)}veil.classList.add('on');sheet.classList.add('on')}
function close(){veil.classList.remove('on');sheet.classList.remove('on')}
function render(s){
  state=s;var name=s.bot?s.bot.name:'Nimbus',bid=s.bot?s.bot.id:'';
  if(s.faces&&s.faces!==fv){fv=s.faces;api('GET',null,'faces').then(function(j){F=j.faces||{};last='';chipFor='';render(state)}).catch(function(){})}
  if(chipFor!==bid){chipFor=bid;var c=$('chip');if(c.firstChild&&c.firstChild.nodeName.toLowerCase()==='svg')c.firstChild.remove();c.prepend(svg(face(bid).small).firstChild)}
  $('wn').textContent=name;$('cn').textContent=name;box.placeholder='Ask '+name;
  var k=JSON.stringify([bid,s.messages,s.running,sending,s.progress||[],s.now||'']);
  if(k!==last){last=k;var end=main.scrollHeight-main.scrollTop-main.clientHeight<120;main.innerHTML='';
    if(!s.messages.length&&!sending&&!s.running){var e=document.createElement('div');e.className='empty';e.append(svg(face(bid).idle,'float'),txt('h1','','Hi, I\\u2019m '+name),txt('p','','Ask me anything. I do the work on your computer and answer here.'));main.append(e)}
    s.messages.forEach(function(m){if(m.role==='user'){var u=document.createElement('div');u.className='u';u.append(txt('div','',m.content));main.append(u)}else{var r=reply(bid,name,m.content);main.append(r);fold(r)}});
    if(s.running||sending)main.append(reply(bid,name,'',true,s.running?s.progress:null,s.running?s.now:''));
    if(end||sending)main.scrollTop=main.scrollHeight}
  if(s.ask){ask.style.display='block';$('q').textContent=s.ask}else ask.style.display='none';
  go.innerHTML=s.running?'<svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="3" fill="currentColor"/></svg>':'<svg width="18" height="18" viewBox="0 0 18 18" fill="none"><path d="M9 15V3.5M4 8.5 9 3.5l5 5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  go.setAttribute('aria-label',s.running?'Stop':'Send');
  go.disabled=!s.running&&!box.value.trim();
}
var heardAlarm=null,ac=null,ringing=null;
function unlockSound(){try{ac=ac||new (window.AudioContext||window.webkitAudioContext)();if(ac.state==='suspended')ac.resume()}catch(e){}}
document.addEventListener('touchend',unlockSound,{passive:true});document.addEventListener('click',unlockSound);
function stopAlarm(){if(ringing){clearInterval(ringing.t);ringing.el.remove();ringing=null}try{navigator.vibrate&&navigator.vibrate(0)}catch(e){}}
function ringAlarm(text){stopAlarm();var el=document.createElement('div');el.setAttribute('role','alertdialog');
  el.style.cssText='position:fixed;inset:0;z-index:99;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;background:rgba(17,17,17,.92);color:#fff;font:600 22px system-ui;text-align:center;padding:24px';
  var t=document.createElement('div');t.textContent=text;var b=document.createElement('button');b.textContent='Stop';
  b.style.cssText='font:600 18px system-ui;padding:14px 44px;border-radius:999px;border:0;background:#fff;color:#111';
  el.append(t,b);el.addEventListener('click',stopAlarm);document.body.append(el);
  var started=Date.now();function beep(){if(Date.now()-started>60000)return stopAlarm();try{navigator.vibrate&&navigator.vibrate([400,150,400])}catch(e){}
    if(!ac)return;for(var i=0;i<3;i++){var o=ac.createOscillator(),g=ac.createGain();o.type='square';o.frequency.value=i%2?1046:880;g.gain.value=0.6;o.connect(g);g.connect(ac.destination);o.start(ac.currentTime+i*0.22);o.stop(ac.currentTime+i*0.22+0.16)}}
  beep();ringing={t:setInterval(beep,1200),el:el}}
function refresh(){return api('GET').then(function(s){if(s&&s.alarm&&s.alarm.id!==heardAlarm){heardAlarm=s.alarm.id;ringAlarm(s.alarm.text)}render(s)}).catch(function(){})}
function act(body){return api('POST',body).then(function(r){if(r.state)render(r.state);if(r.text&&!r.started&&body.action!=='stop'&&body.action!=='new'&&body.action!=='use')toast(r.text);return r}).catch(function(e){if(e.message!=='401')alert(e.message)})}
$('f').addEventListener('submit',function(ev){ev.preventDefault();
  if(state&&state.running){act({action:'stop'});return}
  var text=box.value.trim();if(!text)return;box.value='';box.style.height='';sending=true;
  if(state){state.messages.push({role:'user',content:text});render(state)}
  act({action:'send',text:text}).then(function(r){sending=false;if(r&&!r.started&&state){state.messages.pop();last=''}refresh()})});
box.addEventListener('input',function(){box.style.height='';box.style.height=Math.min(box.scrollHeight,160)+'px';go.disabled=!(state&&state.running)&&!box.value.trim()});
box.addEventListener('keydown',function(e){if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&matchMedia('(pointer:fine)').matches){e.preventDefault();$('f').requestSubmit()}});
$('menu').addEventListener('click',open);$('who').addEventListener('click',open);$('chip').addEventListener('click',open);veil.addEventListener('click',close);
$('new').addEventListener('click',function(){act({action:'new'}).then(function(){box.focus()})});
$('seescreen').addEventListener('click',screen);
$('shot').addEventListener('click',function(){$('shot').classList.remove('on')});
$('yes').addEventListener('click',function(){act({action:'approve'})});
$('no').addEventListener('click',function(){act({action:'deny'})});
refresh();setInterval(function(){if(!document.hidden)refresh()},2500);
document.addEventListener('visibilitychange',function(){if(!document.hidden)refresh()});
})();
`;

const BODY = `<header>
<button id="menu" class="ic" type="button" aria-label="Bots"><svg width="22" height="22" viewBox="0 0 22 22" fill="none"><path d="M4 7h14M4 15h9" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>
<button id="who" type="button" aria-label="Choose bot"><span id="wn">Nimbus</span><svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="m3.5 5.5 3.5 3.5 3.5-3.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
<button id="new" class="ic" type="button" aria-label="New chat"><svg width="22" height="22" viewBox="0 0 22 22" fill="none"><path d="M10 4H6.5A2.5 2.5 0 0 0 4 6.5v9A2.5 2.5 0 0 0 6.5 18h9a2.5 2.5 0 0 0 2.5-2.5V12" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="M16.3 3.7a1.6 1.6 0 0 1 2.3 2.3L12 12.6l-3 .7.7-3 6.6-6.6Z" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg></button>
</header>
<main id="m" aria-live="polite"></main>
<footer>
<div id="ask" role="alert"><p id="q"></p><div class="row"><button id="yes" class="pill pri" type="button">Approve</button><button id="no" class="pill sec" type="button">Deny</button></div></div>
<form id="f"><textarea id="t" rows="1" placeholder="Ask anything" aria-label="Message" enterkeyhint="send"></textarea>
<div class="bar"><button id="chip" type="button" aria-label="Choose bot"><span id="cn">Nimbus</span></button><button id="go" type="submit" aria-label="Send" disabled></button></div></form>
</footer>
<div id="veil"></div>
<div id="sheet" role="dialog" aria-label="Bots"><div class="grab"></div><h2>Bots</h2><div id="list"></div><h2 class="tk">Tasks</h2><div id="tasks"></div><button id="seescreen" class="sheetbtn" type="button"><svg width="22" height="22" viewBox="0 0 22 22" fill="none"><rect x="3" y="4" width="16" height="11" rx="2" stroke="currentColor" stroke-width="1.8"/><path d="M8 18.5h6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>See your screen</button></div>
<div id="toast" role="status"></div>
<div id="shot" role="dialog" aria-label="Your screen"><img id="shotimg" alt="Your computer screen"><p id="shotcap"></p></div>`;

const sha = (s: string) => `'sha256-${crypto.createHash('sha256').update(s).digest('base64')}'`;

export const PHONE_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,interactive-widget=resizes-content"><meta name="referrer" content="no-referrer"><meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)"><meta name="theme-color" content="#000000" media="(prefers-color-scheme: dark)"><meta name="apple-mobile-web-app-capable" content="yes"><title>Nimbus</title><style>${STYLE}</style></head><body>${BODY}<script>${SCRIPT}</script></body></html>`;

/** Only this page's own inline style and script may run; it may talk only to this computer. */
export const PHONE_CSP = [
  "default-src 'none'",
  `style-src ${sha(STYLE)}`,
  `script-src ${sha(SCRIPT)}`,
  "connect-src 'self'",
  'img-src data: blob:',
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');
