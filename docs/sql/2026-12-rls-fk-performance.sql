-- Preserve all policy roles, commands and predicates. Only wrap the exact
-- simple auth.uid() forms audited in production/staging.
DO $upgrade$
DECLARE p record; q text; w text; stmt text;
BEGIN
  FOR p IN SELECT * FROM pg_catalog.pg_policies WHERE schemaname = 'public' LOOP
    q := p.qual; w := p.with_check;
    IF q IN ('(auth.uid() = user_id)', '(auth.uid() = id)', '((auth.uid() = user_id) AND (is_system = false))', '((is_system = true) OR (auth.uid() = user_id))') THEN
      q := replace(q, 'auth.uid()', '(SELECT auth.uid())');
    END IF;
    IF w IN ('(auth.uid() = user_id)', '(auth.uid() = id)', '((auth.uid() = user_id) AND (is_system = false))', '((is_system = true) OR (auth.uid() = user_id))') THEN
      w := replace(w, 'auth.uid()', '(SELECT auth.uid())');
    END IF;
    IF q IS DISTINCT FROM p.qual OR w IS DISTINCT FROM p.with_check THEN
      stmt := format('ALTER POLICY %I ON %I.%I', p.policyname, p.schemaname, p.tablename);
      IF q IS DISTINCT FROM p.qual THEN stmt := stmt || format(' USING (%s)', q); END IF;
      IF w IS DISTINCT FROM p.with_check THEN stmt := stmt || format(' WITH CHECK (%s)', w); END IF;
      EXECUTE stmt;
    END IF;
  END LOOP;
END $upgrade$;

-- Cover missing foreign keys, longest keys first to avoid redundant prefixes.
-- Do not create duplicates where a valid nonpartial btree index already covers
-- the key. Run during a low-traffic maintenance window (ordinary index DDL).
DO $upgrade$
DECLARE k record; cols text; idx text;
BEGIN
  FOR k IN
    SELECT c.oid AS table_oid, c.relname AS table_name, f.conkey
    FROM pg_catalog.pg_constraint f JOIN pg_catalog.pg_class c ON c.oid=f.conrelid
    JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    WHERE f.contype='f' AND n.nspname='public' AND c.relkind='r'
    ORDER BY cardinality(f.conkey) DESC, c.relname, f.conname
  LOOP
    IF EXISTS (
      SELECT 1 FROM pg_catalog.pg_index i
      JOIN pg_catalog.pg_class ic ON ic.oid=i.indexrelid
      JOIN pg_catalog.pg_am am ON am.oid=ic.relam
      WHERE i.indrelid=k.table_oid AND i.indisvalid AND i.indisready
        AND i.indpred IS NULL AND am.amname='btree'
        AND i.indnkeyatts >= cardinality(k.conkey)
        AND (SELECT array_agg(v ORDER BY ord) FROM unnest(i.indkey) WITH ORDINALITY t(v,ord)
             WHERE ord <= cardinality(k.conkey))=k.conkey
    ) THEN CONTINUE; END IF;
    SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY t.ord) INTO cols
      FROM unnest(k.conkey) WITH ORDINALITY t(attnum,ord)
      JOIN pg_catalog.pg_attribute a ON a.attrelid=k.table_oid AND a.attnum=t.attnum;
    idx := 'budgetku_fk_' || substr(md5(k.table_name || ':' || cols),1,24);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I (%s)',idx,k.table_name,cols);
  END LOOP;
END $upgrade$;
