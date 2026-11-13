import { ImporterError, validateBoard, validateSnapshot } from './common.mjs';
import { fetchGreenhouse } from './greenhouse.mjs';
import { fetchLever } from './lever.mjs';
import { fetchAshby } from './ashby.mjs';

export const importers = { greenhouse: fetchGreenhouse, lever: fetchLever, ashby: fetchAshby };

export async function refreshBoard(board, { write = false, reconcile = false, expectedRemovals = null, client, importer = importers[board.provider] } = {}) {
  validateBoard(board);
  if ((reconcile && (!write || !Number.isSafeInteger(expectedRemovals) || expectedRemovals < 0 || expectedRemovals > 10000)) ||
      (!reconcile && expectedRemovals !== null)) {
    throw new ImporterError('Reconciliation requires --write and an exact nonnegative expected removal count.');
  }
  const startedAt = new Date().toISOString();
  // No writes (including deactivation) occur until the complete source has passed validation.
  const snapshot = await importer(board);
  validateSnapshot(snapshot);
  if (!write) return { dryRun: true, published: snapshot.total, matched: snapshot.rows.length };
  if (!client) throw new ImporterError('Backend database client is required for --write.');
  const args = {
    p_provider: board.provider, p_board_id: board.boardId, p_company: board.company.trim(),
    // Versioned envelope: an old unguarded SQL function rejects this object.
    // Do not fall back to the legacy array payload on failure.
    p_started_at: startedAt, p_listings: {
      version: 2, complete: true, source_total: snapshot.total, rows: snapshot.rows,
      reconcile, expected_removals: expectedRemovals,
    },
  };
  // Migration 0006 separates this manual path from the pipeline: it refuses boards the
  // pipeline manages. Before 0006 exists (PGRST202: function not found, nothing ran),
  // the original 0004 function is the only entry point.
  let { data, error } = await client.rpc('manual_refresh_internship_board', args);
  if (error?.code === 'PGRST202') ({ data, error } = await client.rpc('refresh_internship_board', args));
  // Do not log raw DB errors: they may contain request data or environment details.
  if (error) throw new ImporterError('Database refresh was not confirmed. Check migration 0004 and board safety limits (after 0006, pipeline-managed boards cannot be written manually); inspect board metadata before retrying.');
  // A lost response can follow a committed transaction. Never claim rollback from a transport error.
  for (const field of ['refreshed', 'deactivated', 'would_deactivate']) {
    if (!Number.isSafeInteger(data?.[field]) || data[field] < 0 || data[field] > 10000) {
      throw new ImporterError('Unexpected database response. Outcome is unknown; inspect board metadata before retrying.');
    }
  }
  return { dryRun: false, published: snapshot.total, matched: snapshot.rows.length,
    refreshed: data.refreshed, deactivated: data.deactivated, wouldDeactivate: data.would_deactivate };
}
