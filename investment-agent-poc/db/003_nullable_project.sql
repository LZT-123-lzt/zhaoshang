-- 允许信息不全的项目：未提供的字段保持空值，不做推测或补造。
ALTER TABLE project ALTER COLUMN invest_amount DROP NOT NULL;
ALTER TABLE project DROP CONSTRAINT IF EXISTS project_invest_amount_check;
ALTER TABLE project ADD CONSTRAINT project_invest_amount_check CHECK (invest_amount IS NULL OR invest_amount > 0);

ALTER TABLE project ALTER COLUMN company_id DROP NOT NULL;

ALTER TABLE project ALTER COLUMN industry DROP NOT NULL;
ALTER TABLE project DROP CONSTRAINT IF EXISTS project_industry_check;
ALTER TABLE project ADD CONSTRAINT project_industry_check CHECK (industry IS NULL OR industry IN ('新能源','装备制造','新材料'));

ALTER TABLE project ALTER COLUMN origin_city DROP NOT NULL;
ALTER TABLE project DROP CONSTRAINT IF EXISTS project_origin_city_check;
ALTER TABLE project ADD CONSTRAINT project_origin_city_check CHECK (origin_city IS NULL OR btrim(origin_city) <> '');

ALTER TABLE project ALTER COLUMN category DROP NOT NULL;
ALTER TABLE project DROP CONSTRAINT IF EXISTS project_category_check;
ALTER TABLE project ADD CONSTRAINT project_category_check CHECK (category IS NULL OR category IN ('一类','二类','三类'));

ALTER TABLE project DROP CONSTRAINT IF EXISTS project_name_check;
