-- 扩弓记 · 业务与账号数据（function_backend 私有 schema，accessPolicies: []）
CREATE TABLE app.users (
  id uuid PRIMARY KEY,
  username text NOT NULL UNIQUE,
  display_name text NOT NULL,
  password_salt text NOT NULL,
  password_hash text NOT NULL,
  password_iterations integer NOT NULL,
  created_at timestamptz NOT NULL
);

CREATE TABLE app.sessions (
  token_digest text PRIMARY KEY,
  user_id uuid NOT NULL,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);

CREATE TABLE app.auth_limiter (
  key text PRIMARY KEY,
  window_started_at timestamptz NOT NULL,
  attempt_count integer NOT NULL
);

-- 提醒接收目标（kind='email'，token 列存邮箱地址），只存服务端，接口只返回脱敏提示。
-- 邮件由 GitHub Actions 用发件邮箱发出：run 只读返回待发列表，发送成功后 ack 回写 last_sent_*。
CREATE TABLE app.notify_targets (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  kind text NOT NULL,
  token text,
  enabled integer NOT NULL,
  last_sent_on text,
  last_sent_cycle text,
  last_sent_at timestamptz,
  created_at timestamptz NOT NULL
);

CREATE UNIQUE INDEX notify_targets_user_kind_idx ON app.notify_targets (user_id, kind);

CREATE TABLE app.children (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  name text NOT NULL,
  upper_started_on text,
  lower_started_on text,
  next_visit_at timestamptz,
  interval_days integer NOT NULL,
  upper_step integer NOT NULL,
  lower_step integer NOT NULL,
  created_at timestamptz NOT NULL
);

CREATE INDEX children_owner_idx ON app.children (owner_id);

CREATE TABLE app.child_members (
  id uuid PRIMARY KEY,
  child_id uuid NOT NULL,
  user_id uuid NOT NULL,
  role text NOT NULL,
  created_at timestamptz NOT NULL
);

CREATE INDEX child_members_user_idx ON app.child_members (user_id);

CREATE TABLE app.child_invites (
  child_id uuid PRIMARY KEY,
  invite_token text NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL
);

CREATE TABLE app.adjustments (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  child_id uuid NOT NULL,
  jaw text NOT NULL,
  occurred_at timestamptz NOT NULL,
  notches integer NOT NULL,
  note text,
  voided integer NOT NULL,
  created_at timestamptz NOT NULL
);

CREATE INDEX adjustments_child_idx ON app.adjustments (child_id, occurred_at);

CREATE TABLE app.checkups (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  child_id uuid NOT NULL,
  taken_on text NOT NULL,
  note text,
  voided integer NOT NULL,
  created_at timestamptz NOT NULL
);

CREATE INDEX checkups_child_idx ON app.checkups (child_id, taken_on);

CREATE TABLE app.photos (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  child_id uuid NOT NULL,
  checkup_id uuid NOT NULL,
  object_path text NOT NULL UNIQUE,
  content_type text,
  byte_size integer,
  status text NOT NULL,
  voided integer NOT NULL,
  created_at timestamptz NOT NULL
);

CREATE INDEX photos_checkup_idx ON app.photos (checkup_id);
