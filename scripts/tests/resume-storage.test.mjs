import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { pdf, docx } from './resume-fixtures.mjs';
const U='11111111-1111-4111-8111-111111111111';
const previous={id:'synthetic-resume',storage_path:`${U}/old.pdf`,file_name:'old.pdf',is_default:true};
function fixture(options={}){
  const calls={uploads:[],removes:[],writes:[]};let uploaded;
  const supabase={storage:{from:bucket=>({upload:async(path,file,config)=>{calls.uploads.push({bucket,path,file,config});uploaded=path;return{error:options.uploadError??null};},
    remove:async paths=>{calls.removes.push(paths);return{error:null};}})},from:table=>{
      const q={insert(value){calls.writes.push({table,value});return q;},update(value){calls.writes.push({table,value});return q;},eq(){return q;},select(){return q;},
        async single(){return q.maybeSingle();},async maybeSingle(){return{data:options.noMatch?null:{...previous,storage_path:uploaded},error:options.dbError??null};}};return q;}};
  const mod={exports:{}};const compiled=ts.transpileModule(readFileSync('src/lib/resumes.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
  runInNewContext(compiled,{module:mod,exports:mod.exports,require:s=>{assert.equal(s,'./supabase');return{supabase};},crypto,TextDecoder,Uint8Array});
  return{...mod.exports,calls};
}
test('PDF and DOCX files use private user-scoped random paths and trusted MIME types',async()=>{
  for(const [bytes,name,type] of [[pdf(),'student.pdf','application/pdf'],[docx(),'student.docx','application/vnd.openxmlformats-officedocument.wordprocessingml.document']]){
    const h=fixture();const result=await h.uploadResume(U,new File([bytes],name,{type}),true);assert.equal(result.error,null);
    assert.equal(h.calls.uploads[0].bucket,'resumes');assert.ok(h.calls.uploads[0].path.startsWith(U+'/'));assert.equal(h.calls.uploads[0].config.upsert,false);
    assert.equal(h.calls.writes[0].value.mime_type,type);assert.equal(h.calls.writes[0].value.user_id,U);
  }
});
test('invalid extensions, MIME mismatch, empty/oversize and false binary headers never reach storage',async()=>{
  const h=fixture();for(const file of [new File(['junk'],'constructor'),new File(['junk'],'x.pdf',{type:'image/png'}),new File([],'x.pdf'),new File([new Uint8Array(5242881)],'x.pdf'),new File(['junk'],'x.docx'),new File(['junk'],'x.pdf')]){
    assert.ok((await h.uploadResume(U,file,false)).error);
  }assert.equal(h.calls.uploads.length,0);assert.equal(h.calls.writes.length,0);
});
test('replacement keeps the original ID/default and removes the old object only after recorded success',async()=>{
  const h=fixture();const result=await h.replaceResume(U,previous,new File([docx()],'replacement.docx'));
  assert.equal(result.error,null);assert.equal(result.resume.id,previous.id);assert.equal(result.resume.is_default,true);
  assert.equal(h.calls.writes[0].value.is_default,undefined);assert.equal(h.calls.writes[0].value.id,undefined);
  assert.equal(h.calls.removes.length,1);assert.equal(h.calls.removes[0][0],previous.storage_path);
});
test('upload failure or stale metadata never deletes the original; network uncertainty retains both objects',async()=>{
  const file=new File([pdf()],'replacement.pdf');
  const failed=fixture({uploadError:{message:'synthetic failure'}});assert.ok((await failed.replaceResume(U,previous,file)).error);assert.equal(failed.calls.writes.length,0);assert.equal(failed.calls.removes.length,0);
  for(const options of [{noMatch:true},{dbError:{code:'23505',message:'conflict'}}]){
    const h=fixture(options);assert.ok((await h.replaceResume(U,previous,file)).error);assert.equal(h.calls.removes.length,1);assert.notEqual(h.calls.removes[0][0],previous.storage_path);
  }
  const uncertain=fixture({dbError:{code:'',message:'network failure'}});assert.ok((await uncertain.replaceResume(U,previous,file)).error);assert.equal(uncertain.calls.removes.length,0);
  const representation=fixture({dbError:{code:'PGRST116',message:'response unavailable'}});assert.ok((await representation.replaceResume(U,previous,file)).error);assert.equal(representation.calls.removes.length,0);
});
