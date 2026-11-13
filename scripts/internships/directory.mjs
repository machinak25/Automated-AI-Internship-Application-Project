// LastRound AI's directory is CC BY 4.0; this license covers directory facts,
// not an automatic license to republish the employers' job descriptions.
import { parseCsv } from './discovery.mjs';
import { ImporterError, PROVIDERS } from './common.mjs';
import { SLUG } from './source-policy.mjs';

export const DIRECTORY_ATTRIBUTION={
  creator:'LastRound AI',
  title:'ATS Company Directory: 9,935 Companies',
  repository:'https://github.com/fyrosofttech/lastroundai-hiring-data/tree/main/ats-directory',
  study:'https://lastroundai.com/blog/salary-transparency-study-2026',
  license:'CC-BY-4.0',licenseUrl:'https://creativecommons.org/licenses/by/4.0/',
  changes:'Selected a 50-company pilot, normalized field names and board URLs, and added live API verification metadata. No endorsement implied.',
};

export function hostedBoardUrl(provider,id) {
  if(!PROVIDERS.includes(provider)||! /^[A-Za-z0-9_.-]{1,120}$/.test(id||''))throw new ImporterError('Invalid directory board identifier.');
  return `https://${{greenhouse:'job-boards.greenhouse.io',lever:'jobs.lever.co',ashby:'jobs.ashbyhq.com'}[provider]}/${encodeURIComponent(id)}`;
}

export function directoryRows(text) {
  const rows=parseCsv(text.replace(/^\uFEFF/,''),{requiredHeaders:['ats_vendor','company_name','board_slug','last_crawled']});
  const seen=new Set();
  return rows.map(row=>{
    const provider=row.ats_vendor;const boardId=row.board_slug;
    if(!PROVIDERS.includes(provider)||! /^[A-Za-z0-9_.-]{1,120}$/.test(boardId||'')||typeof row.company_name!=='string'||!row.company_name.trim()||
      row.company_name.length>300||!/^\d{4}-\d{2}-\d{2}$/.test(row.last_crawled)||!Number.isFinite(Date.parse(row.last_crawled)))throw new ImporterError('Malformed directory row; pilot cancelled.');
    const key=`${provider}:${boardId}`;
    if(seen.has(key))throw new ImporterError('Duplicate directory board identity; review source.');seen.add(key);
    return {provider,boardId,company:row.company_name.trim(),region:'global',careerUrl:hostedBoardUrl(provider,boardId),lastCrawled:row.last_crawled,compatibleWithCurrentImporter:SLUG.test(boardId)};
  });
}

export function selectedBoards(rows,selection) {
  if(selection?.version!==1||!Array.isArray(selection.boards)||selection.boards.length!==50)throw new ImporterError('Pilot selection must contain exactly 50 boards.');
  const lookup=new Map(rows.map(row=>[`${row.provider}:${row.boardId}`,row]));const companies=new Set();const boards=new Set();
  const result=selection.boards.map(choice=>{
    const key=`${choice.provider}:${choice.boardId}`;const row=lookup.get(key);
    if(!row)throw new ImporterError('A selected board does not exist in the pinned directory; no guessed identifiers are allowed.');
    if(!row.compatibleWithCurrentImporter)throw new ImporterError('Selected board contains characters not supported by existing importer/SQL safeguards. Choose a compatible source-listed board.');
    const company=row.company.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
    const canonicalKey=`${row.provider}:${row.boardId.toLowerCase()}`;
    if(company==='stripe'||boards.has(canonicalKey)||companies.has(company))throw new ImporterError('Selection duplicates a board/company or includes the existing Stripe board.');
    if(choice.company && choice.company!==row.company)throw new ImporterError('Selected company name differs from the source.');
    companies.add(company);boards.add(canonicalKey);return {...row,status:'pending'};
  });
  for(const provider of PROVIDERS)if(!result.some(row=>row.provider===provider))throw new ImporterError('Pilot must cover all three providers.');
  return result;
}

const comparable=value=>String(value??'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');

/**
 * Mapping only; no approvals, enabled flags or listing-content rights are inherited.
 * An allowlist entry may carry a `displayName` confirmed by the provider. It can
 * only correct case, spacing or punctuation of the directory's own name.
 */
export function directoryFeedRows(text,allowlist) {
  if(!Array.isArray(allowlist)||!allowlist.length||allowlist.length>1000)throw new ImporterError('Directory discovery needs a reviewed allowlist of 1–1000 board identities.');
  const entries=new Map(allowlist.map(b=>[`${b.provider}:${b.boardId}`,b]));
  if(entries.size!==allowlist.length)throw new ImporterError('Duplicate directory allowlist entry.');
  const selected=directoryRows(text).filter(row=>entries.has(`${row.provider}:${row.boardId}`));
  if(selected.length!==entries.size)throw new ImporterError('Directory allowlist contains an identifier missing from the source.');
  return selected.map(({provider,boardId,company,careerUrl,region})=>{
    const shown=entries.get(`${provider}:${boardId}`).displayName;
    if(shown!==undefined&&(typeof shown!=='string'||!shown.trim()||shown.length>300||comparable(shown)!==comparable(company)))
      throw new ImporterError('A directory display name may only change capitalization, spacing or punctuation.');
    return {provider,boardId,company:shown?shown.trim():company,careerUrl,region};
  });
}
