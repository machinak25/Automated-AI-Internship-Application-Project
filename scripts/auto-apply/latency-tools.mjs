import { open, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import sharp from 'sharp';

export const sha = data => createHash('sha256').update(data).digest('hex');
export async function consumeApproval(path, manifest) {
  const approval=JSON.parse(await readFile(path,'utf8'));
  if(approval.scope!=='one-synthetic-latency-session' || approval.manifest!==manifest || approval.approved!==true || !Number.isFinite(Date.parse(approval.expiresAt)) || Date.parse(approval.expiresAt)<Date.now())throw Error('approval_invalid');
  // Exclusive filesystem create survives a process restart and consumes ambiguous failures too.
  const handle=await open(path+'.consumed','wx',0o600);
  try{await handle.writeFile(JSON.stringify({consumedAt:new Date().toISOString(),manifest}));await handle.sync();}finally{await handle.close();}
}
export async function pixels(png){return sharp(png).removeAlpha().raw().toBuffer({resolveWithObject:true});}
/**
 * The four probe anchors are 20 px squares in the corners of the REMOTE viewport. Their centers are
 * (viewport.width - 20) apart horizontally and (viewport.height - 20) vertically, in remote CSS px.
 * The first paid attempt hard-coded a 1280×800 viewport here without ever measuring the remote page;
 * any other viewport (e.g. a 1280×800 *screen* with browser UI) makes sx ≠ sy and calibration can never
 * pass. Callers must pass the measured remote viewport. `region` limits the search (e.g. to the stream
 * element) so viewer UI colors outside it cannot contribute.
 */
export const ASSUMED_VIEWPORT_OF_FIRST_ATTEMPT=Object.freeze({width:1280,height:800});
const ANCHOR_COLORS=['cyan','magenta','yellow','green'];
const anchorColor=(r,g,b)=>r<90&&g>165&&b>165?0:r>165&&g<90&&b>165?1:r>165&&g>165&&b<90?2:r<90&&g>165&&b<90?3:-1;
export function anchorScan({data,info},region=null){
  const x0=Math.max(0,Math.floor(region?.x??0)),y0=Math.max(0,Math.floor(region?.y??0));
  const x1=Math.min(info.width,Math.ceil(region?(region.x+region.width):info.width)),y1=Math.min(info.height,Math.ceil(region?(region.y+region.height):info.height));
  const points=ANCHOR_COLORS.map(()=>({x:0,y:0,n:0,minX:Infinity,maxX:-Infinity,minY:Infinity,maxY:-Infinity}));
  let dark=0,light=0,total=0;
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
    const i=(y*info.width+x)*info.channels,r=data[i],g=data[i+1],b=data[i+2],k=anchorColor(r,g,b),l=(r+g+b)/3;total++;
    if(l<24)dark++;else if(l>232)light++;
    if(k>=0){const p=points[k];p.x+=x;p.y+=y;p.n++;if(x<p.minX)p.minX=x;if(x>p.maxX)p.maxX=x;if(y<p.minY)p.minY=y;if(y>p.maxY)p.maxY=y;}
  }
  return{points,total,darkFraction:total?dark/total:0,lightFraction:total?light/total:0};
}
/** Aggregate, privacy-safe numbers only (pixel counts), for failure diagnostics. Never image data. */
export function frameDiagnostics(raw,region=null){
  const s=anchorScan(raw,region);
  return{pixels:s.total,darkFraction:+s.darkFraction.toFixed(3),lightFraction:+s.lightFraction.toFixed(3),
    anchorPixels:Object.fromEntries(ANCHOR_COLORS.map((c,i)=>[c,s.points[i].n])),anchorsVisible:s.points.filter(p=>p.n>=12).length};
}
export function anchors(raw,viewport=ASSUMED_VIEWPORT_OF_FIRST_ATTEMPT,region=null) {
  const {points}=anchorScan(raw,region);
  if(points.some(p=>p.n<12))return null;
  // Each color must form one compact square; a stray viewer-UI dot of the same color breaks this and is rejected.
  for(const p of points){const w=p.maxX-p.minX+1,h=p.maxY-p.minY+1;if(w/h>1.6||h/w>1.6||p.n<.45*w*h)return null;}
  const sizes=points.map(p=>p.maxX-p.minX+1);if(Math.max(...sizes)>2*Math.min(...sizes))return null;
  const p=points.map(v=>({x:v.x/v.n,y:v.y/v.n})),sx=(p[1].x-p[0].x)/(viewport.width-20),sy=(p[2].y-p[0].y)/(viewport.height-20);
  if(sx<.15||sy<.15||Math.abs(sx-sy)/Math.max(sx,sy)>.04)return null;
  const tol=Math.max(5,.01*Math.max(viewport.width,viewport.height)*sx);
  if(Math.abs(p[3].x-p[1].x)>tol||Math.abs(p[3].y-p[2].y)>tol)return null;
  return{x:p[0].x-9.5*sx,y:p[0].y-9.5*sy,sx,sy};
}
/** Rectangle actually covered by content of aspect `content` drawn with object-fit: contain in `box`. */
export function containRect(box,content){
  const s=Math.min(box.width/content.width,box.height/content.height),w=content.width*s,h=content.height*s;
  return{x:box.x+(box.width-w)/2,y:box.y+(box.height-h)/2,width:w,height:h};
}
/** Map from remote CSS px to client page px, if `rect` shows exactly the remote viewport. */
export const mapFromRect=(rect,viewport)=>({x:rect.x,y:rect.y,sx:rect.width/viewport.width,sy:rect.height/viewport.height});
/**
 * Ground-truth check of a calibration hypothesis, independent of image recognition. `decoded` are
 * ticker values read from the client stream [{value, at}] (at = client time converted to the remote
 * clock); `history` is the remote page's own record [{tick, at}] of when each value was painted.
 * A hypothesis is verified only if enough decoded values exist in the recent remote history, in
 * order, with tick steps consistent with elapsed time. Random pixels essentially never pass this.
 */
export function matchTicks(decoded,history,{maxLagMs=20000,minMatches=4,minDistinct=3,tickMs=100}={}){
  const values=decoded.filter(d=>Number.isInteger(d.value));
  const matched=[];let last=null;
  for(const d of values){
    const candidates=history.filter(h=>(h.tick&255)===d.value&&h.at<=d.at+tickMs&&h.at>=d.at-maxLagMs);
    const c=candidates.at(-1);if(!c)continue;
    if(last){
      if(c.tick<last.c.tick)continue;
      const expected=(d.at-last.d.at)/tickMs;if(Math.abs((c.tick-last.c.tick)-expected)>Math.max(4,expected*.5))continue;
    }
    matched.push({d,c});last={d,c};
  }
  const distinct=new Set(matched.map(m=>m.c.tick)).size;
  const ok=matched.length>=minMatches&&distinct>=minDistinct;
  // A value is on screen from `at` until the next tick: the visible delay lies in [lag - tickMs, lag].
  const lags=matched.map(m=>m.d.at-m.c.at);
  return{ok,decoded:values.length,matched:matched.length,distinct,lagUpperMs:ok?stats(lags):null,lagLowerMs:ok?stats(lags.map(v=>Math.max(0,v-tickMs))):null};
}
/**
 * Distinguishes WHY a viewer could not be calibrated, from observable milestones:
 *   viewer_load_failed           the viewer document itself did not load (HTTP error, timeout, navigation failure)
 *   remote_target_not_visible    the controlled page is not the visible tab of the remote browser
 *   viewer_stream_not_connected  the document loaded, but no stream element, stream frames or visual change appeared
 *   probe_markers_outside_remote_viewport  a required marker is off-screen/covered on the remote page (checked before streaming)
 *   stream_not_updating          the controlled form is shown, but the picture (almost) never changes
 *   stream_not_showing_target    stream activity was seen, but the controlled form's markers never appeared in it
 *   calibration_measurement_failed  markers were decoded, but did not match the remote ground truth
 *   calibrated                   a mapping was verified against the remote ground truth
 */
export function classifyCalibration(d){
  if(d.verified)return 'calibrated';
  if(!d.viewer?.documentLoaded||(d.viewer.httpStatus!=null&&d.viewer.httpStatus>=400))return 'viewer_load_failed';
  if(d.remote&&d.remote.visibilityState!=='visible')return 'remote_target_not_visible';
  if(d.remote?.markerVisibility&&!d.remote.markerVisibility.ok)return 'probe_markers_outside_remote_viewport';
  const streaming=(d.viewer?.socketMessages??0)>0||(d.stream?.elementsWithContent??0)>0||(d.visual?.changes??0)>0;
  if(!streaming)return 'viewer_stream_not_connected';
  // The form is on screen (all anchors) but the picture hardly changes although the remote ticker moves at 10 Hz.
  if(d.visual?.anchorsVisibleMax>=4&&(d.visual?.captures??0)>=10&&(d.visual?.changes??0)<Math.max(2,.05*d.visual.captures))return 'stream_not_updating';
  // A uniform dark/light area decodes to one constant value; a moving ticker needs at least 3 distinct values.
  if(!(d.visual?.bestDistinct>=3)&&!(d.visual?.anchorsVisibleMax>=4))return 'stream_not_showing_target';
  return 'calibration_measurement_failed';
}
export function point(map,p){return{x:map.x+p.x*map.sx,y:map.y+p.y*map.sy};}
export function bits(raw,centers){
 let value=0;
 for(let i=0;i<centers.length;i++){
  const x=Math.round(centers[i].x),y=Math.round(centers[i].y);
  if(x<1||y<1||x>=raw.info.width-1||y>=raw.info.height-1)return null;
  let sum=0;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
   const idx=((y+dy)*raw.info.width+x+dx)*raw.info.channels;sum+=(raw.data[idx]+raw.data[idx+1]+raw.data[idx+2])/3;
  }
  const shade=sum/9;if(shade>175)value|=1<<i;else if(shade>80)return null;
 }
 return value;
}
export function stats(values){const a=values.filter(Number.isFinite).sort((a,b)=>a-b);return a.length?{n:a.length,medianMs:+a[Math.floor((a.length-1)*.5)].toFixed(2),p95Ms:+a[Math.ceil((a.length-1)*.95)].toFixed(2)}:{n:0,medianMs:null,p95Ms:null};}
