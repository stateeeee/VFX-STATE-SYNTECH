/* ═══════════════════════════════════════════════════════════════════════
   SYNTECH-UNIFORM — DAY MODE bridge (operator request B1, 2026-10-28).
   The shell's sun/moon toggle puts data-syn-theme="day"|"night" on the effect's
   <iframe> and posts {type:'syn:theme', payload:{mode}} to it. This mirrors that
   on <html data-syn-theme> (+ data-syn-fx = the effect id, so day CSS can be
   scoped per effect): read from window.frameElement at boot, followed through a
   MutationObserver on the attribute and through the message. Standalone (no
   frameElement) → night, exactly the original look. The same snippet sits in
   syn-chrome.js AND syn-extras.js (BOKEH loads only the latter); it runs once.
   Every day rule lives in ../shared/syn-chrome.css under html[data-syn-theme="day"];
   a page that does not link that sheet (BOKEH) gets it injected while day is on.
   ═══════════════════════════════════════════════════════════════════════ */
(function(){
  'use strict';
  if(window.SynTheme) return;
  var root=document.documentElement;
  var src=''; try{ src=(document.currentScript&&document.currentScript.src)||''; }catch(e){}
  var fx=/\/effects\/([^\/]+)\//.exec(location.pathname);
  if(fx) root.setAttribute('data-syn-fx', fx[1]);
  function frameEl(){ try{ return window.frameElement||null; }catch(e){ return null; } }
  function norm(v){ return v==='day'?'day':'night'; }
  /* pages that do not link syn-chrome.css themselves (BOKEH): load it only for day,
     remove it for night, so BOKEH's night look stays byte-for-byte what it was */
  function sheet(mode){
    try{
      if(document.querySelector('link[rel="stylesheet"][href*="syn-chrome.css"]:not(#syn-theme-css)')) return;
      var l=document.getElementById('syn-theme-css');
      if(mode==='day' && !l && src){
        l=document.createElement('link'); l.id='syn-theme-css'; l.rel='stylesheet';
        l.href=src.replace(/[^\/]*$/,'syn-chrome.css').split('?')[0];
        (document.head||root).appendChild(l);
      }else if(mode!=='day' && l){ l.parentNode.removeChild(l); }
    }catch(e){}
  }
  function apply(v){
    var mode=norm(v);
    if(root.getAttribute('data-syn-theme')!==mode) root.setAttribute('data-syn-theme', mode);
    sheet(mode);
  }
  var fe=frameEl();
  apply(fe?fe.getAttribute('data-syn-theme'):'night');
  /* SYNTECH-UNIFORM — the effect in the app's hero opening: the shell puts data-syn-cage-divider
     on the <iframe> (it widens the iframe to the left, syn-violet.css gives the room back).
     Mirrored on <html> from the first instant, so the effect's first canvas fit already sees
     the final #canvas-area; a later flip tells the effect to refit ('resize'). */
  function cage(){
    var on=!!(fe&&fe.hasAttribute('data-syn-cage-divider'));
    if(root.hasAttribute('data-syn-cage-divider')===on) return;
    if(on) root.setAttribute('data-syn-cage-divider',''); else root.removeAttribute('data-syn-cage-divider');
    try{ window.dispatchEvent(new Event('resize')); }catch(e){}
  }
  cage();
  if(fe){
    try{ new MutationObserver(function(){ apply(fe.getAttribute('data-syn-theme')); cage(); }).observe(fe,{attributes:true,attributeFilter:['data-syn-theme','data-syn-cage-divider']}); }catch(e){}
  }
  window.addEventListener('message', function(ev){
    var d=ev.data;
    if(!d||typeof d!=='object'||d.type!=='syn:theme'||!d.payload) return;
    if(fe && ev.source!==window.parent) return;
    apply(d.payload.mode);
  });
  window.SynTheme={ mode:function(){ return root.getAttribute('data-syn-theme')||'night'; }, set:apply };
})();

/* ═══════════════════════════════════════════════════════════════════════
   SYNTECH-UNIFORM — work timer + timeline, shared by all five effects
   (BOKEH included). Operator request 2026-10-11 (second round):

   1. WORK TIMER — in the top bar, where the 00:00:00:00 timecode was (next
      to FPS). It starts as soon as the effect opens and counts only the time
      you actually work on it: it STOPS while the app is in the background
      (another app / tab / window focused, window minimised) and while the
      effect is not on screen. One timer per effect, separate from the app's
      SESSION timer; it keeps its value when you leave the effect and come
      back, and resets only when the app (the browser tab) is closed —
      sessionStorage, key "syntech.timer.fx.<ModuleId>". Format DD:HH:MM:SS,
      the same as the app's SESSION timer.

   2. TIMELINE — BLOB REVEAL's transport bar (▶ PLAY / ▮▮ PAUSE · time ·
      scrub track · duration · ⟳ LOOP), copied 1:1 from
      public/effects/blob_reveal/index.html (CSS "TRANSPORT BAR"), built under
      the video for the effects that call SynExtras.attach({video:…}). It is
      shown only while a video FILE is the source. Play / loop go through the
      effect's own functions so its Source-section LEDs stay in sync.

   3. FPS 0 WITHOUT A SOURCE — safety net (BOKEH shows FPS 0 with no
      source): if the effect reports no source, #fps-val / #ic-fps read 0.

   4. SynExtras.media() — the video FILE the effect is playing (the same one
      the timeline drives), or null. The app's sidebar level meter reads its
      sound through captureStream(); nothing in the effect changes. BLOB
      REVEAL keeps its own transport, so its adapter has no `video`: there
      the file is the page's <video> playing a src (not a webcam stream).

   Standalone-safe: works the same in the app's iframe and opened directly.
   ═══════════════════════════════════════════════════════════════════════ */
(function(){
  'use strict';
  if(window.SynExtras) return;

  /* ── styles ──────────────────────────────────────────────────────────
     #syn-timer = BOKEH's #timecode rule. #syn-transport = BLOB REVEAL's
     transport (its tokens resolved: --text-mid #c89030, --text-lo #7a5518,
     --blue #00e0c0, --amber #e8c000, --bg-deep #020108). */
  var CSS =
    '#timecode{display:none!important}' +
    '#syn-timer{font-size:12px;letter-spacing:3px;color:var(--t3,#c89030);font-variant-numeric:tabular-nums;margin-left:auto;min-width:100px;text-align:right;font-family:var(--mono,"JetBrains Mono",monospace);white-space:nowrap}' +
    '#syn-transport{height:36px;background:#020108;border-top:1px solid rgba(255,255,255,.05);display:none;flex-shrink:0;align-items:center;gap:8px;padding:0 10px;font-family:var(--mono,"JetBrains Mono",monospace);user-select:none}' +
    '#syn-transport.visible{display:flex}' +
    '#syn-transport .syn-tl-pause{height:24px;padding:0 12px;background:linear-gradient(180deg,#1a181c 0%,#0e0c10 35%,#080608 70%,#0c0a0e 100%);border:1px solid rgba(255,255,255,.1);border-bottom-color:rgba(0,0,0,.65);color:#c89030;font-family:var(--mono,"JetBrains Mono",monospace);font-size:9px;letter-spacing:2px;cursor:pointer;transition:all .12s;white-space:nowrap;display:flex;align-items:center;gap:5px;box-shadow:inset 0 2px 8px rgba(255,255,255,.13),inset 0 -2px 6px rgba(0,0,0,.6);border-radius:0;margin:0}' +
    '#syn-transport .syn-tl-pause:hover{border-color:#00e0c0;color:#00e0c0}' +
    '#syn-transport .syn-tl-pause.paused{border-color:#e8c000;color:#e8c000;background:linear-gradient(180deg,#221e0c 0%,#141005 100%)}' +
    '#syn-transport .syn-tl-wrap{flex:1;height:100%;display:flex;align-items:center;gap:6px;min-width:0}' +
    '#syn-transport .syn-tl-cur{font-size:9px;color:#c89030;font-variant-numeric:tabular-nums;white-space:nowrap;width:38px;letter-spacing:0}' +
    '#syn-transport .syn-tl-dur{font-size:9px;color:#7a5518;font-variant-numeric:tabular-nums;white-space:nowrap;width:38px;text-align:right;letter-spacing:0}' +
    '#syn-transport .syn-tl-track{flex:1;height:4px;background:rgba(255,255,255,.08);position:relative;cursor:pointer;display:flex;align-items:center;border-radius:2px;overflow:hidden;box-shadow:inset 0 1px 0 rgba(0,0,0,.4)}' +
    '#syn-transport .syn-tl-track:hover{background:rgba(255,255,255,.12)}' +
    '#syn-transport .syn-tl-fill{position:absolute;left:0;top:0;height:100%;width:0%;pointer-events:none;border-radius:2px;background:linear-gradient(90deg,#5a3800,#e8c000,#c0a0ff);box-shadow:0 0 6px rgba(232,192,0,.4)}' +
    '#syn-transport .syn-tl-head{position:absolute;width:12px;height:12px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff,#e8c000);left:0%;transform:translateX(-50%);top:50%;margin-top:-6px;pointer-events:none;box-shadow:0 0 8px rgba(232,192,0,.8),inset 0 1px 0 rgba(255,255,255,.5)}' +
    '#syn-transport .syn-tl-loop{height:24px;padding:0 12px;background:linear-gradient(180deg,#1a181c 0%,#0e0c10 35%,#080608 70%,#0c0a0e 100%);border:1px solid rgba(255,255,255,.1);border-bottom-color:rgba(0,0,0,.65);color:#c89030;font-family:var(--mono,"JetBrains Mono",monospace);font-size:9px;letter-spacing:2px;cursor:pointer;transition:all .12s;white-space:nowrap;display:flex;align-items:center;gap:5px;box-shadow:inset 0 2px 8px rgba(255,255,255,.13),inset 0 -2px 6px rgba(0,0,0,.6);border-radius:0;margin:0}' +
    '#syn-transport .syn-tl-loop:hover{border-color:#00e0c0;color:#00e0c0}' +
    '#syn-transport .syn-tl-loop.on{color:#e8c000}' /* operator 2026-11-19: LOOP identical to PAUSE, no outline — ON is only the text colour */ +
    /* DAY MODE (html[data-syn-theme="day"], see the bridge at the top of this file): the same bar, white */
    'html[data-syn-theme="day"] #syn-timer{color:#44403c}' +
    'html[data-syn-theme="day"] #syn-transport{background:#ffffff;border-top:1px solid rgba(0,0,0,.09)}' +
    'html[data-syn-theme="day"] #syn-transport .syn-tl-pause{background:linear-gradient(180deg,#ffffff 0%,#f7f5f0 55%,#ece9e1 100%);border:1px solid #d8d4ca;border-bottom-color:#c9c4b8;color:#44403c;box-shadow:0 1px 2px rgba(60,50,30,.14),inset 0 1px 0 #fff}' +
    'html[data-syn-theme="day"] #syn-transport .syn-tl-pause:hover{border-color:#8b5cf6;color:#6d28d9}' +
    'html[data-syn-theme="day"] #syn-transport .syn-tl-pause.paused{border-color:rgba(124,58,237,.55);color:#5b21b6;background:linear-gradient(180deg,#faf7ff 0%,#ede9fe 100%)}' +
    'html[data-syn-theme="day"] #syn-transport .syn-tl-cur{color:#44403c}' +
    'html[data-syn-theme="day"] #syn-transport .syn-tl-dur{color:#6b655d}' +
    'html[data-syn-theme="day"] #syn-transport .syn-tl-track{background:#d8d4ca;box-shadow:inset 0 1px 1px rgba(0,0,0,.12)}' +
    'html[data-syn-theme="day"] #syn-transport .syn-tl-track:hover{background:#cdc8bc}' +
    'html[data-syn-theme="day"] #syn-transport .syn-tl-fill{background:linear-gradient(90deg,#c4b5fd,#7c3aed);box-shadow:none}' +
    'html[data-syn-theme="day"] #syn-transport .syn-tl-head{background:radial-gradient(circle at 35% 30%,#fff,#a78bfa);box-shadow:0 0 0 1px rgba(109,40,217,.55),0 1px 4px rgba(60,50,30,.3)}' +
    'html[data-syn-theme="day"] #syn-transport .syn-tl-loop{background:linear-gradient(180deg,#ffffff 0%,#f7f5f0 55%,#ece9e1 100%);border:1px solid #d8d4ca;border-bottom-color:#c9c4b8;color:#44403c;box-shadow:0 1px 2px rgba(60,50,30,.14),inset 0 1px 0 #fff}' +
    'html[data-syn-theme="day"] #syn-transport .syn-tl-loop:hover{border-color:#8b5cf6;color:#6d28d9}' +
    'html[data-syn-theme="day"] #syn-transport .syn-tl-loop.on{color:#5b21b6}';

  function addStyle(){
    if(document.getElementById('syn-extras-style')) return;
    var st=document.createElement('style');
    st.id='syn-extras-style';
    st.textContent=CSS;
    (document.head||document.documentElement).appendChild(st);
  }

  /* ── 1. work timer ─────────────────────────────────────────────────── */
  var m=/\/effects\/([^\/]+)\//.exec(location.pathname);
  var FX_ID=m?m[1]:'effect';
  var KEY='syntech.timer.fx.'+FX_ID;
  var STEP_CAP=1500;            /* never credit more than this per tick (sleep / throttling) */
  var workMs=0;
  try{ workMs=Math.max(0, Number(sessionStorage.getItem(KEY))||0); }catch(e){}

  function topDoc(){ try{ return window.top.document; }catch(e){ return document; } }
  /* "working on this effect" = app window visible AND focused (focus inside
     this iframe counts: the top document reports it) AND the effect on screen */
  function isWorking(){
    var d=topDoc();
    if(d.visibilityState && d.visibilityState!=='visible') return false;
    if(typeof d.hasFocus==='function' && !d.hasFocus()) return false;
    var fe=null; try{ fe=window.frameElement; }catch(e){}
    if(fe){
      if(!fe.getClientRects().length) return false;
      try{ if(getComputedStyle(fe).visibility==='hidden') return false; }catch(e){}
    }
    return true;
  }
  function pad2(n){ return (n<10?'0':'')+n; }
  function fmtWork(ms){
    var s=Math.floor(ms/1000);
    var d=Math.floor(s/86400), h=Math.floor((s%86400)/3600), mi=Math.floor((s%3600)/60), se=s%60;
    return pad2(d)+':'+pad2(h)+':'+pad2(mi)+':'+pad2(se);
  }
  var timerEl=null, lastTick=0, lastSaved=-1;
  function buildTimer(){
    var tc=document.getElementById('timecode');
    if(!tc||document.getElementById('syn-timer')) return;
    timerEl=document.createElement('div');
    timerEl.id='syn-timer';
    /* SYNTECH-FIX (2026-12-23, FXB-15): the tooltip the public reads was Italian */
    timerEl.title='Work time on this effect (stops while you use other apps)';
    timerEl.textContent=fmtWork(workMs);
    tc.parentNode.insertBefore(timerEl, tc.nextSibling);
  }
  function tickTimer(){
    var now=performance.now();
    var dt=lastTick?now-lastTick:0;
    lastTick=now;
    if(dt>0 && isWorking()) workMs+=Math.min(dt, STEP_CAP);
    var sec=Math.floor(workMs/1000);
    if(sec!==lastSaved){
      lastSaved=sec;
      try{ sessionStorage.setItem(KEY, String(Math.round(workMs))); }catch(e){}
      if(timerEl) timerEl.textContent=fmtWork(workMs);
    }
  }
  function saveNow(){ tickTimer(); try{ sessionStorage.setItem(KEY, String(Math.round(workMs))); }catch(e){} }

  /* ── 2/3. effect adapter: timeline + FPS-0 safety net ───────────────── */
  var A=null, tr=null, els={}, scrubbing=false, shown=false;
  function fmtTC(s){
    if(!s||isNaN(s)) return '00:00';
    return pad2(Math.floor(s/60))+':'+pad2(Math.floor(s%60));
  }
  function curVideo(){
    if(!A||!A.video) return null;
    var v=null; try{ v=A.video(); }catch(e){}
    if(!v||v.srcObject) return null;
    return v;
  }
  function buildTransport(){
    if(tr) return;
    tr=document.createElement('div');
    tr.id='syn-transport';
    tr.innerHTML=
      '<button type="button" class="syn-tl-pause paused">&#9654; PLAY</button>'+
      '<div class="syn-tl-wrap">'+
        '<span class="syn-tl-cur">00:00</span>'+
        '<div class="syn-tl-track"><div class="syn-tl-fill"></div><div class="syn-tl-head"></div></div>'+
        '<span class="syn-tl-dur">00:00</span>'+
      '</div>'+
      '<button type="button" class="syn-tl-loop" title="Loop">⟳ LOOP</button>';
    ['pause','cur','track','fill','head','dur','loop'].forEach(function(k){ els[k]=tr.querySelector('.syn-tl-'+k); });
    var main=document.getElementById('main');
    var bb=document.getElementById('bottombar');
    if(main&&main.parentNode) main.parentNode.insertBefore(tr, main.nextSibling);
    else if(bb&&bb.parentNode) bb.parentNode.insertBefore(tr, bb);
    else document.body.appendChild(tr);

    els.pause.addEventListener('click', function(){ if(curVideo()&&A.togglePlay){ try{A.togglePlay();}catch(e){} } setTimeout(updateTransport,30); this.blur(); });
    els.loop.addEventListener('click', function(){ if(curVideo()&&A.toggleLoop){ try{A.toggleLoop();}catch(e){} } setTimeout(updateTransport,30); this.blur(); });
    function scrubTo(e){
      var v=curVideo(); if(!v||!v.duration||!isFinite(v.duration)) return;
      var r=els.track.getBoundingClientRect();
      var pct=Math.max(0,Math.min(1,(e.clientX-r.left)/r.width));
      try{ v.currentTime=pct*v.duration; }catch(err){}
      els.fill.style.width=(pct*100)+'%';
      els.head.style.left=(pct*100)+'%';
      els.cur.textContent=fmtTC(pct*v.duration);
    }
    els.track.addEventListener('mousedown', function(e){ scrubbing=true; scrubTo(e); e.preventDefault(); });
    window.addEventListener('mousemove', function(e){ if(scrubbing&&!(e.buttons&1)){ scrubbing=false; return; } if(scrubbing) scrubTo(e); }); /* button released outside the iframe: stop scrubbing */
    window.addEventListener('mouseup', function(){ scrubbing=false; });
  }
  function setShown(on){
    if(on===shown) return;
    shown=on;
    tr.classList.toggle('visible', on);
    /* the bar takes / gives back 36px under the video: let the effect re-fit its frame */
    try{ window.dispatchEvent(new Event('resize')); }catch(e){}
  }
  function updateTransport(){
    if(!tr) return;
    var v=curVideo();
    var ok=!!(v && v.duration && isFinite(v.duration) && v.duration>0);
    setShown(ok);
    if(!ok) return;
    var paused=v.paused||v.ended;
    var lbl=paused?'▶ PLAY':'▮▮ PAUSE';
    if(els.pause.textContent!==lbl) els.pause.textContent=lbl;
    els.pause.classList.toggle('paused', paused);
    var loop=false; try{ loop=A.isLoop?!!A.isLoop():!!v.loop; }catch(e){}
    els.loop.classList.toggle('on', loop);
    if(!scrubbing){
      var pct=(v.currentTime/v.duration)*100;
      els.fill.style.width=pct+'%';
      els.head.style.left=pct+'%';
      els.cur.textContent=fmtTC(v.currentTime);
    }
    els.dur.textContent=fmtTC(v.duration);
  }
  function fpsZero(){
    if(!A||!A.hasSource) return;
    var has=true; try{ has=!!A.hasSource(); }catch(e){}
    if(has) return;
    ['fps-val','ic-fps'].forEach(function(id){ var el=document.getElementById(id); if(el&&el.textContent!=='0') el.textContent='0'; });
  }

  function attach(adapter){
    A=adapter||null;
    if(A&&A.video){ addStyle(); buildTransport(); updateTransport(); }
    fpsZero();
  }

  function start(){
    addStyle();
    buildTimer();
    tickTimer();
    setInterval(function(){ tickTimer(); updateTransport(); fpsZero(); }, 250);
    document.addEventListener('visibilitychange', saveNow);
    window.addEventListener('pagehide', saveNow);
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded', start);
  else start();

  function media(){
    if(A&&A.video) return curVideo();
    var vs=document.querySelectorAll('video');
    for(var i=0;i<vs.length;i++){ var v=vs[i]; if(!v.srcObject&&(v.currentSrc||v.getAttribute('src'))) return v; }
    return null;
  }

  window.SynExtras={ attach:attach, workMs:function(){ return workMs; }, isWorking:isWorking, media:media };
})();

/* ═══════════════════════════════════════════════════════════════════════
   SYNTECH-UNIFORM — SOURCE-LOADED flag (operator request, 2026-12-19).
   <html data-syn-src="on"> while an image / video / webcam is shown in the
   canvas; the attribute is ABSENT in the empty "load a source" state. The shell
   CSS uses it to run the violet light round #frame-outline only once there is a
   source. No effect code is touched: the flag is derived from the real
   visibility of the effect's empty-state overlay (#drop-overlay, painting: #idle
   — hidden class / display / visibility / opacity), plus window.SynLab (an
   external stream fed by the Lab chain counts as a source). A MutationObserver
   on the overlay's class/style gives instant updates; a 500 ms poll covers the
   rest (fade-outs, SynLab). No per-frame work. Same block in syn-chrome.js AND syn-extras.js (BOKEH loads only the latter); runs once.
   ═══════════════════════════════════════════════════════════════════════ */
(function(){
  'use strict';
  if(window.__synSrcFlag) return; window.__synSrcFlag=true;
  var root=document.documentElement, ov=null, obs=null, cur=null;
  function overlay(){
    var el=document.getElementById('drop-overlay')||document.getElementById('idle');
    if(el!==ov){
      ov=el;
      if(obs){ try{obs.disconnect();}catch(e){} obs=null; }
      if(ov && window.MutationObserver){
        obs=new MutationObserver(check);
        obs.observe(ov,{attributes:true,attributeFilter:['class','style','hidden']});
      }
    }
    return ov;
  }
  function overlayShown(el){
    var cs=getComputedStyle(el);
    return cs.display!=='none' && cs.visibility!=='hidden' && parseFloat(cs.opacity)>0.05;
  }
  function orbit(){ // the orbit light's markup in #frame-outline: head + 15 tail dots (CSS: syn-violet.css)
    var fo=document.getElementById('frame-outline');
    if(!fo || fo.querySelector('.syn-orbit')) return;
    var o=document.createElement('span'); o.className='syn-orbit'; o.setAttribute('aria-hidden','true');
    for(var k=0;k<16;k++) o.appendChild(document.createElement('i'));
    fo.appendChild(o);
  }
  function loaded(){
    try{ var L=window.SynLab; if(L && L.state){
      var hidden=false; try{ hidden=!!(L.layout && L.layout().mode==='panel'); }catch(e){} // a Lab node off screen
      if(hidden) return false; // a Lab node in panel layout is never seen: no flag, no orbit
      var s=L.state(); if(s && (s.hasSource||s.external)) return true; } }catch(e){}
    var el=overlay();
    return !!el && !overlayShown(el);
  }
  function check(){
    var on=loaded();
    if(on===cur) return; cur=on;
    if(on) root.setAttribute('data-syn-src','on'); else root.removeAttribute('data-syn-src');
  }
  function start(){ orbit(); overlay(); check(); setInterval(function(){ orbit(); check(); },500); }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',start); else start();
})();

/* ═══════════════════════════════════════════════════════════════════════
   SYNTECH-FIX (2026-12-23, R10 / FXB-20) — ONE shared notice for every effect.

   window.SynNotice.show(text, ms) / .hide(): a small box (#syn-notice) near the
   top of the picture frame. Default 6 s; ms = 0 stays until hide(). Text only
   (textContent), at most 140 characters. Created on the first message, so an
   effect with nothing to say looks exactly as before.

   It also shows every new text of #bb-warn (Analog, Quadtree, Time Machine
   write their messages only there, and #bottombar is hidden), and says when the
   graphics card was reset and the effect has to be reloaded.
   ═══════════════════════════════════════════════════════════════════════ */
(function(){
  'use strict';
  if(window.SynNotice) return;
  var MAX=140, DEF_MS=6000;
  var CSS=
    '#syn-notice{position:fixed;display:none;align-items:center;justify-content:center;gap:10px;z-index:2147483001;transform:translateX(-50%);box-sizing:border-box;width:max-content;pointer-events:none;'+
      'padding:8px 14px;border:1px solid var(--border-hi,#38286a);border-radius:3px;background:var(--bg-panel,#06040e);color:var(--t4,#f2d458);'+
      'font-family:var(--mono,"JetBrains Mono",monospace);font-size:9px;letter-spacing:1px;line-height:1.5;text-align:center;box-shadow:0 6px 24px rgba(0,0,0,.45);overflow-wrap:anywhere}'+
    '#syn-notice button{pointer-events:auto;flex-shrink:0;height:22px;margin:0;padding:0 10px;cursor:pointer;background:transparent;border:1px solid var(--amber,#e8c000);border-radius:2px;color:var(--amber,#e8c000);'+
      'font-family:var(--mono,"JetBrains Mono",monospace);font-size:9px;letter-spacing:2px}';
  var el=null, txt=null, btn=null, timer=0, fromMirror=false, locked=false;

  function build(){
    if(el) return el;
    var st=document.createElement('style'); st.id='syn-notice-style'; st.textContent=CSS;
    (document.head||document.documentElement).appendChild(st);
    el=document.createElement('div'); el.id='syn-notice';
    el.setAttribute('role','status'); el.setAttribute('aria-live','polite');
    txt=document.createElement('span');
    btn=document.createElement('button'); btn.type='button'; btn.textContent='RELOAD'; btn.style.display='none';
    btn.addEventListener('click',function(){ location.reload(); });
    el.appendChild(txt); el.appendChild(btn);
    return el;
  }
  /* centred near the top of #canvas-wrap; a Lab node keeps that frame off screen → top of the window */
  function place(){
    var w=document.getElementById('canvas-wrap'), r=w&&w.getBoundingClientRect();
    var ok=!!r && r.width>0 && r.height>0 && r.right>0 && r.left<window.innerWidth;
    el.style.left=(ok?r.left+r.width/2:window.innerWidth/2)+'px';
    el.style.top=(ok?Math.max(8,r.top+10):8)+'px';
    el.style.maxWidth=Math.max(120,Math.min(520,(ok?r.width:window.innerWidth)-16))+'px';
  }
  function put(text, ms, button){
    text=String(text==null?'':text);
    if(!text||!document.body) return;
    if(text.length>MAX) text=text.slice(0,MAX-1)+'…';
    build();
    var host=document.fullscreenElement||document.body;   /* a fullscreen element hides everything outside it */
    if(el.parentNode!==host) host.appendChild(el);
    txt.textContent=text;
    btn.style.display=button?'':'none';
    el.style.display='flex';
    place();
    clearTimeout(timer); timer=0;
    if(ms!==0) timer=setTimeout(hide, ms>0?ms:DEF_MS);
  }
  function hide(){
    clearTimeout(timer); timer=0; fromMirror=false; locked=false;
    if(el) el.style.display='none';
  }
  function show(text, ms){ if(locked) return; fromMirror=false; put(text, ms, false); }
  window.SynNotice={ show:show, hide:hide };
  window.addEventListener('resize',function(){ if(el&&el.style.display!=='none') place(); });

  /* ── mirror of #bb-warn ── */
  function mirror(){
    var w=document.getElementById('bb-warn'); if(!w||!window.MutationObserver) return;
    function sync(){
      var t=(w.textContent||'').replace(/^\s*!\s*/,'').trim();
      if(t){ if(!locked){ put(t, DEF_MS, false); fromMirror=true; } }
      else if(fromMirror) hide();
    }
    new MutationObserver(sync).observe(w,{childList:true,characterData:true,subtree:true});
    if(w.textContent) sync();
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',mirror); else mirror();

  /* ── lost graphics context (GPU reset / sleep). The event does not bubble: capture phase reaches every canvas of the
     page; canvases that an export creates and releases are not in the page and are not seen. No preventDefault here:
     the effects that recover by themselves (three.js) keep doing so. ── */
  var lost=[], lostT=0;
  document.addEventListener('webglcontextlost',function(e){
    if(lost.indexOf(e.target)<0) lost.push(e.target);
    clearTimeout(lostT);
    lostT=setTimeout(function(){
      if(!lost.length) return;
      var node=/[?&]synlayout=panel/.test(location.search);
      fromMirror=false;
      /* a Lab node has no RELOAD: taken out of the chain and added again, it opens with the panel it had */
      put('The graphics card was reset. '+(node?'Remove this effect from the chain and add it again: its settings are kept.':'Reload this effect to continue.'), 0, !node);
      locked=true;
    },1500);
  },true);
  document.addEventListener('webglcontextrestored',function(e){
    var i=lost.indexOf(e.target); if(i>=0) lost.splice(i,1);
    if(lost.length) return;
    clearTimeout(lostT);
    if(locked) hide();
  },true);
})();
