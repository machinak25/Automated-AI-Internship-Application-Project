import test from 'node:test';
import assert from 'node:assert/strict';
import {writeFileSync,unlinkSync}from'node:fs';
import{publicBuildSettings}from'../production/build-isolation.mjs';

test('builder refuses the production connection file before any read and rejects secrets/wrong projects',async()=>{
 await assert.rejects(publicBuildSettings('.env.local','main'),/must not be read/);
 const file=`.env.build-guard-${process.pid}.local`;
 try{
  writeFileSync(file,'NEXT_PUBLIC_SUPABASE_URL=https://fuhcepacsnnqfovlhkof.supabase.co\nNEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_synthetic\nPRIVATE_KEY=not-a-real-secret\n',{flag:'wx',mode:0o600});
  await assert.rejects(publicBuildSettings(file,'test'),/public settings only/);
  writeFileSync(file,'NEXT_PUBLIC_SUPABASE_URL=https://fuhcepacsnnqfovlhkof.supabase.co\nNEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_synthetic\n');
  await assert.rejects(publicBuildSettings(file,'main'),/selected project/);
  assert.equal((await publicBuildSettings(file,'test')).NEXT_PUBLIC_SUPABASE_URL,'https://fuhcepacsnnqfovlhkof.supabase.co');
 }finally{unlinkSync(file);}
});
