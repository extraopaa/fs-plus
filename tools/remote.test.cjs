// Test d'intégration Edge. Le pont WebView2 et la signalisation HTTP sont simulés.
const { chromium } = require('playwright-core');
const fs = require('node:fs');
const http = require('node:http');
const assert = require('node:assert/strict');
const read = f => fs.readFileSync(__dirname + '/../loader/src/' + f,'utf8');
(async () => {
  let offer, answer, code;
  const readOnly = process.env.FS_READONLY === '1';
  const server = http.createServer((req,res) => {
    res.setHeader('content-type','text/html;charset=utf-8');
    if (req.url === '/offer') return res.end(offer);
    if (req.url === '/answer') {
      let body='';
      req.on('data', chunk => body+=chunk);
      req.on('end',()=>{ answer=body; res.end('OK'); });
      return;
    }
    res.end(req.url === '/' ? read('mobile.html') :
      '<button id="fsw-mode-work" onclick="this.textContent=123">Work</button><main data-testid="message-assistant">Bienvenue</main><textarea data-testid="multimodal-input"></textarea><button data-testid="send-button" onclick="this.textContent=456">Envoyer</button>');
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    browser = await chromium.launch({channel:'msedge',headless:true});
    const pc = await browser.newPage(), phone = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const base = 'http://127.0.0.1:'+server.address().port;
    for(const page of [phone,pc]) {
      page.on('pageerror',e=>console.error(e.message));
      page.setDefaultTimeout(15000);
    }
    await pc.exposeFunction('bridge',value=>{
      if (value.startsWith('start:')) { offer=value.slice(6); return {cells:'1',size:1,addr:'local'}; }
      if (value === 'poll' && answer) { const result = {answer}; answer=null; return result; }
      if (value.startsWith(readOnly ? 'viewing:' : 'confirm:')) code=value.slice(8);
    });
    await pc.goto(base+'/pc');
    await pc.evaluate(()=>{
      const attach = Element.prototype.attachShadow;
      Element.prototype.attachShadow=function(){return attach.call(this,{mode:'open'})};
      window.chrome.webview={
        addEventListener(_,fn){window.receive=fn;},
        async postMessage(value){
          const msg=await window.bridge(value.slice('fsplus:remote:'.length));
          if(msg) window.receive({data:'fsplus:remote:'+JSON.stringify(msg)});
        }
      };
    });
    await pc.addScriptTag({content:read('remote.js')});
    await pc.click('#start');
    if (readOnly) await pc.check('#readonly');
    await pc.click('#pair');
    await pc.waitForSelector('canvas:visible');
    assert.match(await pc.textContent('#time'), /Expire dans/);
    const previous = offer;
    await pc.click('#renew');
    await pc.waitForSelector('canvas:visible');
    assert.notEqual(offer,previous);
    await phone.goto(base+'/#'+'f'.repeat(48));
    await phone.waitForFunction(()=>document.querySelector('#code').textContent.length===8);
    for(let i=0;!code && i<100;i++) await new Promise(r=>setTimeout(r,100));
    assert.equal(code,await phone.textContent('#code'));
    assert.equal(await pc.isVisible('canvas'),false);
    assert.equal(await phone.isVisible('form'),false);
    if (process.env.FS_PREVIEW) {
      await phone.evaluate(()=>document.querySelector('#code').textContent='9F1A72BD');
      await phone.screenshot({path:'dist/mobile-association.png'});
    }
    await pc.evaluate(()=>window.receive({data:'fsplus:remote:{"approved":true}'}));
    await phone.waitForSelector('article');
    assert.equal(await phone.textContent('article'),'Bienvenue');
    if (readOnly) {
      assert.equal(await phone.isVisible('form'),false);
      await phone.evaluate(()=>send({type:'text',value:'interdit',submit:true}));
      await phone.waitForSelector('#notice:not(:empty)');
      assert.equal(await pc.inputValue('textarea'),'');
      await phone.click('#quit');
      await pc.waitForSelector('#start:not(.active)');
      console.log('Lecture seule OK · refus côté PC');
      return;
    }
    assert(await phone.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
    if (process.env.FS_PREVIEW) {
      await pc.evaluate(()=>{
        document.querySelector('main').textContent='Ta fiche sur les marées est prête. Tu peux la relire dans Canvas ou continuer ici.';
        for (const [role,text] of [['user','Tu peux me donner une question pour réviser ?'],['assistant','Pourquoi observe-t-on deux marées hautes par jour sur de nombreuses côtes ?\n\nEssaie de répondre en deux phrases. Je te donnerai ensuite un indice.']]) {
          const el=document.createElement('div');
          el.dataset.testid='message-'+role; el.textContent=text; document.body.append(el);
        }
      });
      await phone.waitForSelector('article.mine');
      await phone.screenshot({path:'dist/mobile-chat.png'});
    }
    await pc.fill('textarea','Brouillon');
    await phone.fill('textarea','Depuis le téléphone');
    await phone.click('#send');
    await phone.waitForSelector('#notice:not(:empty)');
    assert.equal(await pc.inputValue('textarea'),'Brouillon');
    await pc.fill('textarea','');
    await phone.click('#send');
    await pc.waitForFunction(()=>document.querySelector('textarea').value==='Depuis le téléphone' && document.querySelector('[data-testid=send-button]').textContent==='456');
    await phone.click('[data-name=work]');
    await pc.waitForFunction(()=>document.querySelector('#fsw-mode-work').textContent==='123');
    await pc.evaluate(()=>{
      const canvas=document.createElement('canvas');
      canvas.width=innerWidth; canvas.height=innerHeight;
      window.receive({data:'fsplus:remote-frame:'+canvas.toDataURL('image/jpeg').split(',')[1]});
      document.querySelector('#fsw-mode-work').onclick=()=>document.title='clic';
    });
    await phone.waitForFunction(()=>document.querySelector('#frame').naturalWidth>0);
    await phone.locator('#frame').tap({position:{x:8,y:5}});
    await pc.waitForFunction(()=>document.title==='clic');
    await phone.click('#quit');
    await pc.waitForSelector('#start:not(.active)');
    console.log('Edge WebRTC OK · empreinte, consentement, messages, saisie, Work et arrêt');
  } finally {await browser?.close();server.closeAllConnections();server.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
