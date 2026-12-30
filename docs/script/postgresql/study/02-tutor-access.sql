ALTER TABLE tutor.prefs ENABLE ROW LEVEL SECURITY;
ALTER TABLE tutor.prefs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tutor_member ON tutor.prefs;
CREATE POLICY tutor_member ON tutor.prefs USING (space=current_setting('pilot.space',true)::uuid AND student=ANY(current_setting('pilot.visible',true)::uuid[]))
  WITH CHECK (space=current_setting('pilot.space',true)::uuid AND student=ANY(current_setting('pilot.visible',true)::uuid[]) AND current_setting('pilot.owner',true)='yes');
GRANT SELECT,INSERT,UPDATE ON tutor.prefs TO pilot_work;

ALTER TABLE tutor.daily ENABLE ROW LEVEL SECURITY;
ALTER TABLE tutor.daily FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tutor_member ON tutor.daily;
CREATE POLICY tutor_member ON tutor.daily USING (space=current_setting('pilot.space',true)::uuid AND student=ANY(current_setting('pilot.visible',true)::uuid[]))
  WITH CHECK (space=current_setting('pilot.space',true)::uuid AND student=ANY(current_setting('pilot.visible',true)::uuid[]));
GRANT SELECT,INSERT,UPDATE ON tutor.daily TO pilot_work;

ALTER TABLE tutor.intervals ENABLE ROW LEVEL SECURITY;
ALTER TABLE tutor.intervals FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tutor_member ON tutor.intervals;
CREATE POLICY tutor_member ON tutor.intervals USING (space=current_setting('pilot.space',true)::uuid AND student=ANY(current_setting('pilot.visible',true)::uuid[]))
  WITH CHECK (space=current_setting('pilot.space',true)::uuid AND student=ANY(current_setting('pilot.visible',true)::uuid[]));
GRANT SELECT,INSERT ON tutor.intervals TO pilot_work;
