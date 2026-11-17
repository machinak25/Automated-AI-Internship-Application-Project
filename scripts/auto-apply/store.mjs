import { requireThat } from './security.mjs';
// This admin client is restricted in code to the beta control-plane tables/RPCs
// (migrations 0009 + 0010). All student data and private files are loaded with
// the student's JWT, elsewhere. The backend can only READ the allowlist.
export function controlStore(admin) {
  const check = result => { requireThat(!result.error, 'control_store_unavailable', 503); return result.data; };
  return {
    async limit(key, maximum, seconds) {
      return check(await admin.rpc('reserve_auto_apply_limit', { p_key: key, p_limit: maximum, p_seconds: seconds })) === true;
    },
    /** All-or-nothing: no counter moves unless every one is within its limit. */
    async reserve(entries) {
      return check(await admin.rpc('reserve_auto_apply_limits', { p_keys: entries.map(e => e[0]),
        p_limits: entries.map(e => e[1]), p_seconds: entries.map(e => e[2]) })) === true;
    },
    /** 'allowed' | 'email_unverified' | 'not_approved' | 'expired' (decided in the database). */
    async access(userId) {
      const value = check(await admin.rpc('auto_apply_beta_access', { p_user: userId }));
      return typeof value === 'string' ? value : 'not_approved';
    },
    /** Append-only consent record. Throws if it cannot be written (callers fail closed). */
    async record(row) {
      check(await admin.from('auto_apply_consent_records').insert(row));
    },
    async create(userId, state) {
      return check(await admin.from('auto_apply_beta_sessions').insert({ user_id: userId, state }).select('*').single());
    },
    async get(id, userId) {
      const row = check(await admin.from('auto_apply_beta_sessions').select('*').eq('id',id).eq('user_id',userId).maybeSingle());
      requireThat(row && Date.parse(row.expires_at) > Date.now(), 'application_not_found', 404); return row;
    },
    /** Locate only this student's existing lease; never creates a session or browser. */
    async activeSession(userId) {
      const row=check(await admin.from('auto_apply_beta_leases').select('session_id').eq('user_id',userId).maybeSingle());
      return row?.session_id??null;
    },
    async save(row, state) {
      const next = check(await admin.from('auto_apply_beta_sessions').update({ state, revision: row.revision+1, updated_at: new Date().toISOString() })
        .eq('id',row.id).eq('user_id',row.user_id).eq('revision',row.revision).select('*').maybeSingle());
      requireThat(next, 'application_changed_reload', 409); return next;
    },
    async claim(userId, sessionId, workerId, seconds) {
      return check(await admin.rpc('claim_auto_apply_browser', { p_user:userId,p_session:sessionId,p_worker:workerId,p_seconds:seconds })) === true;
    },
    async cloud(userId, sessionId, workerId, cloudId) {
      const row = check(await admin.from('auto_apply_beta_leases').update({ cloud_id:cloudId }).eq('user_id',userId)
        .eq('session_id',sessionId).eq('worker_id',workerId).select('user_id').maybeSingle());
      requireThat(row, 'browser_lease_lost', 409);
    },
    async release(userId, sessionId, workerId) {
      check(await admin.from('auto_apply_beta_leases').delete().eq('user_id',userId).eq('session_id',sessionId).eq('worker_id',workerId));
    },
    async expiredLeases() {
      return check(await admin.from('auto_apply_beta_leases').select('*').lt('expires_at',new Date().toISOString()));
    },
    /** Session ids that currently hold a browser lease (any worker). */
    async leasedSessions() {
      return (check(await admin.from('auto_apply_beta_leases').select('session_id')) ?? []).map(r => r.session_id);
    },
    /** Attempts left in a working state and untouched since `before` (ISO time). */
    async staleSessions(statuses, before) {
      return check(await admin.from('auto_apply_beta_sessions').select('*').in('state->>status', statuses)
        .lt('updated_at', before).limit(50)) ?? [];
    },
    async purge() {
      // Only expired beta-control records and consent records past their retention date.
      // Never existing student data. (Grants are from the retired password gate.)
      const now = new Date().toISOString();
      for (const [table,column] of [['auto_apply_beta_grants','expires_at'],['auto_apply_beta_limits','resets_at'],
        ['auto_apply_beta_sessions','expires_at'],['auto_apply_consent_records','retain_until']]) {
        check(await admin.from(table).delete().lt(column,now));
      }
    },
  };
}
