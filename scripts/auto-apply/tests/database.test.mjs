import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createLocalApplyraDb } from '../../e2e/local-db.mjs';
import { A,B } from './support.mjs';

test('0009 isolated PostgreSQL: all tables private, RPCs backend-only, atomic limits/leases, old accounts/data/RLS preserved',async()=>{
  const L=await createLocalApplyraDb();
  try{
    await L.createUser(A,'a@applyra-test.invalid');await L.createUser(B,'b@applyra-test.invalid');
    await L.db.exec(await readFile(new URL('../../../supabase/migrations/0003_internship_discovery.sql',import.meta.url),'utf8'));
    await L.db.query("insert into public.profiles(user_id,full_name)values($1,'Fictional student')",[A]);
    await L.db.exec(`insert into public.internships(provider,board_id,external_id,company,title,opportunity_type,source_url,application_url,last_verified_at,is_approved)
      select 'greenhouse','stripe',i::text,'Stripe','Synthetic preserved internship '||i,'internship','https://job-boards.greenhouse.io/stripe/jobs/'||i,
        'https://job-boards.greenhouse.io/stripe/jobs/'||i,now(),true from generate_series(1,21)i;`);
    await L.db.query("insert into public.saved_internships(user_id,internship_id)select $1,id from public.internships order by id limit 1",[A]);
    await L.db.query("insert into public.resumes(user_id,file_name,storage_path,file_size,mime_type,is_default)values($1,'Fictional.pdf',$2,123,'application/pdf',true)",[A,`${A}/fictional.pdf`]);
    await L.db.query("insert into storage.objects(bucket_id,name)values('resumes',$1)",[`${A}/fictional.pdf`]);
    await L.db.query("insert into public.questionnaire_responses(user_id)values($1)",[A]);
    const preserveTables=['saved_internships','resumes','questionnaire_responses'];
    const preserved=new Map();for(const table of preserveTables)preserved.set(table,(await L.db.query(`select * from public.${table}`)).rows);
    const oldPolicies=(await L.db.query('select schemaname,tablename,policyname,roles,qual,with_check from pg_policies order by 1,2,3')).rows;
    const oldListings=(await L.db.query('select * from public.internships order by id')).rows;
    await L.db.exec(await readFile(new URL('../../../supabase/migrations/0009_private_auto_apply_beta.sql',import.meta.url),'utf8'));
    assert.deepEqual((await L.db.query('select * from public.internships order by id')).rows,oldListings);
    assert.deepEqual((await L.db.query("select schemaname,tablename,policyname,roles,qual,with_check from pg_policies where tablename not like 'auto_apply_beta_%' order by 1,2,3")).rows,oldPolicies);
    assert.equal((await L.db.query('select count(*)::int n from auth.users')).rows[0].n,2);
    assert.equal((await L.db.query('select full_name from public.profiles')).rows[0].full_name,'Fictional student');
    for(const table of preserveTables)assert.deepEqual((await L.db.query(`select * from public.${table}`)).rows,preserved.get(table),`${table} unchanged`);
    assert.equal((await L.db.query('select count(*)::int n from storage.objects')).rows[0].n,1,'private storage metadata preserved');
    const tables=['auto_apply_beta_grants','auto_apply_beta_limits','auto_apply_beta_sessions','auto_apply_beta_leases'];
    for(const table of tables){
      assert.equal((await L.db.query('select relrowsecurity from pg_class where relname=$1',[table])).rows[0].relrowsecurity,true);
      for(const role of ['anon','authenticated']){
        assert.equal((await L.db.query("select has_table_privilege($1,$2,'SELECT') yes",[role,`public.${table}`])).rows[0].yes,false);
        assert.equal((await L.db.query("select has_table_privilege($1,$2,'INSERT') yes",[role,`public.${table}`])).rows[0].yes,false);
      }
      assert.equal((await L.db.query(`select count(*)::int n from public.${table}`)).rows[0].n,0,'installation activates nothing');
    }
    for(const role of ['anon','authenticated'])for(const fn of ['public.reserve_auto_apply_limit(text,integer,integer)','public.claim_auto_apply_browser(uuid,uuid,uuid,integer)']){
      assert.equal((await L.db.query('select has_function_privilege($1,$2,\'EXECUTE\') yes',[role,fn])).rows[0].yes,false);
    }
    await L.asService(async()=>{
      assert.equal((await L.db.query("select public.reserve_auto_apply_limit('test',2,60) yes")).rows[0].yes,true);
      assert.equal((await L.db.query("select public.reserve_auto_apply_limit('test',2,60) yes")).rows[0].yes,true);
      assert.equal((await L.db.query("select public.reserve_auto_apply_limit('test',2,60) yes")).rows[0].yes,false);
      const ids=[];for(const user of [A,A,B])ids.push((await L.db.query("insert into public.auto_apply_beta_sessions(user_id,state)values($1,'{}')returning id",[user])).rows[0].id);
      const claim=async(user,id)=>(await L.db.query('select public.claim_auto_apply_browser($1,$2,$3,60) yes',[user,id,A])).rows[0].yes;
      assert.equal(await claim(A,ids[0]),true);assert.equal(await claim(A,ids[1]),false,'one browser per student');
      assert.equal(await claim(B,ids[0]),false,'cannot lease another student session');assert.equal(await claim(B,ids[2]),true);
    });
    // Actual RLS/ACL denial, not just catalog inspection.
    await assert.rejects(L.asStudent(B,()=>L.db.query('select * from public.auto_apply_beta_sessions')),/permission denied/);
    await assert.rejects(L.asStudent(A,()=>L.db.query("select public.reserve_auto_apply_limit('bypass',999,60)")),/permission denied/);
  }finally{await L.db.close();}
});
