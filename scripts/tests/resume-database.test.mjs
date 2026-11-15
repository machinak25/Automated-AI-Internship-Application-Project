// Entirely isolated PostgreSQL (PGlite); no environment files / Supabase requests.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { draft } from './resume-fixtures.mjs';
import { pdf, docx } from './resume-fixtures.mjs';
import { extractResume } from '../../supabase/functions/resume-prefill/extract.ts';
import { parseWithModel } from '../../supabase/functions/resume-prefill/model.ts';
import { initialChoices, selectedReview } from '../../src/lib/resume-review.ts';
const U = '11111111-1111-4111-8111-111111111111', V = '22222222-2222-4222-8222-222222222222';
const R = '33333333-3333-4333-8333-333333333333';
const file = name => readFile(new URL('../../supabase/migrations/' + name + '.sql', import.meta.url), 'utf8');
test('migration and reviewed prefill: preservation, RLS, consent ledger, quotas, races and deduplication', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; grant usage on schema auth to anon,authenticated,service_role;
    create table auth.users(id uuid primary key,email text);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.user_id',true),'')::uuid$$;
    create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text); alter table storage.objects enable row level security;
    create function storage.foldername(name text) returns text[] language sql immutable as $$select (string_to_array(name,'/'))[1:array_length(string_to_array(name,'/'),1)-1]$$;
    grant usage on schema public,storage to anon,authenticated,service_role;
    alter default privileges in schema public grant all on tables to authenticated,service_role;
    grant select,insert,update,delete on storage.objects to authenticated;
    create table public.profiles(user_id uuid primary key references auth.users(id),full_name text,school text,major text,graduation_year integer,updated_at timestamptz default now());
    alter table public.profiles enable row level security;
    create policy own_profiles on public.profiles to authenticated using(auth.uid()=user_id) with check(auth.uid()=user_id);
    insert into auth.users values('${U}','jordan@example.edu'),('${V}','other@example.edu');
    insert into public.profiles(user_id,full_name,major) values('${U}','Student Entered Name','Economics'),('${V}','Other Student','History');`);
  for (const migration of ['0001_profile_resume_questionnaire','0002_onboarding_universal_questionnaire','0003_internship_discovery','0004_importer_safety','0005_automated_internship_pipeline','0006_pipeline_operations']) await db.exec(await file(migration));
  await db.exec(`insert into public.internships(provider,board_id,external_id,company,title,category,opportunity_type,description,source_url,application_url,last_verified_at,is_approved)
    select 'greenhouse','stripe', 'legacy_'||n,'Stripe','Synthetic Intern','engineering','internship','Legacy preserved','https://example.org/jobs/'||n,'https://example.org/apply/'||n,now(),true from generate_series(1,21)n;
    insert into public.saved_internships(user_id,internship_id) select '${U}',id from public.internships limit 1;
    insert into public.questionnaire_responses(user_id,authorized_to_work_us,requires_sponsorship,programming_languages,declined_questions) values('${U}',true,false,'Student entered skills',array['willing_to_relocate']);
    insert into public.resumes(id,user_id,storage_path,file_name,file_size,mime_type,is_default) values('${R}','${U}','${U}/fixture.pdf','synthetic.pdf',100,'application/pdf',true);
    insert into storage.objects(bucket_id,name) values('resumes','${U}/fixture.pdf'),('resumes','${V}/other.pdf');`);
  const snapshot = async () => ({ users: (await db.query('select * from auth.users order by id')).rows,
    stripe: (await db.query("select * from public.internships where board_id='stripe' order by external_id")).rows,
    bookmarks: (await db.query('select * from public.saved_internships')).rows,
    policies: (await db.query("select tablename,policyname,qual,with_check from pg_policies where tablename not like 'resume_%' order by tablename,policyname")).rows });
  const before = await snapshot();
  const profilesBefore = (await db.query('select * from public.profiles order by user_id')).rows;
  await db.exec(await file('0007_resume_prefill'));
  const as = async (role, uid, fn) => { await db.query("select set_config('test.user_id',$1,false)",[uid ?? '']); await db.exec(`set role ${role}`); try { return await fn(); } finally { await db.exec('reset role'); } };
  const claim = async (id=randomUUID(), hash='a'.repeat(64)) => (await as('service_role',null,()=>db.query('select public.claim_resume_parse($1,$2,$3,$4,$5,$6) r',[id,U,R,`${U}/fixture.pdf`,hash,'synthetic-test-model']))).rows[0].r;
  const ready = async (id, d=draft()) => db.query("update public.resume_parse_jobs set status='ready',draft=$2::jsonb where id=$1",[id,JSON.stringify(d)]);
  const apply = (uid,id,fields=[],entries=[]) => as('authenticated',uid,()=>db.query('select public.apply_resume_prefill($1,$2::jsonb,$3::jsonb) r',[id,JSON.stringify(fields),JSON.stringify(entries)]));
  let job;
  await t.test('installation adds private tables without changing users, profiles, Stripe, bookmarks or old policies', async () => {
    assert.deepEqual(await snapshot(), before);
    const after=(await db.query('select * from public.profiles order by user_id')).rows.map(({contact_email,...r})=>{ assert.equal(contact_email,null);return r; });
    assert.deepEqual(after, profilesBefore);
    assert.equal((await db.query("select count(*)::int n from pg_class where relname in ('resume_parse_jobs','resume_answer_sources','resume_entry_links') and relrowsecurity")).rows[0].n,3);
  });
  await t.test('owner-only record and storage policies and backend-only claims', async () => {
    job=(await claim()).job;
    assert.equal((await as('authenticated',V,()=>db.query('select * from public.resume_parse_jobs'))).rows.length,0);
    assert.equal((await as('authenticated',U,()=>db.query('select * from public.resume_parse_jobs'))).rows.length,1);
    assert.equal((await as('authenticated',U,()=>db.query('select name from storage.objects'))).rows[0].name,`${U}/fixture.pdf`);
    await assert.rejects(as('authenticated',V,()=>db.query("insert into storage.objects(bucket_id,name) values('resumes',$1)",[`${U}/stolen.pdf`])),/row-level security/);
    await assert.rejects(as('anon',null,()=>db.query('select * from public.resume_parse_jobs')),/permission denied/);
    await assert.rejects(as('authenticated',U,()=>db.query('delete from public.resume_parse_jobs')),/permission denied/);
    await assert.rejects(as('authenticated',U,()=>db.query('select * from public.resume_entry_links')),/permission denied/);
    for (const table of ['resume_parse_jobs','resume_answer_sources','resume_entry_links']) {
      await assert.rejects(as('anon',null,()=>db.query(`select * from public.${table}`)),/permission denied/);
      await assert.rejects(as('authenticated',U,()=>db.query(`update public.${table} set user_id=$1`,[V])),/permission denied/);
    }
    await assert.rejects(as('authenticated',U,()=>db.query('select public.claim_resume_parse($1,$2,$3,$4,$5,$6)',[randomUUID(),U,R,`${U}/fixture.pdf`,'b'.repeat(64),'model'])),/permission denied/);
    await ready(job.id);
    await assert.rejects(apply(V,job.id),/suggestions_unavailable/);
  });
  await t.test('existing answers need explicit approval and failed transactions do not partially save', async () => {
    const fields=[{key:'profile.school',value:'Example University',expected:null,replace:false},
      {key:'questionnaire.programming_languages',value:'Python, SQL, JavaScript',expected:'Student entered skills',replace:false}];
    await assert.rejects(apply(U,job.id,fields),/replacement_not_approved/);
    assert.equal((await db.query('select school from public.profiles where user_id=$1',[U])).rows[0].school,null);
    assert.equal((await db.query('select count(*)::int n from public.resume_answer_sources')).rows[0].n,0);
    await assert.rejects(apply(U,job.id,[{key:'questionnaire.requires_sponsorship',value:'true',expected:false,replace:true}]),/invalid_review/);
    await assert.rejects(apply(U,job.id,[{key:'profile.major',value:'Computer Science',expected:'Old value',replace:true}]),/answer_changed/);
  });
  const entries=draft().entries.map((e,source_index)=>({source_index,entry_type:e.entry_type,fields:Object.fromEntries(e.fields.map(f=>[f.key,f.value]))}));
  await t.test('reviewed save synchronizes shared profile/skills, keeps multiple overlapping jobs, preserves prior answers', async () => {
    const result=(await apply(U,job.id,[{key:'profile.school',value:'Example University',expected:null,replace:false},
      {key:'questionnaire.programming_languages',value:'Python, SQL, JavaScript',expected:'Student entered skills',replace:true}],entries)).rows[0].r;
    assert.equal(result.added,5); assert.equal(result.fields,2);
    const q=(await db.query('select * from public.questionnaire_responses where user_id=$1',[U])).rows[0];
    assert.equal(q.authorized_to_work_us,true); assert.equal(q.requires_sponsorship,false); assert.deepEqual(q.declined_questions,['willing_to_relocate']); assert.equal(q.earliest_start_date,null);
    const p=(await db.query('select * from public.profiles where user_id=$1',[U])).rows[0]; assert.equal(p.full_name,'Student Entered Name'); assert.equal(p.major,'Economics');
    const work=(await db.query("select title,start_year,is_current from public.profile_entries where entry_type in ('work','internship') order by title")).rows;
    assert.deepEqual(work.map(e=>e.start_year),[2025,2024]); assert.equal(work[0].is_current,true);
    assert.deepEqual(await snapshot(),before);
  });
  await t.test('same-job retry and reupload cannot duplicate entries or overwrite manually edited experience', async () => {
    assert.equal((await apply(U,job.id,[],entries)).rows[0].r.alreadyApplied,true);
    await db.exec("update public.resume_parse_jobs set created_at=created_at-interval '1 hour'");
    await db.exec("update public.profile_entries set title='Student edited title',description='Preserve this edit' where entry_type='work'");
    const next=(await claim(randomUUID(),'b'.repeat(64))).job; await ready(next.id);
    const result=(await apply(U,next.id,[],entries)).rows[0].r; assert.equal(result.added,0); assert.equal(result.skipped,5);
    assert.equal((await db.query('select count(*)::int n from public.profile_entries')).rows[0].n,5);
    assert.equal((await db.query("select description from public.profile_entries where entry_type='work'")).rows[0].description,'Preserve this edit');
    job=next;
  });
  await t.test('replaced/deleted resume rejects stale review and deleting files does not reset paid-call quota', async () => {
    await db.exec("update public.resume_parse_jobs set created_at=created_at-interval '1 hour'");
    const next=(await claim(randomUUID(),'c'.repeat(64))).job; await ready(next.id);
    await db.query('update public.resumes set storage_path=$2 where id=$1',[R,`${U}/replacement.pdf`]);
    await assert.rejects(apply(U,next.id,[],entries),/resume_replaced/);
    await db.query('delete from public.resumes where id=$1',[R]);
    assert.equal((await db.query('select count(*)::int n from public.resume_parse_jobs')).rows[0].n,3);
    assert.ok((await db.query('select resume_id from public.resume_parse_jobs')).rows.every(j=>j.resume_id===null));
  });
  await t.test('paid-call quota survives deletion and concurrent claims cannot both start', async () => {
    await db.query("insert into public.resumes(id,user_id,storage_path,file_name,file_size,mime_type) values($1,$2,$3,'synthetic.pdf',100,'application/pdf')",[R,U,`${U}/fixture.pdf`]);
    await assert.rejects(claim(randomUUID(),'d'.repeat(64)),/parse_limit/);
    await db.exec("update public.resume_parse_jobs set created_at=created_at-interval '2 days'");
    const results=await Promise.allSettled([claim(randomUUID(),'e'.repeat(64)),claim(randomUUID(),'f'.repeat(64))]);
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
    assert.equal(results.filter(r=>r.status==='rejected').length,1);
    await as('authenticated',V,async()=>assert.equal((await db.query('select * from public.resume_answer_sources')).rows.length,0));
    assert.deepEqual(await snapshot(),before);
  });
  await t.test('end to end: actual PDF then DOCX extraction → structured parsing → review → SQL save, with no second-run duplicates', async () => {
    await db.exec("update public.resume_parse_jobs set status='failed' where status='processing'; update public.resume_parse_jobs set created_at=now()-interval '2 days'");
    const inputs=[[pdf(),'application/pdf'],[docx(),'application/vnd.openxmlformats-officedocument.wordprocessingml.document']];
    for (let i=0;i<inputs.length;i++) {
      const [bytes,mime]=inputs[i], text=await extractResume(bytes,mime);
      // External AI is mocked here; extraction, grounding, review and PostgreSQL are real.
      const parsed=await parseWithModel(text,'fixture-not-a-key',async()=>Response.json({model:'gpt-6-luna',status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(draft())}]}]}));
      const job=(await claim(randomUUID(),String(8+i).repeat(64))).job;
      await ready(job.id,parsed);
      const context={profile:(await db.query('select * from public.profiles where user_id=$1',[U])).rows[0],questionnaire:(await db.query('select * from public.questionnaire_responses where user_id=$1',[U])).rows[0]};
      const choices=initialChoices(parsed,context),review=selectedReview(choices.fields,choices.entries);
      const result=(await apply(U,job.id,review.fields,review.entries)).rows[0].r;
      assert.equal(result.added,0);assert.equal(result.skipped,5);
      assert.equal((await db.query('select count(*)::int n from public.profile_entries')).rows[0].n,5);
      await db.query("update public.resume_parse_jobs set created_at=created_at-interval '1 hour' where id=$1",[job.id]);
      assert.deepEqual(await snapshot(),before);
    }
    const profile=(await db.query('select * from public.profiles where user_id=$1',[U])).rows[0];
    assert.equal(profile.contact_email,'jordan@example.edu');assert.equal(profile.full_name,'Student Entered Name');assert.equal(profile.major,'Economics');
    assert.equal((await db.query("select source from public.resume_answer_sources where field_key='profile.contact_email' and user_id=$1",[U])).rows[0].source,'ai_reviewed');
    const other=(await db.query('select * from public.profiles where user_id=$1',[V])).rows[0];
    const {contact_email,...preserved}=other;assert.equal(contact_email,null);assert.deepEqual(preserved,profilesBefore.find(p=>p.user_id===V));
  });
});
