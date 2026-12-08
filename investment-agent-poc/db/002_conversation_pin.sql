-- 历史对话置顶：pinned_at 为空表示未置顶，置顶时间用于排序
ALTER TABLE conversation ADD COLUMN pinned_at timestamptz;
