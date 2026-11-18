/** Explicit pilot scope. An existing general beta approval must not grant one-click submission. */
export function pilotUsers(raw: string): ReadonlySet<string> {
  const ids = raw.split(',').map(x => x.trim()).filter(Boolean);
  if (ids.some(id => !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))) throw new Error('invalid_apply_user_scope');
  return new Set(ids);
}
