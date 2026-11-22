// TEST-ONLY paid check of the deployed voice-onboarding function with REAL synthesized speech (macOS `say`).
// Signs in as the synthetic TEST student, sends a canonical 16kHz mono PCM WAV, and reports actual transcript,
// interpreted answer, latency and token cost. Small, bounded, explicitly authorized. Refuses any non-TEST project.
import { createClient } from '@supabase/supabase-js';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { readEnvFile, TEST_REF } from './test-db.mjs';

const pub = await readEnvFile('.env.frontend-test.local');
const cred = await readEnvFile('.env.supabase-test-synthetic.local');
if (!pub.NEXT_PUBLIC_SUPABASE_URL?.includes(TEST_REF)) { console.error('Refusing: not the TEST project.'); process.exit(1); }
const B = `${pub.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/voice-onboarding`;

// Build the exact canonical WAV the server validator requires (RIFF/WAVE/fmt@12/data@36, mono 16k 16-bit PCM).
function canonicalWav(spoken) {
  const tmp = '/tmp/aplyvio-voice'; const aiff = `${tmp}.aiff`, wav = `${tmp}.raw.wav`;
  execFileSync('say', ['-o', aiff, spoken]);
  execFileSync('afconvert', ['-f', 'WAVE', '-d', 'LEI16@16000', '-c', '1', aiff, wav]);
  const buf = readFileSync(wav);
  // Find the 'data' subchunk payload (afconvert may add padding chunks before it).
  let i = 12; let pcm = null;
  while (i + 8 <= buf.length) { const id = buf.toString('latin1', i, i + 4); const size = buf.readUInt32LE(i + 4);
    if (id === 'data') { pcm = buf.subarray(i + 8, i + 8 + size); break; } i += 8 + size + (size & 1); }
  rmSync(aiff, { force: true }); rmSync(wav, { force: true });
  if (!pcm) throw new Error('no PCM data');
  if (pcm.length % 2) pcm = pcm.subarray(0, pcm.length - 1);
  const out = Buffer.alloc(44 + pcm.length);
  out.write('RIFF', 0); out.writeUInt32LE(out.length - 8, 4); out.write('WAVE', 8); out.write('fmt ', 12);
  out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22); out.writeUInt32LE(16000, 24);
  out.writeUInt32LE(32000, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34); out.write('data', 36);
  out.writeUInt32LE(pcm.length, 40); pcm.copy(out, 44);
  return out;
}

const sb = createClient(pub.NEXT_PUBLIC_SUPABASE_URL, pub.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
const { data: a, error } = await sb.auth.signInWithPassword({ email: cred.TEST_SYNTHETIC_STUDENT_EMAIL, password: cred.TEST_SYNTHETIC_STUDENT_PASSWORD });
if (error) { console.error('TEST sign-in failed'); process.exit(1); }

const cases = [
  { question: 'full_name', say: 'My name is Jordan Rivera.' },
  { question: 'school', say: 'I attend the University of California, Irvine.' },
  { question: 'graduation_year', say: 'I expect to graduate in twenty twenty-eight.' },
];
let totalSeconds = 0;
for (const c of cases) {
  const wav = canonicalWav(c.say); totalSeconds += (wav.length - 44) / 32000;
  const form = new FormData();
  form.set('audio', new Blob([wav], { type: 'audio/wav' }), 'onboarding.wav');
  form.set('consent', 'voice-onboarding-v1'); form.set('question', c.question);
  const t0 = Date.now();
  const res = await fetch(B, { method: 'POST', headers: { Authorization: `Bearer ${a.session.access_token}`, Origin: 'http://localhost:3100' }, body: form });
  const ms = Date.now() - t0; const body = await res.json().catch(() => ({}));
  const sug = (body.suggestions ?? []).map(s => `${s.field}="${s.value}"`).join(', ') || '(none)';
  console.log(`\nQ ${c.question}  | spoke: "${c.say}"  [${((wav.length - 44) / 32000).toFixed(1)}s audio]`);
  console.log(`  HTTP ${res.status} in ${ms} ms`);
  console.log(`  transcript: ${JSON.stringify(body.transcript ?? body.error ?? body)}`);
  console.log(`  interpreted: ${sug}`);
}
console.log(`\nTotal audio processed: ${totalSeconds.toFixed(1)}s. gpt-4o-mini-transcribe list price ~$0.003/min → ~$${(totalSeconds / 60 * 0.003).toFixed(5)} transcription; plus 3 small gpt-6-luna structured calls (~1-2k input tokens each).`);
