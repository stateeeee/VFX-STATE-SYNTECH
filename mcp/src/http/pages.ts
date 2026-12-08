/* VFX SYNTECH MCP — the few HTML pages a person sees (consent, errors, upload).
 *
 * Self-contained: no external fonts, images or scripts; inline <style>/<script> carry the response's CSP nonce.
 * EVERY dynamic value goes through esc(); nothing from a request is ever placed in a script block (data the upload
 * script needs is read from the page URL by the script itself).
 */
import { esc } from './util.js';

const STYLE = `
:root{color-scheme:dark;--bg:#0b0b10;--panel:#14141c;--line:#262633;--text:#ececf1;--muted:#9a9aab;--accent:#8b5cf6;--bad:#f87171;--ok:#34d399}
*{box-sizing:border-box}html,body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
main{max-width:460px;margin:8vh auto;padding:28px;background:var(--panel);border:1px solid var(--line);border-radius:14px}
h1{font-size:18px;margin:0 0 4px;letter-spacing:.04em}h1 b{color:var(--accent)}
p{margin:10px 0;color:var(--muted)}strong{color:var(--text)}code{background:#1d1d29;padding:2px 6px;border-radius:6px;color:var(--text);word-break:break-all}
label{display:block;margin:18px 0 6px;font-size:13px;color:var(--muted)}
input[type=password],input[type=file]{width:100%;padding:10px 12px;background:#0f0f16;border:1px solid var(--line);border-radius:8px;color:var(--text);font:inherit}
.row{display:flex;gap:10px;margin-top:18px}button{flex:1;padding:10px 14px;border-radius:8px;border:1px solid var(--line);background:#1d1d29;color:var(--text);font:inherit;cursor:pointer}
button.primary{background:var(--accent);border-color:var(--accent);color:#fff}button:disabled{opacity:.5;cursor:default}
.err{color:var(--bad)}.ok{color:var(--ok)}.warn{font-size:13px}
progress{width:100%;height:10px;margin-top:14px;accent-color:var(--accent)}
`;

function shell(nonce: string, title: string, body: string, script = ''): string {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta name="robots" content="noindex,nofollow"><title>${esc(title)}</title><style nonce="${esc(nonce)}">${STYLE}</style></head>` +
    `<body><main><h1><b>VFX</b> SYNTECH</h1>${body}</main>${script ? `<script nonce="${esc(nonce)}">${script}</script>` : ''}</body></html>`;
}

export function errorPage(nonce: string, title: string, message: string): string {
  return shell(nonce, title, `<p class="err"><strong>${esc(title)}</strong></p><p>${esc(message)}</p><p>You can close this window.</p>`);
}

export interface ConsentView {
  clientName: string;
  clientId: string;
  redirectHost: string;
  verified: boolean;
  pid: string;
  csrf: string;
  error?: string;
}

export function consentPage(nonce: string, v: ConsentView): string {
  const who = v.verified
    ? `<strong>${esc(v.clientName)}</strong>`
    : `an app that calls itself <strong>${esc(v.clientName)}</strong>`;
  const body = `
<p>${who} wants to use VFX SYNTECH on your behalf (render effects, upload and download your media).</p>
<p class="warn">After you allow it, you will be sent back to <code>${esc(v.redirectHost)}</code>. Only continue if you started this from that app just now.</p>
${v.error ? `<p class="err" role="alert">${esc(v.error)}</p>` : ''}
<form method="post" action="/oauth/authorize" autocomplete="off">
<input type="hidden" name="pid" value="${esc(v.pid)}">
<input type="hidden" name="csrf" value="${esc(v.csrf)}">
<label for="secret">Owner passphrase or invite code</label>
<input id="secret" name="secret" type="password" required maxlength="512" autofocus autocomplete="current-password">
<div class="row"><button type="submit" name="action" value="deny">Deny</button><button class="primary" type="submit" name="action" value="allow">Allow</button></div>
</form>`;
  return shell(nonce, 'Authorize — VFX SYNTECH', body);
}

/** Upload page. The one-time token is in the URL FRAGMENT (never sent to any server, never in logs or Referer);
 *  the script reads it and sends it in a header together with the raw file bytes. */
export function uploadPage(nonce: string, purpose: string | undefined, maxMb: number): string {
  const body = `
<p>Upload one image, video or audio file for your AI assistant${purpose ? `: <strong>${esc(purpose)}</strong>` : ''}.</p>
<p class="warn">Max ${esc(maxMb)} MB. The file is checked from its content, kept private to your account, and deleted after 24 hours.</p>
<label for="f">File</label><input id="f" type="file" accept="image/*,video/*,audio/*" data-max-mb="${esc(maxMb)}">
<div class="row"><button id="go" class="primary" type="button" disabled>Upload</button></div>
<progress id="bar" max="100" value="0" hidden></progress>
<p id="msg" role="status"></p>`;
  const script = `
(function(){
  var f=document.getElementById('f'),go=document.getElementById('go'),bar=document.getElementById('bar'),msg=document.getElementById('msg');
  var token=(location.hash||'').slice(1);
  history.replaceState(null,'',location.pathname);
  function say(t,c){msg.textContent=t;msg.className=c||'';}
  if(!/^[A-Za-z0-9_-]{20,100}$/.test(token)){say('This upload link is incomplete. Ask your assistant for a new one.','err');f.disabled=true;return;}
  f.addEventListener('change',function(){go.disabled=!f.files||!f.files.length;});
  go.addEventListener('click',function(){
    var file=f.files&&f.files[0];if(!file)return;
    var maxMb=Number(f.getAttribute('data-max-mb'))||0;
    if(maxMb&&file.size>maxMb*1048576){say('This file is larger than '+maxMb+' MB.','err');return;}
    go.disabled=true;f.disabled=true;bar.hidden=false;say('Uploading…');
    var x=new XMLHttpRequest();
    x.open('POST',location.pathname);
    x.setRequestHeader('X-Upload-Token',token);
    x.setRequestHeader('X-File-Name',encodeURIComponent(file.name.slice(0,200)));
    x.setRequestHeader('Content-Type','application/octet-stream');
    x.upload.onprogress=function(e){if(e.lengthComputable)bar.value=Math.round(e.loaded*100/e.total);};
    x.onload=function(){
      var r={};try{r=JSON.parse(x.responseText);}catch(e){}
      if(x.status===200&&r.ref){bar.value=100;msg.className='ok';msg.textContent='';
        msg.appendChild(document.createTextNode('Done. Tell your assistant: '));
        var c=document.createElement('code');c.textContent=r.ref;msg.appendChild(c);}
      else{say((r&&r.error)||('Upload failed (HTTP '+x.status+').'),'err');f.disabled=false;go.disabled=false;}
    };
    x.onerror=function(){say('Network error, try again.','err');f.disabled=false;go.disabled=false;};
    x.send(file);
  });
})();`;
  return shell(nonce, 'Upload — VFX SYNTECH', body, script);
}
