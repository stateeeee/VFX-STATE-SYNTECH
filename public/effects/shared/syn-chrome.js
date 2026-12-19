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
   SYNTECH-UNIFORM — section title + mark gradient sync, shared by every
   effect (operator request 2026-10-11: the small line before each section
   name must light up together with the name, as in BOKEH STATE).

   Copied from syncSectionTitleGradients() in public/effects/bokeh/index.html
   (🔒 LOCKED feature there): every .sec-title and .sec-mark runs the same
   iri-logo animation (see ../shared/syn-chrome.css); this aligns all their
   start times to one reference so the line and the text read as holes on
   the same colour-changing LED. Standalone-safe, no globals.
   ═══════════════════════════════════════════════════════════════════════ */
(function(){
  'use strict';
  function syncSectionTitleGradients(){
    try{
      var titles=document.querySelectorAll('.sec-title, .sec-mark');
      if(!titles.length)return;
      var refStart=null;
      titles.forEach(function(el){
        var anims=el.getAnimations ? el.getAnimations() : [];
        var a=anims.find(function(x){return x.animationName==='iri-logo';}) || anims[0];
        if(!a)return;
        if(refStart===null) refStart=a.startTime;
        else a.startTime=refStart;
      });
    }catch(e){ /* getAnimations() unsupported — default (unsynced) animation */ }
  }
  /* INPUT pill: green (.live) while a source is active, like Bokeh's. Each
     effect writes its own wording into the pill's last span (VIDEO, IMAGE,
     WEBCAM, LIVE…); NONE / empty means no source. */
  function watchInputPill(){
    var pill=document.querySelector('#topbar .pill:not(.engine):not(#pill-rec)');
    if(!pill)return;
    var spans=pill.querySelectorAll('span');
    var val=spans.length?spans[spans.length-1]:null;
    if(!val)return;
    function sync(){
      var t=(val.textContent||'').trim().toUpperCase();
      pill.classList.toggle('live', !!t && t!=='NONE' && t!=='NO INPUT' && t!=='--');
    }
    sync();
    try{ new MutationObserver(sync).observe(val,{childList:true,characterData:true,subtree:true}); }catch(e){}
  }
  function run(){ requestAnimationFrame(syncSectionTitleGradients); watchInputPill(); }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',run);
  else run();
})();

/* LED phase sync mirrors the shell's src/lib/ledSync.ts. The frame and title
   divider share a 6 s wall-clock period across effects and the Lab. */
(function(){
  'use strict';
  if(window.__synLedSync) return; window.__synLedSync=true;
  var PERIOD=6000;
  function align(a){
    if(a.animationName!=='syn-led-c' && a.animationName!=='syn-violet-led') return;
    var now=Date.now(); /* not timeline.currentTime: that trails the wall clock by the frame lag */
    var want=now-performance.timeOrigin-(now%PERIOD), cur=a.startTime;
    if(cur!=null && Math.abs(((cur-want)%PERIOD+PERIOD*1.5)%PERIOD-PERIOD/2)<5) return;
    a.startTime=want;
  }
  function sweep(){ try{ document.getAnimations().forEach(align); }catch(e){} }
  sweep();
  document.addEventListener('animationstart',function(e){ if(e.animationName==='syn-led-c' || e.animationName==='syn-violet-led') sweep(); },true);
  window.addEventListener('load',sweep);
  setInterval(sweep,5000);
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
