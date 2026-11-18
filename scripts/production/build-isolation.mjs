// Read an explicitly separate PUBLIC build file and stage source without any env files.
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, join, resolve, relative } from 'node:path';
import { execFileSync } from 'node:child_process';
import { readEnvFile, PRODUCTION_REF, TEST_REF, refOf } from '../supabase-test/test-db.mjs';

export async function publicBuildSettings(file, target) {
  if (basename(file) === '.env.local') throw Error('The production connection file must not be read by this builder.');
  execFileSync('git',['check-ignore','-q','--',file],{stdio:'ignore'});
  const settings=await readEnvFile(file);
  if (!settings || Object.keys(settings).some(k=>!k.startsWith('NEXT_PUBLIC_'))) throw Error('Use a separate Git-ignored file containing public settings only.');
  const ref=target==='test'?TEST_REF:PRODUCTION_REF;
  if(refOf(settings.NEXT_PUBLIC_SUPABASE_URL)!==ref)throw Error('Public settings do not match the selected project.');
  const key=settings.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY??'';
  let valid=key.startsWith('sb_publishable_');
  if(!valid){try{const c=JSON.parse(Buffer.from(key.split('.')[1],'base64url'));valid=c.role==='anon'&&c.ref===ref;}catch{}}
  if(!valid)throw Error('A publishable/anon key is required.');
  return{NEXT_PUBLIC_SUPABASE_URL:settings.NEXT_PUBLIC_SUPABASE_URL,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:key};
}
export function stageBuild() {
  const root=process.cwd(),stage=mkdtempSync(join(root,'.aplyvio-build-stage-'));
  const filter=src=>!basename(src).startsWith('.env')&&!['.temp','.git','.firebase'].includes(basename(src));
  try{
    for(const path of ['src','public','supabase','scripts','package.json','package-lock.json','tsconfig.json','next.config.ts','next-env.d.ts','eslint.config.mjs'])
      if(existsSync(join(root,path)))cpSync(join(root,path),join(stage,path),{recursive:true,filter});
    symlinkSync(join(root,'node_modules'),join(stage,'node_modules'),'dir');
    const config=readFileSync(join(stage,'next.config.ts'),'utf8');
    writeFileSync(join(stage,'next.config.ts'),config.replace('export default nextConfig;',`export default { ...nextConfig, turbopack: { ...nextConfig.turbopack, root: ${JSON.stringify(root)} } };`));
    return{stage,pinFixture(ref){
      const file=join(stage,'public/apply-test.html');if(!existsSync(file))return;
      const text=readFileSync(file,'utf8'),pattern=/var ref = params\.get\('env'\) === 'test' \? '[a-z0-9]+' : '[a-z0-9]+';/;
      if(!pattern.test(text))throw Error('Controlled fixture routing changed; review its project pin before building.');
      writeFileSync(file,text.replace(pattern,`var ref = ${JSON.stringify(ref)};`));
    },copyOutput(dir){
      const source=join(stage,dir),dest=resolve(root,dir);
      if(!existsSync(join(source,'index.html')))throw Error('Static export missing from staged output.');
      // Only generated output is replaced, after a successful build and export check.
      rmSync(dest,{recursive:true,force:true});cpSync(source,dest,{recursive:true});
      if(relative(root,dest).startsWith('..'))throw Error('Invalid output path.');
    },close(){rmSync(stage,{recursive:true,force:true});}};
  }catch(error){rmSync(stage,{recursive:true,force:true});throw error;}
}
