import {spawn} from 'node:child_process';
import {mkdirSync, mkdtempSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
const evidence = resolve('verification-2026-12-09/browser-review-port8000');
mkdirSync(evidence, {recursive: true});
const profile = mkdtempSync(join(evidence, 'chrome-profile-'));
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--remote-debugging-port=9229', `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--window-size=1600,1200', 'about:blank',
], {windowsHide: true, stdio: 'ignore'});
const pause = ms => new Promise(r => setTimeout(r, ms));
let socket;
try {
  let target;
  for (let i=0;i<80;i++) {
    try { target=(await (await fetch('http://127.0.0.1:9229/json')).json()).find(t=>t.type==='page'); } catch {}
    if (target) break;
    await pause(250);
  }
  if (!target) throw new Error('Chrome debugging endpoint unavailable');
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
  let id=0; const pending=new Map(), responses=[];
  socket.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(m.error):p.resolve(m.result);}else if(m.method==='Network.responseReceived')responses.push({status:m.params.response.status,url:m.params.response.url});};
  const call=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;pending.set(n,{resolve,reject});socket.send(JSON.stringify({id:n,method,params}));});
  const evaluate=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
  await call('Page.enable');await call('Runtime.enable');await call('Network.enable');await call('Network.setCacheDisabled',{cacheDisabled:true});await call('Network.setBlockedURLs',{urls:['https://*']});
  const pages=[
    ['Dashboard','/Frontend/Dashboard/dashboard.html'],
    ['Simulation Setup','/Frontend/simulationSetup/simulation.html'],
    ['GIS Road Network','/Frontend/GIS/gis.html'],
    ['Live 3D Simulation','/Frontend/Live%20Simulation/live-simulation.html'],
    ['Results','/Frontend/results.html'],
    ['Scenario Comparison','/Frontend/comparison.html'],
    ['About the Project','/Frontend/about.html'],
    ['Settings','/Frontend/settings.html'],
  ];
  const report=[];
  for (const [label,path] of pages) {
    responses.length=0;
    await call('Page.navigate',{url:`http://127.0.0.1:8000${path}`});
    const until=Date.now()+15000;
    while(Date.now()<until){if(await evaluate("document.readyState==='complete' && document.body.innerText.length>80"))break;await pause(100);}
    const state=await evaluate(`({title:document.title,text:document.body.innerText,resources:performance.getEntriesByType('resource').filter(r=>r.name.startsWith(location.origin)).map(r=>r.name)})`);
    await pause(150);
    const localErrors=responses.filter(r=>r.status>=400&&r.url.startsWith('http://127.0.0.1:8000'));
    const css=state.resources.filter(x=>x.split('?')[0].endsWith('.css'));
    const js=state.resources.filter(x=>/\.m?js(?:$|\?)/i.test(x));
    if(!state.title||state.text.length<=80)throw new Error(`${label} did not render a page body`);
    if(localErrors.length)throw new Error(`${label} had failed same-origin requests: ${JSON.stringify(localErrors)}`);
    if(!css.length||!js.length)throw new Error(`${label} did not request CSS and JavaScript: ${JSON.stringify({css,js})}`);
    if(label==='Settings'&&(!state.text.toLowerCase().includes('session storage')||!state.text.toLowerCase().includes('this browser')))throw new Error('Settings does not distinguish browser setup from tab session history');
    if(['About the Project','Settings'].includes(label)){
      const shot=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});
      writeFileSync(join(evidence,`${label==='Settings'?'settings':'about'}-port8000.png`),Buffer.from(shot.data,'base64'));
    }
    report.push({page:label,title:state.title,cssRequests:css.length,jsRequests:js.length,bodyTextLength:state.text.length});
  }
  console.log(JSON.stringify({browser:await call('Browser.getVersion'),port:8000,pages:report},null,2));
} finally {socket?.close();chrome.kill();}
