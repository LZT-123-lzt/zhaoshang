-- 草稿 / 正式入库生命周期：
-- 项目录入、项目研判、初步联系为草稿；深入沟通、上会、签约投产为正式入库。
ALTER TABLE project DROP CONSTRAINT IF EXISTS project_stage_check;
ALTER TABLE project ADD CONSTRAINT project_stage_check CHECK (stage IN ('项目录入','项目研判','初步联系','深入沟通','上会','签约投产'));
ALTER TABLE project ALTER COLUMN stage SET DEFAULT '项目录入';
ALTER TABLE project ADD COLUMN formal_at timestamptz;
UPDATE project SET formal_at=COALESCE(stage_at,now()) WHERE stage IN ('深入沟通','上会','签约投产');
