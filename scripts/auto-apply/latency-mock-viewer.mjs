// FREE mocked provider viewer for the latency benchmark. Never used in a paid run.
//
// Unlike the earlier mock (which simply showed the probe page itself, perfectly scaled), this behaves
// like a remote screencast viewer: a toolbar with a colored status dot, JPEG frames captured from the
// "remote" browser over CDP and sent through a mocked WebSocket, drawn letterboxed into a canvas (or an
// <img>), and viewer input forwarded back to the remote page as CDP input. It runs entirely on this
// machine. Scenarios reproduce the failure modes the benchmark must tell apart.
//
//   canvas     working stream, canvas element letterboxes the frame internally (default)
//   img        working stream, <img> with object-fit: contain
//   http_500   the viewer document fails to load
//   no_stream  the viewer loads but the stream never sends a frame
//   wrong_tab  the stream shows a different (blank) page, not the controlled form
//   frozen     the stream shows the controlled form once, then never updates
// `frameDelayMs` holds every frame back, to simulate a slow (but working) stream.
export const MOCK_SCENARIOS = Object.freeze(['canvas', 'img', 'http_500', 'no_stream', 'wrong_tab', 'frozen']);

const viewerHtml = scenario => `<!doctype html><meta charset="utf-8"><title>Mock provider viewer (free, local only)</title>
<style>html,body{margin:0;height:100%;overflow:hidden;background:#15171a;font:12px system-ui;color:#ccd}
#bar{position:absolute;top:0;left:0;right:0;height:38px;display:flex;align-items:center;gap:8px;padding:0 10px;background:#262a30}
#dot{width:10px;height:10px;border-radius:50%;background:#22dd44}#tab{padding:4px 10px;border-radius:6px;background:#353a42}
#stage{position:absolute;top:38px;left:0;right:0;bottom:0}#screen{width:100%;height:100%;display:block;outline:none;object-fit:contain}</style>
<div id="bar"><span id="dot"></span><span id="tab">Synthetic tab</span></div>
<div id="stage">${scenario === 'img' ? '<img id="screen" tabindex="0" alt="">' : '<canvas id="screen" tabindex="0"></canvas>'}</div>
<script>
const el=document.getElementById('screen'),ctx=el.getContext?el.getContext('2d'):null;let t={x:0,y:0,s:1,w:0,h:0};
function layout(w,h){const r=el.getBoundingClientRect(),s=Math.min(r.width/w,r.height/h);t={x:(r.width-w*s)/2,y:(r.height-h*s)/2,s,w,h};}
const ws=new WebSocket('wss://'+location.host+'/mock-stream');
ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.type!=='frame')return;const src='data:image/jpeg;base64,'+m.data;
 if(!ctx){el.src=src;layout(m.w,m.h);return;}
 const img=new Image();img.onload=()=>{const r=el.getBoundingClientRect(),dpr=devicePixelRatio||1;
  if(el.width!==Math.round(r.width*dpr)||el.height!==Math.round(r.height*dpr)){el.width=Math.round(r.width*dpr);el.height=Math.round(r.height*dpr);}
  layout(m.w,m.h);ctx.setTransform(dpr,0,0,dpr,0,0);ctx.fillStyle='#000';ctx.fillRect(0,0,r.width,r.height);ctx.drawImage(img,t.x,t.y,m.w*t.s,m.h*t.s);};img.src=src;};
const pos=e=>{const r=el.getBoundingClientRect();return{x:(e.clientX-r.left-t.x)/t.s,y:(e.clientY-r.top-t.y)/t.s};};
const send=m=>{if(ws.readyState===1&&t.w)ws.send(JSON.stringify(m));};
el.addEventListener('mousedown',e=>{el.focus();send({type:'mouse',kind:'mousePressed',...pos(e),button:'left',buttons:1,clickCount:1});});
el.addEventListener('mouseup',e=>send({type:'mouse',kind:'mouseReleased',...pos(e),button:'left',buttons:0,clickCount:1}));
el.addEventListener('mousemove',e=>send({type:'mouse',kind:'mouseMoved',...pos(e)}));
el.addEventListener('wheel',e=>{e.preventDefault();send({type:'mouse',kind:'mouseWheel',...pos(e),deltaX:e.deltaX,deltaY:e.deltaY});},{passive:false});
el.addEventListener('keydown',e=>{e.preventDefault();send({type:'key',kind:'keyDown',key:e.key,code:e.code,text:e.key.length===1?e.key:'',keyCode:e.keyCode});});
el.addEventListener('keyup',e=>{e.preventDefault();send({type:'key',kind:'keyUp',key:e.key,code:e.code,keyCode:e.keyCode});});
</script>`;

/**
 * remotePage: the controlled page in the local "remote" browser. decoyPage: what a wrong_tab stream shows.
 * Wire it up with `fulfill(route)` for the viewer document and `socket(ws)` for its WebSocket route.
 */
export function mockViewer({ remotePage, decoyPage = null, scenario = 'canvas', quality = 55, frameDelayMs = 0 }) {
  if (!MOCK_SCENARIOS.includes(scenario)) throw Error('unknown_mock_scenario');
  const stats = { messages: 0, firstAt: null, inputs: 0 };
  return {
    scenario, stats: () => ({ ...stats }),
    fulfill(route) {
      if (scenario === 'http_500') return route.fulfill({ status: 500, contentType: 'text/plain', body: 'mock viewer failure' });
      return route.fulfill({ status: 200, contentType: 'text/html', body: viewerHtml(scenario) });
    },
    async socket(ws) {
      ws.onMessage(() => {}); // a mocked socket: nothing is forwarded anywhere unless handled below
      if (scenario === 'no_stream') return;
      const source = scenario === 'wrong_tab' ? decoyPage : remotePage;
      stats.firstAt = null; // per viewer connection
      const cdp = await source.context().newCDPSession(source), input = await remotePage.context().newCDPSession(remotePage);
      let open = true, sent = 0; // per viewer connection
      cdp.on('Page.screencastFrame', f => {
        const deliver = () => { if (!open || (scenario === 'frozen' && sent > 0)) return;
          try { ws.send(JSON.stringify({ type: 'frame', data: f.data, w: f.metadata.deviceWidth, h: f.metadata.deviceHeight })); sent++; stats.messages++; stats.firstAt ??= performance.now(); } catch { /* closed */ } };
        if (frameDelayMs > 0) setTimeout(deliver, frameDelayMs); else deliver();
        cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
      });
      await cdp.send('Page.startScreencast', { format: 'jpeg', quality, maxWidth: 2000, maxHeight: 2000 });
      ws.onMessage(async message => {
        let e; try { e = JSON.parse(String(message)); } catch { return; }
        stats.inputs++;
        if (e.type === 'mouse') await input.send('Input.dispatchMouseEvent', { type: e.kind, x: e.x, y: e.y, button: e.button ?? 'none', buttons: e.buttons ?? 0,
          clickCount: e.clickCount ?? 0, deltaX: e.deltaX ?? 0, deltaY: e.deltaY ?? 0 }).catch(() => {});
        else if (e.type === 'key') await input.send('Input.dispatchKeyEvent', { type: e.kind, key: e.key, code: e.code, windowsVirtualKeyCode: e.keyCode,
          ...(e.text ? { text: e.text, unmodifiedText: e.text } : {}) }).catch(() => {});
      });
      ws.onClose(() => { open = false; cdp.send('Page.stopScreencast').catch(() => {}); cdp.detach().catch(() => {}); input.detach().catch(() => {}); });
    },
  };
}
