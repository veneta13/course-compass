-- Course Compass, semester 207 (26W). Run with psql -X -f course_compass_audit_207.sql
-- Reference: the supplied evelyn-dbsyncs dump, its modules.jsonl and Phase 1 repair.
-- New imports can legitimately change the reference counts and course IDs.
\set ON_ERROR_STOP on
\pset pager off
\pset null '(missing)'
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY;
SET LOCAL search_path = pg_catalog, public;
SET LOCAL statement_timeout = '90s';

\echo '1. Check the target. Expect course_compass_dbsync, semester 207 and listing key 26W.'
SELECT current_database() AS database_name, current_user AS login,
       inet_server_addr() AS host, inet_server_port() AS port, current_setting('server_version') AS server_version;
SELECT semester_id, listing_json #>> '{semesterDto,key}' AS listing_key, count(*) AS courses
FROM public.courses GROUP BY 1,2 ORDER BY 1,2;

\echo '2. Handbook schema. All four checks should be true after setup_db.'
SELECT to_regclass('public.course_module_exams') IS NOT NULL AS exam_table,
       to_regclass('public.course_module_texts') IS NOT NULL AS text_table,
       EXISTS (SELECT FROM information_schema.columns WHERE table_schema='public' AND table_name='course_catalog'
               AND column_name='handbook_content') AS handbook_content,
       EXISTS (SELECT FROM information_schema.columns WHERE table_schema='public' AND table_name='course_catalog'
               AND column_name='handbook_prerequisites') AS handbook_prerequisites
\gset
\echo 'Exam table' :exam_table '  Text table' :text_table '  Handbook content' :handbook_content '  Prerequisites' :handbook_prerequisites

\echo '3. Compare with the local files after setup, module import and metadata repair.'
\echo 'A difference warrants review. The references do not measure changes on live TUMonline.'
WITH c AS (SELECT * FROM public.courses WHERE semester_id=207),
v AS (SELECT * FROM public.course_catalog WHERE semester_id=207),
d AS (SELECT d.* FROM public.course_degrees d JOIN c USING (course_id)),
t AS (SELECT t.* FROM public.course_texts t JOIN c USING (course_id)),
metrics(metric,observed,reference) AS (
 VALUES
 ('Course rows', (SELECT count(*) FROM c),1133),
 ('Catalog rows', (SELECT count(*) FROM v),1133),
 ('Nonblank titles', (SELECT count(*) FROM c WHERE title ~ '[^[:space:]]'),1133),
 ('Languages after repair', (SELECT count(*) FROM c WHERE languages ~ '[^[:space:]]'),1133),
 ('Organisation after repair', (SELECT count(*) FROM c WHERE organisation ~ '[^[:space:]]'),1133),
 ('Lecturers', (SELECT count(*) FROM c WHERE lecturers ~ '[^[:space:]]'),1133),
 ('Direct ECTS', (SELECT count(ects) FROM c),11),
 ('Catalog ECTS', (SELECT count(ects) FROM v),909),
 ('Catalog exam methods', (SELECT count(examination_method) FROM v),931),
 ('Handbook content', (SELECT count(to_jsonb(v)->>'handbook_content') FROM v),740),
 ('Handbook prerequisites', (SELECT count(to_jsonb(v)->>'handbook_prerequisites') FROM v),672),
 ('Distinct degrees', (SELECT count(DISTINCT degree) FROM d),10),
 ('Degree links', (SELECT count(*) FROM d),4491),
 ('Courses without a degree', (SELECT count(*) FROM c WHERE NOT EXISTS (SELECT FROM d WHERE d.course_id=c.course_id)),0),
 ('Courses with translations', (SELECT count(DISTINCT course_id) FROM t),1048),
 ('Translation rows', (SELECT count(*) FROM t),7470),
 ('German rows', (SELECT count(*) FROM t WHERE language='de'),4079),
 ('English rows', (SELECT count(*) FROM t WHERE language='en'),3391),
 ('Blank translations', (SELECT count(*) FROM t WHERE value !~ '[^[:space:]]'),0),
 ('Recorded fetch errors', (SELECT count(*) FROM public.fetch_errors JOIN c USING (course_id)),0)
)
SELECT metric, observed, reference, observed-reference AS difference FROM metrics;

\echo '4. Fetch dates and response checks. All three sources had 1133 timestamps on 15-22 Nov 2026 in Berlin.'
\echo 'An empty list is a valid response. The dump has 7 empty curricula and 44 empty group lists.'
WITH c AS (SELECT *, detail_json #> '{resource,0,content,cpCourseDetailDto,cpCourseDto}' AS dto,
           curriculum_json->'resource' AS positions, groups_json->'courseGroupDtos' AS groups_list
           FROM public.courses WHERE semester_id=207),
r AS (
 SELECT 'detail' AS resource, detail_fetched_at AS fetched,
        dto->>'id' IS DISTINCT FROM course_id::text OR
        coalesce(dto #>> '{semesterDto,id}', semester_id::text) <> semester_id::text AS bad,
        false AS empty_list FROM c
 UNION ALL
 SELECT 'curriculum', curricula_fetched_at, jsonb_typeof(positions) IS DISTINCT FROM 'array', positions='[]'::jsonb FROM c
 UNION ALL
 SELECT 'groups', groups_fetched_at,
        CASE WHEN jsonb_typeof(groups_list)='array'
             THEN groups_json->>'totalCount' IS DISTINCT FROM jsonb_array_length(groups_list)::text
             ELSE true END, groups_list='[]'::jsonb FROM c
)
SELECT resource, count(fetched) AS fetched, count(*) FILTER (WHERE fetched IS NULL) AS pending,
       count(*) FILTER (WHERE bad) AS missing_or_suspect, count(*) FILTER (WHERE empty_list) AS empty_lists,
       min(fetched AT TIME ZONE 'Europe/Berlin')::date AS oldest_berlin,
       max(fetched AT TIME ZONE 'Europe/Berlin')::date AS newest_berlin
FROM r GROUP BY resource ORDER BY resource;
SELECT f.resource, count(*) AS errors, max(f.last_seen) AS latest_error
FROM public.fetch_errors f JOIN public.courses c USING (course_id)
WHERE c.semester_id=207 GROUP BY f.resource ORDER BY f.resource;

\echo '5. Missing columns with evidence in saved details. Expect zeros after repair.'
WITH details AS (
 SELECT course_id, languages, organisation, detail_json #> '{resource,0,content,cpCourseDetailDto,cpCourseDto}' AS dto
 FROM public.courses WHERE semester_id=207
)
SELECT count(*) FILTER (WHERE languages IS NULL AND nullif(dto #>> '{courseLanguageDtos,0,languageDto,key}','') IS NOT NULL) AS language_in_json_only,
       count(*) FILTER (WHERE organisation IS NULL AND nullif(dto #>> '{organisationResponsibleDto,name,value}','') IS NOT NULL) AS organisation_in_json_only
FROM details;

\echo '6. Degree coverage. Compare the sorted course IDs as well as counts.'
WITH baseline(degree,n,signature) AS (
 VALUES
 ('bachelor-bioinformatics',59,'b6091860a60920e0ebc168c5ad2c72db'),
 ('bachelor-games-engineering',331,'40736f9af17ef2c83a7875707da691f3'),
 ('bachelor-informatics',673,'e68b68c90b6c248c867d8d3e4608a81d'),
 ('bachelor-information-systems',466,'422e55efab8f74758952206159923355'),
 ('master-cse',115,'971822f6be5d39a9d97456063fb0ce7c'),
 ('master-dea',543,'dfcfb76fc81fc74404eed4a632ddcf80'),
 ('master-games-engineering',572,'7e14b344d94f380bbb597e41bda25e3d'),
 ('master-informatics',605,'c04a6b41527640a141c609561c0e5f45'),
 ('master-information-systems',569,'45894eaeb25201b3548334dca68e1f76'),
 ('master-rci',558,'9100d9a813f37b31983f803bd878d5bb')
), actual AS (
 SELECT d.degree, count(*) AS links, md5(string_agg(c.course_id::text,',' ORDER BY c.course_id)) AS signature
 FROM public.courses c JOIN public.course_degrees d USING(course_id)
 WHERE c.semester_id=207 GROUP BY d.degree
)
SELECT degree, coalesce(a.links,0) AS observed, b.n AS reference,
       coalesce(a.signature=b.signature,false) AS same_ids_as_dump
FROM baseline b FULL JOIN actual a USING(degree) ORDER BY degree;

\echo '7. Examples to inspect for missing metadata, missing fetches or recorded errors.'
SELECT c.course_id, left(c.title,45) AS course, concat_ws(', ',
 CASE WHEN coalesce(c.languages,'') !~ '[^[:space:]]' THEN 'language' END,
 CASE WHEN coalesce(c.organisation,'') !~ '[^[:space:]]' THEN 'organisation' END,
 CASE WHEN c.detail_fetched_at IS NULL THEN 'detail' END,
 CASE WHEN c.curricula_fetched_at IS NULL THEN 'curriculum' END,
 CASE WHEN c.groups_fetched_at IS NULL THEN 'groups' END, f.resource) AS inspect
FROM public.courses c LEFT JOIN public.fetch_errors f USING(course_id)
WHERE c.semester_id=207 AND (coalesce(c.languages,'') !~ '[^[:space:]]'
 OR coalesce(c.organisation,'') !~ '[^[:space:]]' OR c.detail_fetched_at IS NULL
 OR c.curricula_fetched_at IS NULL OR c.groups_fetched_at IS NULL OR f.resource IS NOT NULL)
ORDER BY c.course_id, f.resource LIMIT 12;

\echo '8. Why visible ECTS may be absent. Count courses once, including those with no candidate code.'
WITH k AS (
 SELECT c.course_id, count(m.module_code) AS codes,
        count(DISTINCT h.credits) FILTER (WHERE h.credits>0) AS values_found
 FROM public.courses c JOIN public.course_catalog v USING(course_id)
 LEFT JOIN public.course_module_codes m USING(course_id)
 LEFT JOIN public.tum_modules h USING(module_code)
 WHERE c.semester_id=207 AND v.ects IS NULL GROUP BY c.course_id
)
SELECT CASE WHEN codes=0 THEN 'No candidate code' WHEN values_found=0 THEN 'No positive credits matched'
 WHEN values_found>1 THEN 'Conflicting credits' ELSE 'Agreed credits missing from catalog' END AS reason,
 count(*) AS courses FROM k GROUP BY 1 ORDER BY 1;
ROLLBACK;
