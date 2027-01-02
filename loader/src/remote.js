// Télécommande de la WebView. Aucune commande système ni script reçu du client.
(() => {
  const bridge = window.chrome.webview;
  const post = value => bridge.postMessage('fsplus:remote:' + value);
  let session;
  const q = s => document.querySelector(s);
  const visible = el => el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
  const launch = () => {
    const host = document.createElement('div');
    host.id = 'fsp-phone';
    const root = host.attachShadow({mode:'closed'});
    root.innerHTML = `<style>
      :host{position:fixed;left:12px;bottom:56px;z-index:2147483645;font:14px/1.5 "Segoe UI",sans-serif;color:#f5f6fa;-webkit-app-region:no-drag}
      button{color:inherit;background:#1a1d26;border:1px solid #ffffff25;border-radius:12px;padding:8px 12px;font:inherit;cursor:pointer}
      button:hover{background:#323644}button.active{background:#772a36}
      #start{display:flex;align-items:center;gap:6px;padding:8px}
      dialog{background:#13151d;color:inherit;padding:22px;border:1px solid #ffffff20;border-radius:20px;max-width:min(360px,85vw);text-align:center}
      dialog::backdrop{background:#04050ac0}h2{font-size:19px;margin:0}p{color:#c1c6d4}canvas{width:230px;max-width:90%;image-rendering:pixelated;border-radius:9px}
      footer{display:flex;gap:10px;justify-content:center;margin-top:16px}#pair{color:#11141a;background:#eef0f6}
      dialog{width:360px;max-width:calc(100vw - 64px);max-height:85vh;overflow:auto}
      canvas{width:min(300px,72vw,41vh);border-radius:0}
      [hidden]{display:none!important}
      #time{font-variant-numeric:tabular-nums;color:#a5ebcd;font-weight:600}
      label{display:flex;align-items:center;justify-content:center;gap:7px;margin:8px 0}
      input{width:17px;height:17px;accent-color:#a5ebcd}
      #step{display:block;font-size:11px;color:#aab1c3;margin-bottom:6px;letter-spacing:.08em}
    </style>
    <button id="start" title="Télécommande · Ctrl + Alt + M" aria-label="Télécommande mobile"><svg width="17" height="19" viewBox="0 0 20 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="1" width="14" height="22" rx="3"/><path d="M8 19h4"/></svg><span></span></button>
    <dialog aria-labelledby="remote-title"><span id="step">FS PLUS · MOBILE</span><h2 id="remote-title">Télécommande mobile</h2><p role="status"></p>
    <canvas hidden aria-label="QR code temporaire à scanner"></canvas><div id="time"></div>
    <label><input id="readonly" type="checkbox">Lecture seule sur le téléphone</label>
    <footer><button id="cancel">Fermer</button><button hidden id="renew">Nouveau QR code</button><button id="pair">Créer le QR code</button></footer></dialog>`;
    document.body.append(host);
    const get = s => root.querySelector(s);
    const start = get('#start'), dlg = get('dialog'), msg = get('p'), canvas = get('canvas'), pair = get('#pair');
    const renew = get('#renew'), timer = get('#time'), step = get('#step'), readOnly = get('#readonly');
    const clock = ms => {
      const seconds = Math.max(0,Math.ceil(ms/1000));
      return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
    };
    function clearQR() {
      canvas.hidden = true;
      canvas.width = 0;
      timer.textContent = '';
      renew.hidden = true;
    }
    function stop(reason) {
      const current = session;
      session = null;
      if (current) {
        clearInterval(current.timer);
        current.pc.close();
        post('stop');
      }
      start.className = '';
      get('span').textContent = '';
      clearQR();
      step.textContent = 'FS PLUS · MOBILE';
      readOnly.disabled = false;
      pair.hidden = false;
      if (reason) { msg.textContent = reason; if (!dlg.open) dlg.showModal(); }
      else dlg.close();
    }
    renew.onclick = () => {
      if (!session?.waiting) return;
      stop('Renouvellement…');
      pair.click();
    };
    start.onclick = () => {
      if (session) return stop();
      msg.textContent = 'Connecte ton téléphone au même Wi-Fi privé de confiance. La page d’appairage est servie en HTTP local. Une fois autorisé, le téléphone peut voir et piloter l’application pendant 30 minutes.';
      dlg.showModal();
    };
    get('#cancel').onclick = () => stop();
    dlg.oncancel = () => stop();
    addEventListener('pagehide', () => stop());
    addEventListener('keydown', e => {
      if (e.ctrlKey && e.altKey && e.code === 'KeyM') { e.preventDefault(); start.click(); }
    });
    function send(data) {
      const ch = session?.channel;
      if (ch?.readyState === 'open' && ch.bufferedAmount < 600000) ch.send(JSON.stringify(data));
    }
    function sync(s) {
      if (s.screen) {
        if (s.channel.bufferedAmount < 32000 && performance.now() - s.last > 1200) {
          s.last = performance.now();
          post('frame');
        }
        return;
      }
      const nodes = [...document.querySelectorAll('[data-testid="message-user"],[data-testid="message-assistant"],[data-testid^="message-"][data-role],.fsw-msg')];
      const messages = nodes.filter(el => visible(el) && !nodes.some(other => other !== el && other.contains(el))).slice(-15).map(el => ({
        mine: el.dataset.role === 'user' || el.dataset.testid === 'message-user' || el.classList.contains('is-user'),
        text: (el.querySelector('[data-testid="message-content"],.fsw-msg-text') || el).innerText?.trim().slice(-600) || ''
      })).filter(m => m.text);
      const data = JSON.stringify({messages});
      if (s.previous !== data && s.channel.bufferedAmount < 32000) { send({messages}); s.previous = data; }
    }
    function act(s, data) {
      if (data.type === 'stop') return stop();
      if (!s.allowed || Date.now() >= s.until) return;
      if (data.type === 'view') { s.screen = data.screen === true; s.previous = ''; sync(s); return; }
      if (s.readOnly) return send({notice:'Lecture seule activée sur le PC.'});
      if (data.type === 'mode' && ['chat','work','colocs','plan'].includes(data.name)) {
        const tab = q('#fsw-mode-' + data.name);
        if (tab) tab.click(); else send({notice:'Ouvre ce panneau dans Écran.'});
        return;
      }
      if (data.type === 'text' && typeof data.value === 'string' && data.value.length <= 4000) {
        const field = s.screen ? document.activeElement : [...document.querySelectorAll('textarea[data-testid="multimodal-input"],.app-composer textarea,#fsw-input,textarea.fsw-input,.fsw-composer textarea,.app-composer [contenteditable=true]')].find(visible);
        if (!visible(field) || field.disabled || field.readOnly || field.closest('#fsp-phone') || !field.matches('textarea,input[type=text],input[type=search],[contenteditable=true]')) return send({notice:'Touche d’abord un champ de texte dans Écran.'});
        if (!s.screen && (field.isContentEditable ? field.textContent : field.value)?.trim()) {
          return send({notice:'Un brouillon est déjà ouvert sur le PC. Vérifie-le dans Écran.'});
        }
        field.focus();
        if (field.isContentEditable) document.execCommand('insertText', false, data.value);
        else {
          const proto = field.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          const start = field.selectionStart ?? field.value.length;
          Object.getOwnPropertyDescriptor(proto,'value').set.call(field,field.value.slice(0,start)+data.value+field.value.slice(field.selectionEnd ?? start));
          field.setSelectionRange(start+data.value.length,start+data.value.length);
          field.dispatchEvent(new Event('input',{bubbles:true}));
        }
        send({inserted:true});
        if (!s.screen && data.submit === true) requestAnimationFrame(() => {
          if (session !== s || !s.allowed || !visible(field)) return;
          const btn = [...document.querySelectorAll('[data-testid="send-button"],#fsw-send,.app-composer button[type=submit]')].find(b => visible(b) && !b.disabled);
          if (btn) btn.click(); else send({notice:'Texte inséré. Vérifie le bouton d’envoi dans Écran.'});
        });
        return;
      }
      if (!s.screen || ![data.x,data.y].every(n => Number.isFinite(n) && n >= 0 && n <= 1)) return;
      const el = document.elementFromPoint(data.x*innerWidth,data.y*innerHeight);
      if (!el || el.closest('#fsp-phone,iframe,input[type=password],input[type=file]')) return;
      if (data.type === 'tap') {
        const target = el.closest('button,a,input,textarea,[role=button],[contenteditable=true]') || el;
        target.focus?.({preventScroll:true});
        target.click?.();
      } else if (data.type === 'scroll' && Number.isFinite(data.delta)) {
        let node = el;
        while (node && (node.scrollHeight <= node.clientHeight || !/auto|scroll/.test(getComputedStyle(node).overflowY))) node = node.parentElement;
        (node || document.scrollingElement)?.scrollBy(0, Math.max(-1200,Math.min(1200,data.delta*innerHeight)));
      }
    }
    pair.onclick = async () => {
      if (session) return;
      readOnly.disabled = true;
      step.textContent = '1 / 3 · PRÉPARATION';
      pair.hidden = true;
      msg.textContent = 'Préparation du QR code…';
      let pending;
      try {
        const pc = new RTCPeerConnection({iceServers:[]});
        const channel = pc.createDataChannel('fs-mobile');
        const s = session = {pc, channel, until:Date.now()+120000,last:-2000,readOnly:readOnly.checked};
        pending = s;
        channel.onclose = () => { if (session === s) stop(); };
        channel.onmessage = event => {
          if (session !== s || typeof event.data !== 'string' || event.data.length > 20000) return;
          try { act(s,JSON.parse(event.data)); } catch { send({notice:'Action indisponible.'}); }
        };
        channel.onopen = () => {
          if (session !== s) return;
          const code = pc.remoteDescription.sdp.match(/a=fingerprint:sha-256 ([0-9A-F:]+)/i)?.[1].replaceAll(':','').slice(-8).toUpperCase();
          if (!code) return stop('Empreinte du téléphone absente.');
          clearQR();
          step.textContent = '3 / 3 · VÉRIFICATION';
          msg.textContent = 'Compare le code avec celui du téléphone.';
          post((s.readOnly ? 'viewing:' : 'confirm:')+code);
        };
        s.timer = setInterval(() => {
          if (Date.now() >= s.until || ['failed','closed','disconnected'].includes(pc.connectionState)) return stop('Session terminée. Tu peux créer un nouveau QR code.');
          if (s.allowed) {
            get('span').textContent = (s.readOnly ? 'Lecture seule' : 'Arrêter le mobile') + ' · ' + clock(s.until-Date.now());
            sync(s);
          } else if (s.waiting) {
            timer.textContent = 'Expire dans ' + clock(s.until-Date.now());
            post('poll');
          }
        },450);
        await pc.setLocalDescription(await pc.createOffer());
        if (pc.iceGatheringState !== 'complete') await new Promise(resolve => {
          pc.onicegatheringstatechange = () => { if (pc.iceGatheringState === 'complete') resolve(); };
          setTimeout(resolve,3000);
        });
        if (session === s) post('start:'+pc.localDescription.sdp);
      } catch { if (!pending || session === pending) stop('WebRTC indisponible dans cette fenêtre.'); }
    };
    bridge.addEventListener('message', async e => {
      const s = session;
      if (!s || typeof e.data !== 'string') return;
      if (e.data.startsWith('fsplus:remote-frame:') && s.allowed && s.screen) {
        const jpg = e.data.slice('fsplus:remote-frame:'.length);
        if (s.channel.readyState !== 'open' || s.channel.bufferedAmount > 32000) return;
        for (let i=0;i<jpg.length;i+=12000) s.channel.send(JSON.stringify({part:jpg.slice(i,i+12000),end:i+12000>=jpg.length}));
        s.last = performance.now()-1200;
        return;
      }
      if (!e.data.startsWith('fsplus:remote:')) return;
      const data = JSON.parse(e.data.slice('fsplus:remote:'.length));
      if (data.busy) return stop('Arrête le contrôle PC dans les réglages ou appuie deux fois sur Échap, puis réessaie.');
      if (Date.now() >= s.until) return stop('Code expiré. Crée un nouveau QR code.');
      if (data.error) return stop('Aucune interface réseau privée disponible. Vérifie le Wi-Fi et le VPN.');
      if (data.cells) {
        step.textContent = '2 / 3 · ASSOCIATION';
        const ctx = canvas.getContext('2d');
        canvas.width = canvas.height = (data.size+8)*6;
        ctx.fillStyle = '#fff'; ctx.fillRect(0,0,canvas.width,canvas.height);
        ctx.fillStyle = '#000';
        for (let i=0;i<data.cells.length;i++) if (data.cells[i]==='1') ctx.fillRect((4+i%data.size)*6,(4+Math.floor(i/data.size))*6,6,6);
        canvas.hidden = false;
        msg.textContent = 'Scanne avec l’appareil photo sur le même Wi-Fi privé. ' + data.addr;
        timer.textContent = 'Expire dans ' + clock(s.until-Date.now());
        renew.hidden = false;
        s.waiting = true;
      } else if (data.answer) {
        s.waiting = false;
        clearQR();
        msg.textContent = 'Téléphone détecté. Connexion en cours…';
        try { await s.pc.setRemoteDescription({type:'answer',sdp:data.answer}); }
        catch { if (session === s) stop('Connexion refusée. Réessaie avec un nouveau QR code.'); }
      } else if (data.approved === true && s.channel.readyState === 'open') {
        s.allowed = true;
        s.until = Date.now()+1800000;
        dlg.close(); start.className = 'active'; get('span').textContent = 'Arrêter le mobile';
        send({ready:true,readOnly:s.readOnly}); sync(s);
      } else stop();
    });
  };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded',launch,{once:true});
  else launch();
})();
