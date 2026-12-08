CREATE TABLE user_group(id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name varchar(40) NOT NULL UNIQUE);
CREATE TABLE app_user(id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY, login varchar(64) NOT NULL UNIQUE, name varchar(40) NOT NULL, group_id integer REFERENCES user_group, role varchar(16) NOT NULL CHECK(role IN ('member','lead','ops','minister','executive','admin')), password_hash text NOT NULL, active boolean NOT NULL DEFAULT true, CHECK(role NOT IN ('member','lead') OR group_id IS NOT NULL), UNIQUE(id,group_id));
CREATE TABLE auth_session(digest char(64) PRIMARY KEY, user_id integer NOT NULL REFERENCES app_user ON DELETE CASCADE, expires_at timestamptz NOT NULL);
CREATE INDEX auth_session_expiry ON auth_session(expires_at);
CREATE TABLE company(id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name varchar(200) NOT NULL CHECK (btrim(name)<>''), credit_code varchar(18) UNIQUE, shareholders jsonb, risk jsonb);
CREATE TABLE project(
 id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name varchar(120) NOT NULL CHECK(btrim(name)<>''), company_id integer NOT NULL REFERENCES company,
 industry varchar(32) NOT NULL CHECK(industry IN ('新能源','装备制造','新材料')), group_id integer NOT NULL REFERENCES user_group,
 owner_id integer NOT NULL, created_by integer NOT NULL REFERENCES app_user, FOREIGN KEY(owner_id,group_id) REFERENCES app_user(id,group_id),
 source_type varchar(16) NOT NULL CHECK(source_type IN ('主动挖掘','领导交办')), recommend_by varchar(16) CHECK(recommend_by IN ('领导推荐','部门推荐','企业推荐','基金推荐')), CHECK(source_type<>'领导交办' OR recommend_by IS NOT NULL),
 origin_city varchar(32) NOT NULL CHECK(btrim(origin_city)<>''), invest_amount numeric(10,2) NOT NULL CHECK(invest_amount>0), land_area numeric(10,2) NOT NULL DEFAULT 0 CHECK(land_area>=0),
 fund_flag boolean NOT NULL DEFAULT false, fund_amount numeric(10,2), CHECK((fund_flag AND fund_amount IS NOT NULL AND fund_amount>0) OR (NOT fund_flag AND fund_amount IS NULL)),
 apply_entity varchar(200), policy_need text, site_need text, scene_need text,
 category varchar(8) NOT NULL CHECK(category IN ('一类','二类','三类')), stage varchar(16) NOT NULL DEFAULT '项目研判' CHECK(stage IN ('项目研判','初步联系','深入沟通','上会','签约投产')),
 three_major boolean NOT NULL DEFAULT false, decision_override varchar(16) CHECK(decision_override IN ('一般项目','重点项目','重大项目')),
 terminate_reason varchar(64) CHECK(terminate_reason IN ('企业放弃','条件不符','不可抗力','其他')),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), stage_at timestamptz NOT NULL DEFAULT now(), version integer NOT NULL DEFAULT 1 CHECK(version>0)
);
CREATE INDEX project_group_stage ON project(group_id,stage,id DESC) WHERE terminate_reason IS NULL;
CREATE INDEX project_origin ON project(origin_city,id DESC);
CREATE INDEX project_stage_age ON project(stage,stage_at) WHERE terminate_reason IS NULL;
CREATE INDEX project_company_dedupe ON project(company_id,lower(name));
CREATE TABLE project_event(id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY, project_id integer NOT NULL REFERENCES project, kind varchar(32) NOT NULL, actor_id integer NOT NULL REFERENCES app_user, reason varchar(200) NOT NULL, data jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX project_event_latest ON project_event(project_id, id DESC);
CREATE TABLE material_item(code varchar(32) PRIMARY KEY CHECK(code ~ '^[A-Z0-9_]+$'), label varchar(120) NOT NULL UNIQUE CHECK(btrim(label)<>''), enabled boolean NOT NULL DEFAULT true);
INSERT INTO material_item(code,label) VALUES ('CONTRACT_APPROVAL','合同审批表'),('MEETING_ACCESS','过会接入表');
CREATE TABLE project_material(project_id integer REFERENCES project, code varchar(32) REFERENCES material_item, file_name varchar(200) NOT NULL, file_data bytea NOT NULL CHECK(octet_length(file_data) BETWEEN 1 AND 10485760), updated_by integer NOT NULL REFERENCES app_user, PRIMARY KEY(project_id,code));
CREATE TABLE meeting(id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY, project_id integer NOT NULL REFERENCES project, cycle integer NOT NULL CHECK(cycle>0), level varchar(16) NOT NULL CHECK(level IN ('内部决策','联席会','主任会','党工委')), outcome varchar(8) NOT NULL CHECK(outcome IN ('通过','不通过')), minutes text NOT NULL CHECK(btrim(minutes)<>''), operator integer NOT NULL REFERENCES app_user, held_at timestamptz NOT NULL DEFAULT now(), UNIQUE(project_id,cycle,level));
ALTER TABLE project ADD COLUMN cycle integer NOT NULL DEFAULT 1 CHECK(cycle>0);
CREATE TABLE report(id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY, project_id integer NOT NULL REFERENCES project, version integer NOT NULL CHECK(version>0), status varchar(16) NOT NULL DEFAULT '待确认' CHECK(status IN ('待确认','待审核','已确认')), content jsonb NOT NULL, created_by integer NOT NULL REFERENCES app_user, confirmed_by integer REFERENCES app_user, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(project_id,version), CHECK((status='已确认')=(confirmed_by IS NOT NULL)));
CREATE TABLE job(id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY, project_id integer NOT NULL REFERENCES project, requester integer NOT NULL REFERENCES app_user, status varchar(16) NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','running','done','failed')), snapshot jsonb NOT NULL, report_id integer REFERENCES report, created_at timestamptz NOT NULL DEFAULT now(), CHECK((status='done')=(report_id IS NOT NULL)));
CREATE UNIQUE INDEX job_open ON job(project_id) WHERE status IN ('pending','running');
CREATE INDEX job_pending ON job(id) WHERE status='pending';
CREATE TABLE task(id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY, project_id integer NOT NULL REFERENCES project, owner_id integer NOT NULL REFERENCES app_user, title varchar(200) NOT NULL, due_at date, status varchar(16) NOT NULL DEFAULT '待办' CHECK(status IN ('待办','进行中','已完成')));
CREATE INDEX task_mine ON task(owner_id,status,due_at);
CREATE TABLE knowledge_file(id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY, lib varchar(16) NOT NULL CHECK(lib IN ('policy','carrier')), name varchar(200) NOT NULL, type varchar(60) NOT NULL, note varchar(500), file_data bytea NOT NULL CHECK(octet_length(file_data) BETWEEN 1 AND 10485760), uploader integer NOT NULL REFERENCES app_user, uploaded_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX knowledge_list ON knowledge_file(lib, id DESC);
CREATE TABLE conversation(id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY, user_id integer NOT NULL REFERENCES app_user, title varchar(120) NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX conversation_mine ON conversation(user_id,id DESC);
CREATE TABLE message(id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY, conversation_id integer NOT NULL REFERENCES conversation, role varchar(12) NOT NULL CHECK(role IN ('user','assistant')), content text NOT NULL, data jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX message_order ON message(conversation_id,id);
CREATE TABLE audit_log(id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY, actor_id integer REFERENCES app_user, action varchar(64) NOT NULL, object_type varchar(32) NOT NULL, object_id integer, detail jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX audit_object ON audit_log(object_type,object_id,id DESC);
