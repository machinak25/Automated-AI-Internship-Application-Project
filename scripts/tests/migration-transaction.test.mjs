import test from'node:test';import assert from'node:assert/strict';import{readFile}from'node:fs/promises';import{migrationBody}from'../production/migration-transaction.mjs';
test('migration verification owns the outer transaction while preserving function bodies',async()=>{
 const sql=await readFile('supabase/migrations/0012_one_click_apply.sql','utf8'),body=migrationBody(sql);
 assert.ok(body.includes('create or replace function public.refund_apply_budget'));
 assert.ok(body.includes('begin\n'));
 assert.equal(body.includes('\ncommit;'),false);
 assert.throws(()=>migrationBody('create table bad(id int);'));
});
