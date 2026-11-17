// TEST ADAPTER: a minimal supabase-js-shaped client over the local PGlite database, acting as one student.
// Table reads run as that student (RLS applies). Storage downloads first ask the database whether the
// student may read storage.objects (the real policy from migration 0001); bytes come from an in-memory map.
// Stands in for a real Supabase client created with the student's JWT; not used against real Supabase.
export function localSupabaseClient(L, userId, files) {
  return {
    from(table) {
      if (table !== 'resumes') throw new Error(`local adapter: unsupported table ${table}`);
      return {
        select(columns) {
          if (!/^[a-z_, ]+$/.test(columns)) throw new Error('local adapter: invalid column list');
          const query = {
            order() { return query; },
            then(resolve, reject) {
              return L.asStudent(userId, () => L.db.query(`select ${columns} from public.resumes order by created_at desc`))
                .then(r => ({ data: r.rows, error: null }), e => ({ data: null, error: { message: e.message } })).then(resolve, reject);
            },
          };
          return query;
        },
      };
    },
    storage: {
      from(bucket) {
        return {
          async download(path) {
            const visible = await L.asStudent(userId, () => L.db.query('select 1 from storage.objects where bucket_id = $1 and name = $2', [bucket, path]));
            if (!visible.rows.length || !files.has(path)) return { data: null, error: { message: 'Object not found' } };
            return { data: new Blob([files.get(path)]), error: null };
          },
        };
      },
    },
  };
}
