// Standalone backend. Never imported by src/ or hosted as a Next.js API route.
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { betaService } from './service.mjs';
import { controlStore } from './store.mjs';
import { browserDriver } from './browser.mjs';
import { createLunaClient } from '../ai/openai-client.mjs';
import { BetaError, clientIp, ipKey, memoryLimiter, parseUploadHosts, publicError, requireThat, routeName, safeLogger, userRef } from './security.mjs';

const SMALL_BODY=65536, COVER_BODY=8*1024*1024;
const maxBody=url=>/^\/sessions\/[a-f0-9-]{36}\/cover-upload$/.test(url)?COVER_BODY:SMALL_BODY;

/** Reads a JSON body with a hard size limit. Only ever called AFTER the caller is authenticated and approved. */
async function readJson(req,max) {
  requireThat(/^application\/json(?:;|$)/i.test(req.headers['content-type']??''),'json_required',415);
  const declared=req.headers['content-length'];
  if(declared!==undefined)requireThat(/^\d{1,9}$/.test(declared) && Number(declared)<=max,'request_too_large',413);
  const chunks=[];let length=0;
  for await(const chunk of req){length+=chunk.length;requireThat(length<=max,'request_too_large',413);chunks.push(chunk);}
  let body;try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{requireThat(false,'invalid_json');}
  requireThat(body && typeof body==='object' && !Array.isArray(body),'invalid_body');
  return body;
}

/**
 * proxyHops: number of trusted reverse proxies in front of this process (0 = direct).
 * With proxyHops > 0 the client address is the entry that many positions from the RIGHT of
 * X-Forwarded-For (appended by the trusted proxy); client-supplied entries are never used.
 */
export function handler(service,{origins,pepper,proxyHops=0,log=()=>{},limiter=memoryLimiter()}) {
  return async(req,res)=>{
    const started=Date.now();let consumed=req.method!=='POST',user=null,status=500,code=null;
    res.setHeader('Cache-Control','no-store, private');
    res.setHeader('Pragma','no-cache');res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    const send=(value,body)=>{
      status=value;
      // A request body we refused to read must not be left on a reusable connection.
      if(!consumed){res.setHeader('Connection','close');res.once('finish',()=>req.destroy());}
      if(body===undefined){res.writeHead(value);res.end();}
      else{res.writeHead(value,{'Content-Type':'application/json'});res.end(JSON.stringify(body));}
    };
    try {
      // Liveness only: no origin, no authentication, no details about configuration or load.
      if(req.method==='GET' && req.url==='/healthz'){send(200,{ok:true});return;}
      const origin=req.headers.origin;
      requireThat(typeof origin==='string' && origins.includes(origin),'origin_not_allowed',403);
      res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin');
      res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type');
      res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');
      if(req.method==='OPTIONS'){send(204);return;}
      requireThat(['GET','POST'].includes(req.method),'method_not_allowed',405);
      requireThat(req.url && req.url.length<=200 && !req.url.includes('?'),'invalid_request');
      // Per-client limits BEFORE any authentication call or body read.
      const ip=clientIp(req,proxyHops);
      requireThat(ip,'proxy_configuration_mismatch',400);
      const ipHash=ipKey(ip,pepper);
      requireThat(limiter.take(`ip:${ipHash}`,300,60),'rate_limit_exceeded',429);
      requireThat(limiter.count(`authfail:${ipHash}`)<30,'rate_limit_exceeded',429);
      const jwt=/^Bearer (.+)$/.exec(req.headers.authorization??'')?.[1];
      // The shared beta password is retired: this endpoint grants nothing and reads no body.
      if(req.method==='POST' && req.url==='/beta/unlock')throw new BetaError('shared_password_retired',410);
      const authenticated=async call=>{
        try{return await call();}
        catch(e){if(e.code==='sign_in_required')limiter.take(`authfail:${ipHash}`,30,900);throw e;}
      };
      if(req.method==='GET' && req.url==='/beta/access'){send(200,await authenticated(()=>service.access(jwt)));return;}
      // Authentication + allowlist first. Unauthenticated or unapproved callers never have a body read.
      user=await authenticated(()=>service.protect(jwt));
      const body=req.method==='POST'?await readJson(req,maxBody(req.url)):{};
      consumed=true;
      if(req.method==='GET' && req.url==='/preparation'){send(200,await service.prepare(user));return;}
      if(req.method==='GET' && req.url==='/sessions/active'){send(200,await service.active(user));return;}
      if(req.method==='POST' && req.url==='/sessions'){send(201,await service.create(user,body));return;}
      const match=/^\/sessions\/([a-f0-9-]{36})(?:\/([a-z-]+))?$/.exec(req.url);
      requireThat(match,'not_found',404);const [,id,action]=match;
      if(req.method==='GET' && !action){send(200,await service.get(user,id));return;}
      requireThat(req.method==='POST','method_not_allowed',405);
      const actions={inspect:()=>service.inspect(user,id),options:()=>service.options(user,id,body),answer:()=>service.answer(user,id,body),
        draft:()=>service.draft(user,id,body),'reject-draft':()=>service.rejectDraft(user,id,body),'cover-upload':()=>service.coverUpload(user,id,body),'cover-approve':()=>service.coverApprove(user,id,body),
        authorize:()=>service.authorize(user,id,body),fill:()=>service.fill(user,id),live:()=>service.live(user,id),
        'manual-review':()=>service.manual(user,id,body),cancel:()=>service.cancel(user,id),complete:()=>service.cancel(user,id,true)};
      requireThat(Object.hasOwn(actions,action),'not_found',404);send(200,await actions[action]());
    } catch(e) {
      code=publicError(e).error;
      if(!res.headersSent)send(e instanceof BetaError?e.status:500,publicError(e));else res.destroy();
    } finally {
      if(req.url!=='/healthz')log('request',{method:req.method,route:routeName(req.url??''),status,ms:Date.now()-started,code,
        user:user?userRef(user.id,pepper):null});
    }
  };
}

/** Validates configuration. Throws BetaError (fail closed) on anything missing or unsafe. */
export function configuration(env) {
  requireThat(env.AUTO_APPLY_ENABLED==='true','beta_disabled',503);
  for(const key of ['SUPABASE_URL','SUPABASE_PUBLISHABLE_KEY','SUPABASE_SERVICE_ROLE_KEY','BROWSER_USE_API_KEY','OPENAI_API_KEY','AUTO_APPLY_ALLOWED_ORIGINS','AUTO_APPLY_IP_PEPPER']) {
    requireThat(env[key]?.trim(),'backend_configuration_incomplete',503);
  }
  requireThat(env.AUTO_APPLY_IP_PEPPER.length>=32,'strong_ip_pepper_required',503);
  // Retired, unsafe switches must not be carried into a deployment by mistake.
  requireThat(env.AUTO_APPLY_DISABLE_PASSWORD!=='true','open_beta_switch_retired',503);
  requireThat(env.AUTO_APPLY_TRUST_PROXY!=='true','legacy_proxy_switch_retired',503);
  // Optional safety pin for non-production setups: project references this backend must NEVER use
  // (for example the MAIN project in a TEST configuration). A match stops startup.
  const forbidden=String(env.AUTO_APPLY_FORBIDDEN_PROJECT_REFS??'').split(',').map(v=>v.trim()).filter(Boolean);
  requireThat(forbidden.every(v=>/^[a-z0-9]{20}$/.test(v)),'invalid_forbidden_project_refs',503);
  requireThat(!forbidden.includes(env.AUTO_APPLY_SUPABASE_PROJECT_REF) && !forbidden.some(v=>String(env.SUPABASE_URL).includes(v)),'forbidden_project',503);
  const projectUrl=new URL(env.SUPABASE_URL);
  requireThat(projectUrl.protocol==='https:' && projectUrl.hostname===`${env.AUTO_APPLY_SUPABASE_PROJECT_REF}.supabase.co`,'explicit_project_pin_required',503);
  const publicKey=env.SUPABASE_PUBLISHABLE_KEY;
  let publicRole=publicKey.startsWith('sb_publishable_');
  if(!publicRole){try{const c=JSON.parse(Buffer.from(publicKey.split('.')[1],'base64url').toString());publicRole=c.role==='anon' && c.ref===env.AUTO_APPLY_SUPABASE_PROJECT_REF;}catch{/* fail closed */}}
  requireThat(publicRole,'publishable_user_key_required',503);
  let backendRole=env.SUPABASE_SERVICE_ROLE_KEY.startsWith('sb_secret_');
  if(!backendRole){try{const c=JSON.parse(Buffer.from(env.SUPABASE_SERVICE_ROLE_KEY.split('.')[1],'base64url').toString());backendRole=c.role==='service_role' && c.ref===env.AUTO_APPLY_SUPABASE_PROJECT_REF;}catch{/* fail closed */}}
  requireThat(backendRole,'backend_control_key_required',503);
  requireThat(env.OPENAI_MODEL==='gpt-6-luna','luna_only',503);
  const host=env.AUTO_APPLY_HOST??'127.0.0.1', local=['127.0.0.1','::1','localhost'].includes(host);
  const origins=env.AUTO_APPLY_ALLOWED_ORIGINS.split(',').map(s=>s.trim()).filter(Boolean);
  requireThat(origins.length>0,'backend_configuration_incomplete',503);
  for(const value of origins) {
    let u;try{u=new URL(value);}catch{requireThat(false,'invalid_allowed_origin',503);}
    const dev=/^http:\/\/localhost:\d+$/.test(value);
    requireThat(u.origin===value && (u.protocol==='https:' || dev),'invalid_allowed_origin',503);
    // A publicly reachable backend only ever answers a real HTTPS website.
    requireThat(local || !dev,'https_origin_required_for_public_host',503);
  }
  // The proxy topology must be stated explicitly whenever the process is reachable from outside.
  const hopsText=env.AUTO_APPLY_TRUSTED_PROXY_HOPS;
  requireThat(local || hopsText!==undefined,'trusted_proxy_hops_required',503);
  requireThat(hopsText===undefined || /^[0-3]$/.test(hopsText),'invalid_trusted_proxy_hops',503);
  const port=Number(env.AUTO_APPLY_PORT??8788);
  requireThat(Number.isInteger(port) && port>0 && port<65536,'invalid_port',503);
  return {host,port,origins,proxyHops:Number(hopsText??0),extraUploadHosts:parseUploadHosts(env.AUTO_APPLY_EXTRA_UPLOAD_HOSTS),
    allowLive:env.AUTO_APPLY_ALLOW_LIVE==='true',retiredPasswordPresent:Boolean(env.AUTO_APPLY_BETA_PASSWORD_HASH)};
}

export async function start(env=process.env,{log=safeLogger()}={}) {
  // No implicit .env.local / importer credentials / TEST credentials. Configure
  // this backend explicitly, using a secret manager or a Git-ignored env file.
  const config=configuration(env);
  // The previously shared beta password is permanently invalid: nothing reads its hash any more.
  if(config.retiredPasswordPresent)log('retired_shared_password_ignored');
  const opts={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
  const auth=createClient(env.SUPABASE_URL,env.SUPABASE_PUBLISHABLE_KEY,opts);
  const admin=createClient(env.SUPABASE_URL,env.SUPABASE_SERVICE_ROLE_KEY,opts);
  const driver=await browserDriver({apiKey:env.BROWSER_USE_API_KEY,extraUploadHosts:config.extraUploadHosts});
  const service=betaService({store:controlStore(admin),driver,enabled:true,allowLive:config.allowLive,log,
    apiKey:env.OPENAI_API_KEY,luna:createLunaClient({apiKey:env.OPENAI_API_KEY,model:env.OPENAI_MODEL,usageLog:null}),
    authenticate:async jwt=>{const {data,error}=await auth.auth.getUser(jwt);return error?null:data.user;},
    userClient:user=>createClient(env.SUPABASE_URL,env.SUPABASE_PUBLISHABLE_KEY,{...opts,global:{headers:{Authorization:`Bearer ${user.jwt}`}}}),
  });
  // Must be a persistent Node process, not a fire-and-forget serverless handler.
  const limiter=memoryLimiter();
  const server=http.createServer(handler(service,{origins:config.origins,pepper:env.AUTO_APPLY_IP_PEPPER,proxyHops:config.proxyHops,log,limiter}));
  server.requestTimeout=30000;server.headersTimeout=15000;server.keepAliveTimeout=5000;server.maxHeadersCount=40;
  const maintain=()=>service.maintain().then(()=>limiter.prune()).catch(()=>log('beta_maintenance_failed'));
  const maintenance=setInterval(maintain,60000);
  maintenance.unref();
  let stopping=false;
  const stop=async(signal,exitCode)=>{
    if(stopping)return;stopping=true;log('beta_backend_stopping',{signal});
    clearInterval(maintenance);server.close();
    try{await service.shutdown();}catch{log('beta_shutdown_incomplete');}
    process.exit(exitCode);
  };
  for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>stop(signal,0));
  // An unexpected failure must not leave cloud browsers running: log (no details), clean up, exit.
  process.on('unhandledRejection',()=>{log('beta_unhandled_rejection');});
  process.on('uncaughtException',()=>{log('beta_uncaught_exception');stop('uncaughtException',1);});
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(config.port,config.host,resolve);});
  log('beta_backend_listening');
  // Clean up anything a previous process left behind (expired leases, interrupted attempts) straight away.
  await maintain();
  return {server,service};
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  start().catch(e=>{console.error(JSON.stringify({event:'beta_start_failed',code:e instanceof BetaError?e.code:'startup_error',
    message:'Check backend configuration and migrations 0009–0010; no credentials were logged.'}));process.exitCode=1;});
}
