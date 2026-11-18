// Receiver for Aplyvio's controlled test form (public/apply-test.html). It accepts a real multipart submission,
// checks it like an employer would (required fields, a real PDF/DOCX résumé, the declaration, and for the CAPTCHA
// variant a server-side reCAPTCHA verification), and keeps a receipt: hashes, the filename, field names and sizes.
// No answer values or résumé contents are stored. A filename can itself contain identifying information.
import { createHash } from 'node:crypto';

export type Receipt = { variant: string; resume_sha256: string; resume_name: string; resume_bytes: number; fields_present: string[];
  answers_sha256: string; captcha_verified: boolean };
export type ReceiverDeps = {
  insert(receipt: Receipt): Promise<string>;
  allowedReturnOrigins: string[];
  verifyCaptcha(token: string): Promise<boolean>;
};

const REQUIRED = ['first_name', 'last_name', 'email', 'phone', 'city', 'school', 'degree', 'graduation_year', 'work_authorized', 'sponsorship'];
const text = (status: number, body: string) => new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });

export async function receive(req: Request, deps: ReceiverDeps): Promise<Response> {
  if (req.method !== 'POST') return text(405, 'Method not allowed');
  const url = new URL(req.url);
  const variant = url.searchParams.get('variant') ?? '';
  if (!['auto', 'captcha', 'question'].includes(variant)) return text(400, 'Unknown test variant');
  if (!/^multipart\/form-data/i.test(req.headers.get('content-type') ?? '')) return text(415, 'Expected a form submission');
  if (Number(req.headers.get('content-length') ?? 0) > 6 * 1024 * 1024) return text(413, 'Submission too large');
  let form: FormData;
  try {
    const reader=req.body?.getReader();if(!reader)return text(400,'Unreadable form');
    const chunks:Uint8Array[]=[];let size=0;
    for(;;){const {value,done}=await reader.read();if(done)break;size+=value.length;
      if(size>6*1024*1024){await reader.cancel();return text(413,'Submission too large');}chunks.push(value);}
    const bytes=new Uint8Array(size);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length;}
    form=await new Request(req.url,{method:'POST',headers:req.headers,body:bytes}).formData();
  } catch { return text(400, 'Unreadable form'); }
  const names=[...form.keys()];
  if(names.length>40||names.some(k=>k.length>80))return text(400,'Too many fields or invalid field names');
  const value = (k: string) => { const v = form.get(k); return typeof v === 'string' ? v.trim() : ''; };
  const missing = [...REQUIRED, ...(variant === 'question' ? ['project'] : [])].filter(k => !value(k));
  if (value('certify') !== 'yes') missing.push('certify');
  const file = form.get('resume');
  if (!file || typeof file === 'string' || !file.size) missing.push('resume');
  if (missing.length) return text(422, `Application incomplete. Missing: ${missing.join(', ')}`);
  const resume = file as File;
  if (resume.size > 5 * 1024 * 1024) return text(413, 'Résumé too large');
  const bytes = new Uint8Array(await resume.arrayBuffer());
  const isPdf = bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
  if (!(isPdf && /\.pdf$/i.test(resume.name)) && !(isZip && /\.docx$/i.test(resume.name))) return text(422, 'The résumé must be a PDF or DOCX file');
  let captcha = false;
  if (variant === 'captcha') {
    const token = value('g-recaptcha-response');
    captcha = Boolean(token) && await deps.verifyCaptcha(token).catch(() => false);
    if (!captcha) return text(422, 'Verification failed: complete the CAPTCHA');
  }
  const fields = [...new Set([...form.keys()])].filter(k => k !== 'resume' && k !== 'g-recaptcha-response' && k !== 'return_origin').sort();
  const answers = JSON.stringify(fields.map(k => [k, value(k)]));
  const id = await deps.insert({
    variant, resume_sha256: createHash('sha256').update(bytes).digest('hex'), resume_name: resume.name.slice(0, 300), resume_bytes: bytes.length,
    fields_present: fields.slice(0, 40), answers_sha256: createHash('sha256').update(answers).digest('hex'), captcha_verified: captcha,
  });
  bytes.fill(0);
  const origin = deps.allowedReturnOrigins.includes(value('return_origin')) ? value('return_origin') : deps.allowedReturnOrigins[0];
  return new Response(null, { status: 303, headers: { Location: `${origin}/apply-test/thanks?receipt=${id}`, 'Cache-Control': 'no-store' } });
}

/** Google's documented test secret for its always-passing test site key (used by the CAPTCHA variant only). */
export const RECAPTCHA_TEST_SECRET = '6LeIxAcTAAAAAGG-vFI1TnRWxMZNFuojJ4WifJWe';
export async function verifyRecaptcha(token: string, fetcher: typeof fetch = fetch) {
  const res = await fetcher('https://www.google.com/recaptcha/api/siteverify', { method: 'POST',
    body: new URLSearchParams({ secret: RECAPTCHA_TEST_SECRET, response: token }), signal: AbortSignal.timeout(10_000) });
  const json = await res.json().catch(() => ({}));
  return json?.success === true;
}
