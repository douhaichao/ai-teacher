-- Each policy is installed in the same transaction as the study tables.
DO $policy$
DECLARE
  name text;
  owner_rule CONSTANT text := $r$current_setting('pilot.owner',true)='yes'$r$;
  space_rule CONSTANT text := $r$space=current_setting('pilot.space',true)::uuid$r$;
  member_rule CONSTANT text := $r$student=ANY(current_setting('pilot.visible',true)::uuid[])$r$;
  visible text;
  writable text;
  rights text;
BEGIN
  FOREACH name IN ARRAY ARRAY[
    'reason_policy','reason_turns','guide_steps','teacher_budget','auto_fills',
    'verification_gaps','skill_checks','grade_supplements','grade_scope',
    'preferences','signals','clips','lessons','lesson_versions','choices',
    'materials','stock','pool_holds','rounds','shortage','exams','exam_intervals',
    'exam_days','papers','plans','coaching','fieldwork','observations'
  ] LOOP
    visible := space_rule || ' AND ' || CASE
      WHEN name='materials' THEN owner_rule
      WHEN name IN ('teacher_budget','auto_fills','reason_policy','observations')
        THEN '(' || owner_rule || ' AND ' || member_rule || ')'
      ELSE member_rule END;
    writable := visible;
    IF name IN ('guide_steps','skill_checks') THEN
      writable := writable || $r$ AND current_setting('pilot.owner',true)='no'$r$;
    ELSIF name IN ('grade_supplements','grade_scope','preferences','clips',
                   'lessons','lesson_versions','plans','observations') THEN
      writable := writable || ' AND ' || owner_rule;
    END IF;
    IF name='grade_supplements' THEN
      visible := visible || ' AND (' || owner_rule || $r$ OR state='approved')$r$;
    END IF;
    rights := CASE
      WHEN name='reason_turns' THEN 'SELECT'
      WHEN name IN ('lesson_versions','skill_checks','guide_steps','auto_fills') THEN 'SELECT,INSERT'
      ELSE 'SELECT,INSERT,UPDATE,DELETE' END;
    EXECUTE format('ALTER TABLE study.%I ENABLE ROW LEVEL SECURITY', name);
    EXECUTE format('ALTER TABLE study.%I FORCE ROW LEVEL SECURITY', name);
    EXECUTE format('DROP POLICY IF EXISTS study_read ON study.%I', name);
    EXECUTE format('DROP POLICY IF EXISTS study_write ON study.%I', name);
    EXECUTE format('CREATE POLICY study_read ON study.%I FOR SELECT USING (%s)', name, visible);
    EXECUTE format('CREATE POLICY study_write ON study.%I FOR ALL USING (%s) WITH CHECK (%s)', name, writable, writable);
    EXECUTE format('GRANT %s ON study.%I TO pilot_work', rights, name);
  END LOOP;
END
$policy$;
