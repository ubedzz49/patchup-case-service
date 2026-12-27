-- a short public code and a warm name for every case ("Rashid & Sana: Mending What Matters")
ALTER TABLE cases ADD COLUMN code TEXT;
ALTER TABLE cases ADD COLUMN display_name TEXT;

-- existing cases: code from the id, name from the parties' first names (same line as the app)
WITH names AS (
  SELECT c.id,
         array_agg(initcap(split_part(trim(p.name), ' ', 1)) ORDER BY p.ordinal) AS n
  FROM cases c JOIN case_parties p ON p.case_id = c.id GROUP BY c.id
), joined AS (
  SELECT id, CASE WHEN cardinality(n) = 1 THEN n[1]
                  ELSE array_to_string(n[1:cardinality(n) - 1], ', ') || ' & ' || n[cardinality(n)] END AS who
  FROM names
)
UPDATE cases c SET
  code = 'PU-' || upper(substr(md5(c.id::text), 1, 6)),
  display_name = j.who || ': Mending What Matters'
FROM joined j WHERE j.id = c.id;

UPDATE cases SET code = 'PU-' || upper(substr(md5(id::text), 1, 6)), display_name = 'Family: Mending What Matters' WHERE code IS NULL;
ALTER TABLE cases ALTER COLUMN code SET NOT NULL;
ALTER TABLE cases ALTER COLUMN display_name SET NOT NULL;
CREATE UNIQUE INDEX cases_code_idx ON cases (code);
