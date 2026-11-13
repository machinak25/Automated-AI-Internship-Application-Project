import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ImporterError, PROVIDERS, safeErrorMessage, validateBoard } from './common.mjs';
import { createBackendClient } from './backend.mjs';
import { refreshBoard } from './runner.mjs';

export async function main({ args = process.argv.slice(2), env = process.env,
  loadConfig = async path => JSON.parse(await readFile(resolve(path), 'utf8')),
  createClient = createBackendClient, runBoard = refreshBoard,
  log = console.log, logError = console.error } = {}) {
  const options = { config: 'config/internship-boards.json', write: false, reconcile: false, expectedRemovals: null };
  let exitCode = 0;
  try {
    for (let i = 0; i < args.length; i++) {
      const flag = args[i];
      if (flag === '--help') {
        log('Usage: npm run internships:import -- [--provider greenhouse|lever|ashby] [--board ID] [--config FILE] [--write] [--reconcile --expected-removals N]\nDefault: dry run. --write is upsert-only. Reconciliation also requires --provider and --board. Empty snapshots are always rejected. No migrations or approvals are performed.');
        return 0;
      }
      if (flag === '--write') options.write = true;
      else if (flag === '--reconcile') options.reconcile = true;
      else if (flag === '--expected-removals' && /^\d+$/.test(args[i + 1] || '')) options.expectedRemovals = Number(args[++i]);
      else if (['--provider', '--board', '--config'].includes(flag) && args[i + 1] && !args[i + 1].startsWith('--')) {
        options[flag.slice(2)] = args[++i];
      } else throw new ImporterError('Unknown or incomplete argument. Use --help.');
    }
    if (options.provider && !PROVIDERS.includes(options.provider)) throw new ImporterError('Unknown provider.');
    if (options.reconcile && (!options.write || !options.provider || !options.board ||
        !Number.isSafeInteger(options.expectedRemovals) || options.expectedRemovals < 0 || options.expectedRemovals > 10000)) {
      throw new ImporterError('Reconciliation needs --write, --provider, --board, and --expected-removals N for one reviewed board.');
    }
    if (!options.reconcile && options.expectedRemovals !== null) throw new ImporterError('--expected-removals requires --reconcile.');
    const config = await loadConfig(options.config);
    if (!Array.isArray(config.boards)) throw new ImporterError('Config must contain a boards array.');
    const boards = config.boards.filter(board => board.enabled === true &&
      (!options.provider || board.provider === options.provider) && (!options.board || board.boardId === options.board));
    if (!boards.length) throw new ImporterError('No enabled matching boards. Configure config/internship-boards.json first.');
    const seen = new Set();
    for (const board of boards) {
      validateBoard(board);
      const key = `${board.provider}:${board.boardId}`;
      if (seen.has(key)) throw new ImporterError('Duplicate board in configuration.');
      seen.add(key);
    }
    let client;
    if (options.write) {
      // npm loads ONLY the repository-root .env.importers.local (or CI environment).
      // Node's existing environment variables take precedence over that file.
      // Never read .env.local or the similarly named file inside supabase/.
      client = await createClient(env);
    }
    for (const board of boards) {
      try {
        const result = await runBoard(board, { write: options.write, reconcile: options.reconcile, expectedRemovals: options.expectedRemovals, client });
        // Whitelist diagnostic fields; never spread a raw source/SDK response into a log.
        log(JSON.stringify({ provider: board.provider, boardId: board.boardId,
          dryRun: result.dryRun, published: result.published, matched: result.matched,
          refreshed: result.refreshed, deactivated: result.deactivated, wouldDeactivate: result.wouldDeactivate }));
      } catch (error) {
        logError(`${board.provider}/${board.boardId}: ${safeErrorMessage(error)}`);
        exitCode = 1;
      }
    }
  } catch (error) {
    logError(error instanceof SyntaxError ? 'Invalid board configuration JSON.' : safeErrorMessage(error));
    exitCode = 1;
  }
  return exitCode;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = await main();
}
