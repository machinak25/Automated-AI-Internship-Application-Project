// Edge entry for the controlled test form receiver (see handler.ts). Public by design: it accepts only the test
// form's fields and keeps receipt hashes plus filename/size metadata. Global limits bound anonymous test traffic.
import { createClient } from '@supabase/supabase-js';
import { receive, verifyRecaptcha } from './handler.ts';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const origins = (Deno.env.get('APPLY_TEST_RETURN_ORIGINS') ?? 'https://aplyvio.com').split(',').map(s => s.trim()).filter(s => /^https:\/\/[a-z0-9.-]+$/.test(s));

Deno.serve(async req => {
  if(req.method==='POST'){
    const limit=await admin.rpc('reserve_auto_apply_limits',{p_keys:['apply_test_receiver:global'],p_limits:[20],p_seconds:[60]});
    if(limit.error||limit.data!==true)return new Response('Test receiver rate limit reached',{status:429,headers:{'Cache-Control':'no-store'}});
  }
  return receive(req, {
  allowedReturnOrigins: origins.length ? origins : ['https://aplyvio.com'],
  verifyCaptcha: token => verifyRecaptcha(token),
  async insert(receipt) {
    const { data, error } = await admin.from('apply_test_receipts').insert(receipt).select('id').single();
    if (error || !data) throw new Error('receipt_not_saved');
    return data.id as string;
  },
}).catch(() => new Response('The test server could not record this submission.', { status: 500, headers: { 'Content-Type': 'text/plain' } }));
});
