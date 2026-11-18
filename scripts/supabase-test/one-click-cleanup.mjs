// Only this script's recent synthetic TEST runs. Never older runs, unrelated students or MAIN.
export async function finishTestRuns({db,userId,since,call,cloud}) {
  if(!userId||!Number.isFinite(Date.parse(since))||Date.now()-Date.parse(since)>3600000)throw Error('invalid_test_cleanup_scope');
  const rows=await db.q(`select r.id,r.status,w.cloud_id from public.application_runs r join public.application_run_workers w on w.run_id=r.id where r.user_id=$1 and r.created_at >= $2`,[userId,since]);
  let failed=false;
  for(const row of rows){
    if(!['submitted','failed','submission_uncertain','cancelled'].includes(row.status))await call(`/runs/${row.id}/cancel`,{}).catch(()=>{failed=true;});
    if(row.cloud_id&&row.cloud_id!=='pending'){
      let stopped=false;
      for(let i=0;i<3&&!stopped;i++)try{await cloud.api('PATCH',`/browsers/${encodeURIComponent(row.cloud_id)}`,{action:'stop'});const s=await cloud.api('GET',`/browsers/${encodeURIComponent(row.cloud_id)}`);stopped=s.status==='stopped';}catch{}
      if(!stopped)failed=true;
    }
  }
  const account=await cloud.balance();return{runsInScope:rows.length,activeBrowsers:account.activeSessionCount,passed:!failed&&account.activeSessionCount===0};
}
