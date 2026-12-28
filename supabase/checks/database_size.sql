-- How full is the database? Changes nothing. Free plan: 500 MB database, 1 GB files.
SELECT 'database' AS what, pg_size_pretty(pg_database_size(current_database())) AS size, NULL::bigint AS items
UNION ALL
SELECT 'files: ' || bucket_id, pg_size_pretty(sum((metadata ->> 'size')::bigint)), count(*) FROM storage.objects GROUP BY bucket_id
UNION ALL
SELECT * FROM (SELECT 'table: ' || relname, pg_size_pretty(pg_total_relation_size(relid)), n_live_tup FROM pg_stat_user_tables
  WHERE schemaname = 'public' ORDER BY pg_total_relation_size(relid) DESC LIMIT 15) t;
