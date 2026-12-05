/**
 * Telegram Mini App voice screen (served at GET /voice by the share-service Worker).
 *
 * Features:
 * - Strict CSP with exact SHA-256 hashes for inline style and script; connect-src limited to this
 *   Worker's origin and wss://generativelanguage.googleapis.com.
 * - Full-screen mobile UI following Telegram theme parameters (light & dark).
 * - Bot mascot orb with idle, listening (mic RMS), speaking (output RMS), and working moods.
 * - AudioWorklet 16 kHz mono PCM capture (echo cancellation on) + 24 kHz PCM playback queue with
 *   instant barge-in stop on serverContent.interrupted.
 * - Live captions (input + output transcription), live job checklist, approval step card, see-screen
 *   card, wake lock, and Telegram haptic feedback.
 * - Seamless session resumption before the ~10-minute Gemini Live connection cap and on goAway.
 */

const GEMINI_LIVE_WS_ORIGIN = 'wss://generativelanguage.googleapis.com';

const DEFAULT_ORB_SVG = `<svg viewBox="0 0 120 120" width="96" height="96" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M32 82h56c12.2 0 22-9.2 22-20.5 0-10.3-8.1-18.8-18.6-20.2C88.3 29.1 77.2 20 64 20c-14.6 0-26.6 10.9-28.1 24.9C26.7 46.8 20 54.6 20 63.8 20 73.8 25.4 82 32 82Z" fill="currentColor" fill-opacity=".14" stroke="currentColor" stroke-width="2.5"/><circle cx="48" cy="56" r="4" fill="currentColor"/><circle cx="72" cy="56" r="4" fill="currentColor"/><path d="M53 66c2.2 2.8 11.8 2.8 14 0" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg>`;

const STYLE = `
:root{
  color-scheme:light dark;
  --bg:var(--tg-theme-bg-color,#ffffff);
  --fg:var(--tg-theme-text-color,#0d0d0d);
  --mut:var(--tg-theme-hint-color,#6b6b6b);
  --sub:var(--tg-theme-secondary-bg-color,#f2f2f2);
  --btn:var(--tg-theme-button-color,#0d0d0d);
  --btnfg:var(--tg-theme-button-text-color,#ffffff);
  --line:rgba(128,128,128,.2);
  --ring:rgba(49,134,255,.28);
  --ok:#00a352;
  --warn:#b45309;
  --danger:#dc2626;
}
*{box-sizing:border-box;margin:0;padding:0;-webkit-tap-highlight-color:transparent}
html,body{height:100%;background:var(--bg);color:var(--fg);font:16px/1.45 -apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",Roboto,sans-serif;-webkit-text-size-adjust:100%}
body{display:flex;flex-direction:column;height:100dvh;overflow:hidden;padding:calc(env(safe-area-inset-top) + 10px) 18px calc(env(safe-area-inset-bottom) + 18px)}
header{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-shrink:0}
#bot{font-size:17px;font-weight:600;letter-spacing:-.015em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#pill{display:inline-flex;align-items:center;gap:6px;padding:5px 11px;border-radius:999px;background:var(--sub);font-size:12.5px;font-weight:500;color:var(--mut);flex-shrink:0}
#dot{width:7px;height:7px;border-radius:999px;background:var(--mut)}
#pill[data-s="listening"] #dot{background:var(--ok)}
#pill[data-s="speaking"] #dot{background:var(--btn)}
#pill[data-s="working"] #dot{background:var(--warn);animation:pulse 1.1s ease-in-out infinite}
#pill[data-s="error"] #dot{background:var(--danger)}
main{flex:1;min-height:0;display:flex;flex-direction:column;align-items:center;gap:14px;padding:12px 0 8px;overflow:hidden}
#stage{position:relative;width:168px;height:168px;display:flex;align-items:center;justify-content:center;flex-shrink:0;margin-top:4px}
#halo{position:absolute;inset:8px;border-radius:999px;background:radial-gradient(circle,var(--ring) 0%,transparent 70%);transform:scale(1);transition:transform 70ms linear,opacity .2s;opacity:.45;pointer-events:none}
#orb{position:relative;width:132px;height:132px;border-radius:999px;background:var(--sub);display:flex;align-items:center;justify-content:center;transition:transform 70ms linear;box-shadow:0 8px 28px rgba(0,0,0,.07)}
#orb svg{width:96px;height:96px;display:block}
#stage[data-m="idle"] #orb{animation:float 4.2s ease-in-out infinite}
#stage[data-m="working"] #halo{animation:workpulse 1.6s ease-in-out infinite;opacity:.75}
@keyframes float{0%,100%{transform:translateY(0)}50%{transform:translateY(-6px)}}
@keyframes workpulse{0%,100%{transform:scale(.95);opacity:.4}50%{transform:scale(1.18);opacity:.85}}
@keyframes pulse{50%{opacity:.35}}
#banner{display:none;width:100%;max-width:420px;border-radius:16px;padding:12px 14px;background:var(--sub);font-size:13.5px;line-height:1.4;border:1px solid var(--line)}
#banner.on{display:block}
#banner strong{display:block;font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:var(--mut);margin-bottom:3px}
#notice{display:none;width:100%;max-width:420px;border-radius:14px;padding:10px 14px;background:rgba(220,38,38,.12);color:var(--danger);font-size:13.5px;text-align:center}
#notice.on{display:block}
#feed{flex:1;min-height:0;width:100%;max-width:440px;overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:10px;padding:2px 2px 8px}
.cap{font-size:15px;line-height:1.45;word-break:break-word}
.cap.u{align-self:flex-end;max-width:86%;background:var(--sub);padding:8px 14px;border-radius:18px 18px 6px 18px}
.cap.a{align-self:flex-start;max-width:92%;color:var(--fg)}
.cap.s{align-self:center;font-size:13px;color:var(--mut);text-align:center}
#prog{display:none;width:100%;max-width:440px;border-radius:16px;background:var(--sub);padding:10px 14px;flex-shrink:0}
#prog.on{display:block}
#prog h2{font-size:12.5px;font-weight:600;color:var(--mut);margin-bottom:6px}
.pg{list-style:none;font-size:13.5px}
.pg li{display:flex;gap:8px;align-items:flex-start;padding:2px 0;color:var(--mut)}
.pg li.now{color:var(--fg);font-weight:500}
.pg li.done{text-decoration:line-through;text-decoration-color:var(--line)}
.pg i{font-style:normal;width:14px;flex-shrink:0;text-align:center}
.pg li.now i{animation:pulse 1.2s ease-in-out infinite}
#screenCard{display:none;width:100%;max-width:440px;border-radius:16px;overflow:hidden;border:1px solid var(--line);background:var(--sub);flex-shrink:0}
#screenCard.on{display:block}
#screenCard img{display:block;width:100%;max-height:150px;object-fit:cover;cursor:pointer}
#screenCard div{display:flex;align-items:center;justify-content:space-between;padding:7px 12px;font-size:12.5px;color:var(--mut)}
#shot{position:fixed;inset:0;background:rgba(0,0,0,.92);display:none;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:16px;z-index:20;color:#fff;font-size:14px}
#shot.on{display:flex}
#shot img{max-width:100%;max-height:84dvh;border-radius:10px;object-fit:contain}
footer{display:flex;align-items:center;justify-content:center;gap:18px;padding-top:10px;flex-shrink:0}
.ctl{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:128px;height:56px;border-radius:999px;border:0;font:inherit;font-size:15px;font-weight:600;cursor:pointer;transition:transform .1s,opacity .15s}
.ctl:active{transform:scale(.96)}
.ctl:disabled{opacity:.4;cursor:default}
#mute{background:var(--sub);color:var(--fg)}
#mute[aria-pressed="true"]{background:var(--fg);color:var(--bg)}
#end{background:var(--danger);color:#fff}
#startBtn{display:none;background:var(--btn);color:var(--btnfg);padding:0 26px}
#startBtn.on{display:inline-flex}
@media (prefers-reduced-motion:reduce){#stage #orb,#stage #halo,.pg li.now i{animation:none}}
`;

const SCRIPT = `
(function(){
var tg=window.Telegram&&window.Telegram.WebApp;
if(tg){try{tg.ready();tg.expand();}catch(_e){}}
var $=function(id){return document.getElementById(id)};
var botEl=$('bot'),pillEl=$('pill'),stateEl=$('state'),stageEl=$('stage'),orbEl=$('orb'),haloEl=$('halo');
var bannerEl=$('banner'),bannerTextEl=$('bannerText'),noticeEl=$('notice'),feedEl=$('feed');
var progEl=$('prog'),progTitleEl=$('progTitle'),progListEl=$('progList');
var screenCard=$('screenCard'),screenThumb=$('screenThumb'),shotEl=$('shot'),shotFull=$('shotFull');
var muteBtn=$('mute'),muteLabel=$('muteLabel'),endBtn=$('end'),startBtn=$('startBtn');

var DEFAULT_SVG=${JSON.stringify(DEFAULT_ORB_SVG)};
var MARK={completed:'\\u2713',in_progress:'\\u25B6',pending:'\\u25CB',cancelled:'\\u2013'};
var RECONNECT_MS=8.5*60*1000;

var relayWs=null,liveWs=null,nextLiveWs=null,muted=false,ended=false,working=false,micReady=false;
var currentBot={id:'',name:'Nimbus'},faces={idle:DEFAULT_SVG,thinking:DEFAULT_SVG};
var faceTransfers={},screenTransfers={};
var resumeHandle=null,reconnectTimer=null,sessionStartedAt=0,reconnecting=false,pendingToken=null,reconnectAttempts=0;
var audioCtx=null,micStream=null,micNode=null,wakeLock=null;
var playQueue=[],nextPlayAt=0,outRms=0,inRms=0,speaking=false;
var curUserCap=null,curBotCap=null,lastProgressSummary='';

function haptic(kind){
  try{if(tg&&tg.HapticFeedback)tg.HapticFeedback.impactOccurred(kind||'light');}catch(_e){}
}
function safeSvg(raw){
  if(typeof raw!=='string')return DEFAULT_SVG;
  var s=raw.trim();
  if(!/^<svg[\\s>]/i.test(s)||/<script|on[a-z]+\\s*=|javascript:/i.test(s))return DEFAULT_SVG;
  return s;
}
function setOrbFace(){
  if(!orbEl)return;
  orbEl.innerHTML=working&&faces.thinking?faces.thinking:faces.idle;
}
function setMood(m,label){
  if(stageEl)stageEl.setAttribute('data-m',m);
  if(pillEl)pillEl.setAttribute('data-s',m);
  if(stateEl&&label)stateEl.textContent=label;
  setOrbFace();
}
function speakNotice(msg){
  if(!msg||muted)return;
  try{
    if(window.speechSynthesis&&typeof SpeechSynthesisUtterance==='function'){
      window.speechSynthesis.cancel();
      var u=new SpeechSynthesisUtterance(msg);
      u.rate=1.02;
      window.speechSynthesis.speak(u);
    }
  }catch(_e){}
}
function showNotice(msg,spoken){
  if(!noticeEl)return;
  if(!msg){noticeEl.classList.remove('on');noticeEl.textContent='';return;}
  noticeEl.textContent=msg;
  noticeEl.classList.add('on');
  if(spoken)speakNotice(msg);
}
function addCaption(role,text,append){
  if(!feedEl||!text)return;
  if(append&&role==='u'&&curUserCap){curUserCap.textContent=(curUserCap.textContent+' '+text).trim();feedEl.scrollTop=feedEl.scrollHeight;return;}
  if(append&&role==='a'&&curBotCap){curBotCap.textContent=(curBotCap.textContent+text);feedEl.scrollTop=feedEl.scrollHeight;return;}
  var div=document.createElement('div');
  div.className='cap '+role;
  div.textContent=text;
  feedEl.appendChild(div);
  while(feedEl.children.length>40)feedEl.removeChild(feedEl.firstChild);
  if(role==='u'){curUserCap=div;curBotCap=null;}
  else if(role==='a'){curBotCap=div;curUserCap=null;}
  else{curUserCap=null;curBotCap=null;}
  feedEl.scrollTop=feedEl.scrollHeight;
}
function renderProgress(botName,items){
  if(!progEl||!progListEl)return;
  if(!items||!items.length){progEl.classList.remove('on');return;}
  progTitleEl.textContent=(botName||currentBot.name||'Nimbus')+' is working';
  progListEl.innerHTML='';
  items.slice(0,10).forEach(function(it){
    var li=document.createElement('li');
    li.className=it.status==='in_progress'?'now':it.status==='completed'?'done':'';
    var ic=document.createElement('i');ic.textContent=MARK[it.status]||MARK.pending;
    var sp=document.createElement('span');sp.textContent=it.content||'';
    li.appendChild(ic);li.appendChild(sp);
    progListEl.appendChild(li);
  });
  progEl.classList.add('on');
}
function setApproval(text){
  if(!bannerEl||!bannerTextEl)return;
  if(!text){bannerEl.classList.remove('on');bannerTextEl.textContent='';return;}
  bannerTextEl.textContent=text;
  bannerEl.classList.add('on');
}
function setScreenImage(b64,mime){
  var src='data:'+(mime||'image/jpeg')+';base64,'+b64;
  if(screenThumb)screenThumb.src=src;
  if(shotFull)shotFull.src=src;
  if(screenCard)screenCard.classList.add('on');
}
function acquireWakeLock(){
  try{if(navigator.wakeLock&&navigator.wakeLock.request&&!wakeLock){navigator.wakeLock.request('screen').then(function(l){wakeLock=l;l.addEventListener('release',function(){wakeLock=null;});}).catch(function(){});}}catch(_e){}
}
function releaseWakeLock(){
  try{if(wakeLock){wakeLock.release();wakeLock=null;}}catch(_e){}
}

function bytesToBase64(bytes){
  var bin='';
  for(var i=0;i<bytes.length;i++)bin+=String.fromCharCode(bytes[i]);
  return btoa(bin);
}
function base64ToInt16(b64){
  var bin=atob(b64);
  var buf=new ArrayBuffer(bin.length);
  var u8=new Uint8Array(buf);
  for(var i=0;i<bin.length;i++)u8[i]=bin.charCodeAt(i);
  return new Int16Array(buf);
}

function stopPlaybackImmediately(){
  for(var i=0;i<playQueue.length;i++){
    try{playQueue[i].stop();}catch(_e){}
  }
  playQueue=[];
  nextPlayAt=audioCtx?audioCtx.currentTime:0;
  speaking=false;
  outRms=0;
  if(!ended)setMood(working?'working':muted?'idle':'listening',working?'Working':muted?'Muted':'Listening');
}

function enqueuePcm24k(b64){
  if(!audioCtx||ended)return;
  if(audioCtx.state==='suspended')audioCtx.resume().catch(function(){});
  var i16=base64ToInt16(b64);
  if(!i16.length)return;
  var f32=new Float32Array(i16.length);
  var sum=0;
  for(var i=0;i<i16.length;i++){var v=i16[i]/32768;f32[i]=v;sum+=v*v;}
  outRms=Math.sqrt(sum/i16.length);
  var ab=audioCtx.createBuffer(1,f32.length,24000);
  ab.copyToChannel(f32,0);
  var src=audioCtx.createBufferSource();
  src.buffer=ab;
  src.connect(audioCtx.destination);
  var now=audioCtx.currentTime;
  if(nextPlayAt<now+0.02)nextPlayAt=now+0.02;
  src.start(nextPlayAt);
  nextPlayAt+=ab.duration;
  playQueue.push(src);
  speaking=true;
  setMood('speaking','Speaking');
  src.onended=function(){
    var idx=playQueue.indexOf(src);
    if(idx>=0)playQueue.splice(idx,1);
    if(!playQueue.length){
      speaking=false;
      outRms=0;
      if(!ended)setMood(working?'working':muted?'idle':'listening',working?'Working':muted?'Muted':'Listening');
    }
  };
}

function animLoop(){
  if(ended)return;
  var lvl=speaking?Math.min(1,outRms*4.5):(!muted?Math.min(1,inRms*5.5):0);
  if(orbEl&&(speaking||(!muted&&!working))){
    var s=1+lvl*0.14;
    orbEl.style.transform='scale('+s.toFixed(3)+')';
  }else if(orbEl){
    orbEl.style.transform='';
  }
  if(haloEl){
    var hs=1+lvl*0.36;
    haloEl.style.transform='scale('+hs.toFixed(3)+')';
    haloEl.style.opacity=String((0.3+lvl*0.55).toFixed(2));
  }
  inRms*=0.82;
  requestAnimationFrame(animLoop);
}

var WORKLET_CODE=[
  'class NimbusPcmCapture extends AudioWorkletProcessor{',
  'constructor(){super();this._ratio=sampleRate/16000;this._pos=0;this._acc=[];}',
  'process(inputs){',
  'var inp=inputs[0]&&inputs[0][0];if(!inp||!inp.length)return true;',
  'var sum=0;for(var i=0;i<inp.length;i++)sum+=inp[i]*inp[i];',
  'var rms=Math.sqrt(sum/inp.length);',
  'while(this._pos<inp.length){',
  'var idx=Math.floor(this._pos);',
  'var s=Math.max(-1,Math.min(1,inp[idx]));',
  'this._acc.push(s<0?s*0x8000:s*0x7fff);',
  'this._pos+=this._ratio;',
  '}',
  'this._pos-=inp.length;',
  'if(this._acc.length>=1600){',
  'var out=new Int16Array(this._acc.length);',
  'for(var j=0;j<this._acc.length;j++)out[j]=this._acc[j];',
  'this._acc=[];',
  'this.port.postMessage({pcm:out.buffer,rms:rms},[out.buffer]);',
  '}',
  'return true;',
  '}',
  '}',
  'registerProcessor("nimbus-pcm-capture",NimbusPcmCapture);'
].join('\\n');

async function startMic(){
  if(micReady)return true;
  try{
    var AC=window.AudioContext||window.webkitAudioContext;
    if(!audioCtx)audioCtx=new AC();
    if(audioCtx.state==='suspended')await audioCtx.resume();
    micStream=await navigator.mediaDevices.getUserMedia({
      audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true,channelCount:1}
    });
    var blob=new Blob([WORKLET_CODE],{type:'application/javascript'});
    var workletUrl=URL.createObjectURL(blob);
    await audioCtx.audioWorklet.addModule(workletUrl);
    URL.revokeObjectURL(workletUrl);
    var src=audioCtx.createMediaStreamSource(micStream);
    micNode=new AudioWorkletNode(audioCtx,'nimbus-pcm-capture');
    micNode.port.onmessage=function(ev){
      if(muted||ended)return;
      inRms=ev.data.rms||0;
      if(liveWs&&liveWs.readyState===1){
        var b64=bytesToBase64(new Uint8Array(ev.data.pcm));
        liveWs.send(JSON.stringify({realtimeInput:{audio:{mimeType:'audio/pcm;rate=16000',data:b64}}}));
      }
    };
    src.connect(micNode);
    micReady=true;
    if(startBtn)startBtn.classList.remove('on');
    acquireWakeLock();
    haptic('medium');
    return true;
  }catch(err){
    showNotice('Microphone access is needed for voice. Tap Start mic to allow it.');
    if(startBtn)startBtn.classList.add('on');
    return false;
  }
}

function sendLiveTextNote(text){
  if(!liveWs||liveWs.readyState!==1||!text)return;
  liveWs.send(JSON.stringify({
    clientContent:{turns:[{role:'user',parts:[{text:text}]}],turnComplete:true}
  }));
}

function scheduleSessionRefresh(delayMs){
  clearTimeout(reconnectTimer);
  reconnectTimer=setTimeout(function(){
    if(ended||reconnecting)return;
    requestSessionRefresh('');
  },typeof delayMs==='number'&&delayMs>=0?delayMs:RECONNECT_MS);
}

function requestSessionRefresh(reason){
  if(ended||reconnecting||!relayWs||relayWs.readyState!==1)return;
  reconnecting=true;
  if(reason)addCaption('s',reason,false);
  relayWs.send(JSON.stringify({type:'request_token',resumeHandle:resumeHandle}));
}

function connectGeminiLive(tok){
  if(ended)return;
  var isOverlap=Boolean(liveWs&&liveWs.readyState===1);
  var ws=new WebSocket(tok.wsUrl);
  if(isOverlap){
    if(nextLiveWs){try{nextLiveWs.close(1000,'Superseded');}catch(_e){}}
    nextLiveWs=ws;
  }else{
    liveWs=ws;
  }
  sessionStartedAt=Date.now();
  reconnecting=false;

  ws.addEventListener('open',function(){
    var setup={model:'models/'+tok.model,generationConfig:{responseModalities:['AUDIO']},inputAudioTranscription:{},outputAudioTranscription:{}};
    if(resumeHandle)setup.sessionResumption={handle:resumeHandle};
    ws.send(JSON.stringify({setup:setup}));
  });

  ws.addEventListener('message',function(ev){
    var raw=ev.data;
    if(raw instanceof Blob){raw.text().then(function(s){handleLiveJson(ws,s);}).catch(function(){});return;}
    handleLiveJson(ws,String(raw||''));
  });

  ws.addEventListener('close',function(ev){
    if(nextLiveWs===ws){
      nextLiveWs=null;
      return;
    }
    if(liveWs!==ws)return;
    liveWs=null;
    clearTimeout(reconnectTimer);
    if(ended)return;
    if(!navigator.onLine){
      showNotice('No internet connection. Reconnect and reopen Voice; typing works when you are back online.',true);
      setMood('error','No network');
      return;
    }
    if(ev.code===4029){
      showNotice('Free quota used up for today. Typing still works in Telegram.',true);
      setMood('error','Quota reached');
      return;
    }
    if(ev.code===1008||ev.code===4003){
      showNotice('Your Google AI Studio key was revoked or rejected. Update it in Settings, Phone, Voice. Typing still works.',true);
      setMood('error','Key not accepted');
      return;
    }
    if(relayWs&&relayWs.readyState===1&&reconnectAttempts<5){
      reconnectAttempts++;
      requestSessionRefresh('Reconnecting voice...');
    }else{
      showNotice('Voice connection dropped. Check your network and reopen Voice.',true);
      setMood('error','Offline');
    }
  });

  ws.addEventListener('error',function(){
    if(!ended&&!navigator.onLine){
      showNotice('No internet connection. Reconnect and try again.',true);
      setMood('error','No network');
    }
  });
}

function handleLiveJson(ws,str){
  var d;
  try{d=JSON.parse(str);}catch(_e){return;}
  if(d.setupComplete){
    // Seamless handoff: swap to the resumed socket only after setupComplete, then close the old one quietly.
    if(nextLiveWs===ws){
      var oldWs=liveWs;
      liveWs=ws;
      nextLiveWs=null;
      if(oldWs&&oldWs!==ws){try{oldWs.close(1000,'Resumed');}catch(_e){}}
    }
    reconnectAttempts=0;
    scheduleSessionRefresh(RECONNECT_MS);
    showNotice('');
    setMood(working?'working':muted?'idle':'listening',working?'Working':muted?'Muted':'Listening');
    void startMic();
    return;
  }
  if(ws!==liveWs)return;
  if(d.sessionResumptionUpdate&&d.sessionResumptionUpdate.resumable&&d.sessionResumptionUpdate.newHandle){
    resumeHandle=d.sessionResumptionUpdate.newHandle;
  }
  if(d.goAway){
    // Server warned this connection is about to hit the 10-minute cap: overlap-reconnect immediately.
    requestSessionRefresh('');
  }
  if(d.toolCall&&Array.isArray(d.toolCall.functionCalls)){
    d.toolCall.functionCalls.forEach(function(fc){
      if(relayWs&&relayWs.readyState===1){
        relayWs.send(JSON.stringify({type:'tool_call',callId:fc.id||'',name:fc.name||'',args:fc.args||{}}));
      }
    });
  }
  var sc=d.serverContent;
  if(!sc)return;
  if(sc.interrupted){
    stopPlaybackImmediately();
    curBotCap=null;
  }
  if(sc.inputTranscription&&sc.inputTranscription.text){
    addCaption('u',sc.inputTranscription.text,true);
  }
  if(sc.outputTranscription&&sc.outputTranscription.text){
    addCaption('a',sc.outputTranscription.text,true);
  }
  if(sc.modelTurn&&Array.isArray(sc.modelTurn.parts)){
    sc.modelTurn.parts.forEach(function(p){
      if(p.inlineData&&p.inlineData.data&&String(p.inlineData.mimeType||'').indexOf('audio/pcm')===0){
        enqueuePcm24k(p.inlineData.data);
      }
    });
  }
  if(sc.turnComplete){
    curUserCap=null;
    curBotCap=null;
  }
}

function handleRelayJson(str){
  var d;
  try{d=JSON.parse(str);}catch(_e){return;}
  if(d.type==='admitted'){
    if(d.bot){currentBot=d.bot;if(botEl)botEl.textContent=d.bot.name||'Nimbus';}
    working=Boolean(d.running);
    if(d.progress&&d.progress.length)renderProgress(currentBot.name,d.progress);
    if(d.pendingApproval)setApproval(d.pendingApproval);
    setMood('idle','Starting voice…');
    return;
  }
  if(d.type==='refused'){
    showNotice(d.reason||'This chat is not paired with Nimbus.');
    setMood('error','Not allowed');
    return;
  }
  if(d.type==='voice_error'){
    reconnecting=false;
    showNotice((d.message||'Could not start voice.')+' Typing still works in Telegram.',true);
    setMood('error',d.code==='quota'?'Quota reached':d.code==='key_invalid'?'Key not accepted':'Unavailable');
    return;
  }
  if(d.type==='face'){
    if(d.mood==='idle'||d.mood==='thinking'){faces[d.mood]=safeSvg(d.svg);setOrbFace();}
    return;
  }
  if(d.type==='face_start'){
    faceTransfers[d.transferId]={mood:d.mood,total:d.total,parts:[]};
    return;
  }
  if(d.type==='face_chunk'){
    var ft=faceTransfers[d.transferId];
    if(!ft)return;
    ft.parts[d.index]=d.data;
    if(ft.parts.filter(Boolean).length===ft.total){
      faces[ft.mood]=safeSvg(ft.parts.join(''));
      delete faceTransfers[d.transferId];
      setOrbFace();
    }
    return;
  }
  if(d.type==='screen_start'){
    screenTransfers[d.transferId]={mime:d.mimeType,total:d.total,parts:[]};
    return;
  }
  if(d.type==='screen_chunk'){
    var st=screenTransfers[d.transferId];
    if(st)st.parts[d.index]=d.data;
    return;
  }
  if(d.type==='screen_end'){
    var doneSt=screenTransfers[d.transferId];
    if(doneSt){setScreenImage(doneSt.parts.join(''),doneSt.mime);delete screenTransfers[d.transferId];}
    return;
  }
  if(d.type==='session_token'){
    if(d.bot){currentBot=d.bot;if(botEl)botEl.textContent=d.bot.name||'Nimbus';}
    pendingToken=d;
    connectGeminiLive(d);
    return;
  }
  if(d.type==='state'){
    if(d.bot){currentBot=d.bot;if(botEl)botEl.textContent=d.bot.name||'Nimbus';}
    working=Boolean(d.running);
    setOrbFace();
    return;
  }
  if(d.type==='job_started'){
    working=true;
    setMood('working','Working');
    return;
  }
  if(d.type==='progress'){
    working=true;
    renderProgress(d.botName,d.items);
    setMood(speaking?'speaking':'working',speaking?'Speaking':'Working');
    var active=null;
    (d.items||[]).forEach(function(it){if(!active&&it.status==='in_progress')active=it.content;});
    if(active&&active!==lastProgressSummary){
      lastProgressSummary=active;
      sendLiveTextNote('[Bot progress update] '+active+'. Give a very brief spoken update.');
    }
    return;
  }
  if(d.type==='approval'){
    setApproval(d.text||'');
    sendLiveTextNote('[Approval needed] Read this step aloud and ask for an explicit spoken yes or no: '+(d.text||''));
    return;
  }
  if(d.type==='approval_clear'){
    setApproval('');
    return;
  }
  if(d.type==='bot_reply'){
    working=false;
    lastProgressSummary='';
    if(progEl)progEl.classList.remove('on');
    if(!d.askApproval)setApproval('');
    setMood(speaking?'speaking':muted?'idle':'listening',speaking?'Speaking':muted?'Muted':'Listening');
    sendLiveTextNote('[Bot result from '+(d.botName||currentBot.name)+'] '+(d.text||'Done.')+' Share the key result naturally in one or two spoken sentences.');
    return;
  }
  if(d.type==='tool_result'){
    if(liveWs&&liveWs.readyState===1){
      liveWs.send(JSON.stringify({
        toolResponse:{functionResponses:[{id:d.callId||'',name:d.name||'',response:{ok:Boolean(d.ok),result:String(d.result||'')}}]}
      }));
    }
    return;
  }
  if(d.type==='error'){
    showNotice(d.message||'Something went wrong.');
  }
}

function hangUp(){
  if(ended)return;
  ended=true;
  haptic('medium');
  clearTimeout(reconnectTimer);
  stopPlaybackImmediately();
  releaseWakeLock();
  if(micNode){try{micNode.disconnect();}catch(_e){}micNode=null;}
  if(micStream){micStream.getTracks().forEach(function(t){t.stop();});micStream=null;}
  if(audioCtx){try{audioCtx.close();}catch(_e){}audioCtx=null;}
  if(nextLiveWs){try{nextLiveWs.close(1000,'User hung up');}catch(_e){}nextLiveWs=null;}
  if(liveWs){try{liveWs.close(1000,'User hung up');}catch(_e){}liveWs=null;}
  if(relayWs){try{relayWs.close(1000,'User hung up');}catch(_e){}relayWs=null;}
  setMood('idle','Ended');
  if(tg&&tg.close)try{tg.close();}catch(_e){}
}

if(muteBtn){
  muteBtn.addEventListener('click',function(){
    muted=!muted;
    haptic('light');
    muteBtn.setAttribute('aria-pressed',muted?'true':'false');
    if(muteLabel)muteLabel.textContent=muted?'Unmute':'Mute';
    setMood(speaking?'speaking':working?'working':muted?'idle':'listening',speaking?'Speaking':working?'Working':muted?'Muted':'Listening');
  });
}
if(endBtn)endBtn.addEventListener('click',hangUp);
if(startBtn)startBtn.addEventListener('click',function(){void startMic();});
if(screenThumb)screenThumb.addEventListener('click',function(){if(shotEl)shotEl.classList.add('on');});
if(shotEl)shotEl.addEventListener('click',function(){shotEl.classList.remove('on');});
document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible'&&!ended&&micReady)acquireWakeLock();});
window.addEventListener('offline',function(){if(!ended){showNotice('No internet connection. Typing still works when you are back online.');setMood('error','No network');}});
window.addEventListener('online',function(){if(!ended&&!liveWs&&pendingToken)requestSessionRefresh('Back online. Reconnecting...');});

setOrbFace();
requestAnimationFrame(animLoop);

var params=new URLSearchParams(location.search);
var relayId=params.get('r')||'';
if(!/^[a-f0-9]{16,64}$/.test(relayId)){
  showNotice('Open Voice from your paired Nimbus Telegram chat.');
  setMood('error','Not linked');
  return;
}
var proto=location.protocol==='https:'?'wss:':'ws:';
relayWs=new WebSocket(proto+'//'+location.host+'/relay/'+relayId+'/phone');
relayWs.addEventListener('open',function(){
  setMood('idle','Checking in…');
  relayWs.send(JSON.stringify({type:'join',initData:tg&&tg.initData?tg.initData:''}));
});
relayWs.addEventListener('message',function(ev){handleRelayJson(String(ev.data||''));});
relayWs.addEventListener('close',function(ev){
  if(ended)return;
  stopPlaybackImmediately();
  if(liveWs){try{liveWs.close(1000,'Relay closed');}catch(_e){}liveWs=null;}
  if(ev.code===4404){
    showNotice('Your computer is asleep or Nimbus is closed. Wake your computer and reopen Voice.',true);
    setMood('error','Computer offline');
  }else if(ev.code===4003){
    showNotice('This chat is not paired with Nimbus.',true);
    setMood('error','Not allowed');
  }else if(ev.code===4009){
    showNotice('Voice was opened on another device.',false);
    setMood('idle','Ended');
  }else{
    showNotice('Disconnected from Nimbus. Reopen Voice from Telegram to talk again.',true);
    setMood('error','Disconnected');
  }
});
})();
`;

async function sha256Base64(text) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  let bin = '';
  for (const b of new Uint8Array(bytes)) bin += String.fromCharCode(b);
  return btoa(bin);
}

let cached = null;

/** Builds the Mini App HTML and exact CSP hashes (cached per isolate). */
export async function getVoicePage(origin) {
  if (!cached) {
    const [styleHash, scriptHash] = await Promise.all([sha256Base64(STYLE), sha256Base64(SCRIPT)]);
    const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Nimbus Voice</title><script src="https://telegram.org/js/telegram-web-app.js"></script><style>${STYLE}</style></head><body><header><div id="bot">Nimbus</div><div id="pill" data-s="idle"><span id="dot"></span><span id="state">Connecting</span></div></header><main><div id="stage" data-m="idle"><div id="halo"></div><div id="orb" aria-live="polite"></div></div><div id="notice" role="alert"></div><div id="banner" role="status"><strong>Needs your OK — say yes or no</strong><span id="bannerText"></span></div><div id="prog"><h2 id="progTitle">Working</h2><ul id="progList" class="pg"></ul></div><div id="screenCard"><img id="screenThumb" alt="Your computer screen"><div><span>Your screen now</span><span>Tap to enlarge</span></div></div><div id="feed" aria-live="polite"></div></main><div id="shot"><img id="shotFull" alt="Your computer screen"><span>Tap anywhere to close</span></div><footer><button id="startBtn" class="ctl" type="button">Start mic</button><button id="mute" class="ctl" type="button" aria-pressed="false"><span id="muteLabel">Mute</span></button><button id="end" class="ctl" type="button">Hang up</button></footer><script>${SCRIPT}</script></body></html>`;
    cached = { html, styleHash, scriptHash };
  }
  const wsOrigin = origin.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
  const csp = [
    "default-src 'none'",
    `style-src 'sha256-${cached.styleHash}'`,
    `script-src 'sha256-${cached.scriptHash}' https://telegram.org`,
    `connect-src 'self' ${wsOrigin} ${GEMINI_LIVE_WS_ORIGIN}`,
    'img-src data: blob:',
    'media-src blob:',
    'worker-src blob:',
    'frame-ancestors https://web.telegram.org https://*.telegram.org',
  ].join('; ');
  return { html: cached.html, csp, styleHash: cached.styleHash, scriptHash: cached.scriptHash, script: SCRIPT };
}
