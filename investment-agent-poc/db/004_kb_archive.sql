-- 网页会话资料直传知识库：归档任务、私有暂存与回执状态
CREATE TABLE kb_archive_job(
 id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 conversation_id integer NOT NULL REFERENCES conversation ON DELETE CASCADE,
 user_id integer NOT NULL REFERENCES app_user,
 request_key varchar(64) NOT NULL,
 kind varchar(8) NOT NULL CHECK(kind IN ('file','text')),
 file_name varchar(200) NOT NULL,
 norm_name varchar(200) NOT NULL,
 size_bytes integer NOT NULL CHECK(size_bytes BETWEEN 1 AND 5242880),
 sha256 char(64) NOT NULL,
 mime varchar(120),
 file_data bytea,
 text_content text,
 status varchar(20) NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','stored','duplicate','retry_pending','reconcile_pending','failed')),
 attempts integer NOT NULL DEFAULT 0,
 platform_item_id varchar(200),
 last_error varchar(300),
 receipt_status varchar(20),
 next_at timestamptz NOT NULL DEFAULT now(),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(conversation_id,request_key)
);
CREATE INDEX kb_archive_ready ON kb_archive_job(status,next_at) WHERE status IN ('queued','retry_pending');
CREATE INDEX kb_archive_conversation ON kb_archive_job(conversation_id,id DESC);
