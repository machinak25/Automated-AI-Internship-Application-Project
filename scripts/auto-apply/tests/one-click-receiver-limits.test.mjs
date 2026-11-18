import test from'node:test';import assert from'node:assert/strict';import{receive}from'../../../supabase/functions/apply-test-receiver/handler.ts';
const deps={allowedReturnOrigins:['https://fixture.invalid'],async verifyCaptcha(){return false;},async insert(){throw Error('invalid requests must never be inserted');}};
test('controlled receiver enforces its body limit even without Content-Length',async()=>{
 const req=new Request('https://fixture.invalid/receive?variant=auto',{method:'POST',headers:{'Content-Type':'multipart/form-data; boundary=test'},body:new Uint8Array(6*1024*1024+1)});
 assert.equal(req.headers.get('content-length'),null);assert.equal((await receive(req,deps)).status,413);
});
test('controlled receiver rejects unbounded field names and field counts',async()=>{
 for(const names of[Array.from({length:41},(_,i)=>'field_'+i),['x'.repeat(81)]]){
  const form=new FormData();for(const name of names)form.set(name,'synthetic');
  const result=await receive(new Request('https://fixture.invalid/receive?variant=auto',{method:'POST',body:form}),deps);assert.equal(result.status,400);
 }
});
