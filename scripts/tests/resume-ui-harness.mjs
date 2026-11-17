// Loads the actual components with a tiny hook dispatcher and synthetic persistence.
// No browser sessions, environment files, network calls or real student data.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { draft } from './resume-fixtures.mjs';
const require = createRequire(import.meta.url), root = process.cwd();
const shared = require('node:fs').readFileSync(resolve(root,'supabase/functions/_shared/resume-contract.ts'),'utf8');
function compile(source) { return ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText; }
const contract={exports:{}};
runInNewContext(compile(shared),{module:contract,exports:contract.exports,URL});
export const context={profile:{full_name:'Original Name',first_name:'Original',last_name:'Name',major:'Economics'},questionnaire:{programming_languages:'Original skills',declined_questions:[]}};
export function harness(file, exported) {
  const modules=new Map(), hooks=[];let cursor=0;
  const h={applies:[],processCalls:[],prefillEnabled:true,session:{userId:'synthetic-user',resumes:[{id:'synthetic-resume',file_name:'synthetic.pdf',is_default:true}],entries:[],profile:context.profile,questionnaire:context.questionnaire},reloads:0};
  h.session.reload=async()=>{h.reloads++;};
  const react={...require('react'),useEffect(){},useState(initial){const slot=cursor++;if(!(slot in hooks))hooks[slot]=typeof initial==='function'?initial():initial;return[hooks[slot],v=>{hooks[slot]=typeof v==='function'?v(hooks[slot]):v;}];}};
  function load(file) {
    if(modules.has(file))return modules.get(file).exports;
    const mod={exports:{}};modules.set(file,mod);
    function dependency(specifier){
      if(specifier==='react')return react;
      if(specifier==='react/jsx-runtime')return require(specifier);
      if(specifier==='lucide-react')return new Proxy({},{get:(_,k)=>String(k)});
      const target=specifier.startsWith('@/')?resolve(root,'src',specifier.slice(2)):resolve(dirname(file),specifier);
      if(target.endsWith('/session-provider'))return{useSession:()=>h.session};
      if(target.endsWith('/supabase'))return{supabase:{}};
      if(target.endsWith('/use-unsaved-guard'))return{useUnsavedGuard(){}};
      if(target.endsWith('/resume-prefill'))return{...contract.exports,get RESUME_PREFILL_ENABLED(){return h.prefillEnabled;},
        applyResumeReview:async(jobId,fields,entries)=>{contract.exports.validateReview(fields,entries);h.applies.push({jobId,fields,entries});if(h.saveError)throw new Error(h.saveError);return h.applyResult??{fields:fields.length,added:entries.length,skipped:0};},
        processResume:async(...args)=>{h.processCalls.push(args);if(h.parseError)throw new Error(h.parseError);return{jobId:'synthetic-job',draft:draft(),status:h.jobStatus??'ready'};},loadReviewContext:async()=>context};
      if(target.includes('/components/'))return new Proxy({},{get:(_,k)=>k==='inputStyles'?()=> 'synthetic-input':({Button:'button',Card:'section',Notice:'aside',Field:'input',Select:'select'})[k]??String(k)});
      if(specifier.startsWith('@/')||specifier.startsWith('.'))return load(target+'.ts');
      return require(specifier);
    }
    runInNewContext(compile(readFileSync(file,'utf8')),{module:mod,exports:mod.exports,require:dependency,Error,window:{confirm:()=>true},crypto:{randomUUID:()=> 'synthetic-request'}},{filename:file});return mod.exports;
  }
  const component=load(resolve(root,file))[exported];h.render=props=>{cursor=0;return component(props??{});};return h;
}
export const text=node=>typeof node==='string'||typeof node==='number'?String(node):Array.isArray(node)?node.map(text).join(''):node?.props?text(node.props.children):'';
export function nodes(node,predicate){const out=[];function walk(n){if(Array.isArray(n))return n.forEach(walk);if(!n||typeof n!=='object')return;if(predicate(n))out.push(n);walk(n.props?.children);}walk(node);return out;}
export const button=(tree,name)=>nodes(tree,n=>n.type==='button'&&text(n)===name)[0];
