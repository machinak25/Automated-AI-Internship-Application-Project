// Let the runner verify permissions and preservation BEFORE committing the migration.
export function migrationBody(sql) {
  const lines=sql.split('\n'),executable=lines.map((line,i)=>({line:line.trim(),i})).filter(x=>x.line&&!x.line.startsWith('--'));
  const first=executable[0],last=executable.at(-1);
  if(first?.line.toLowerCase()!=='begin;'||last?.line.toLowerCase()!=='commit;')throw Error('Migration must have one explicit outer transaction.');
  lines[first.i]='';lines[last.i]='';return lines.join('\n');
}
