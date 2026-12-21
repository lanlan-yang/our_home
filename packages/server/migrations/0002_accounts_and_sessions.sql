-- 账号、镇民、一次性登录码与设备会话（#19：用一次性登录码激活预建镇民）。
-- 登录码与令牌在数据库中只保存 SHA-256 摘要；明文只在创建时显示给管理员或写入浏览器安全 Cookie。

CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL
);

-- 一个账号对应一个镇民；昵称在首次激活前为 NULL，设置后全局唯一。
CREATE TABLE residents (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL UNIQUE REFERENCES accounts (id),
  nickname TEXT COLLATE NOCASE UNIQUE CHECK (nickname IS NULL OR length(trim(nickname)) > 0),
  created_at TEXT NOT NULL
);

CREATE TABLE login_codes (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts (id),
  code_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);

CREATE INDEX login_codes_account_idx ON login_codes (account_id);

-- 设备会话：一次成功激活对应一台设备的一条会话，令牌摘要另存以便撤销与轮换。
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts (id),
  created_at TEXT NOT NULL,
  refresh_expires_at TEXT NOT NULL,
  revoked_at TEXT
);

CREATE INDEX sessions_account_idx ON sessions (account_id);

CREATE TABLE session_tokens (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
  token_type TEXT NOT NULL CHECK (token_type IN ('access', 'refresh')),
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT
);

CREATE INDEX session_tokens_session_idx ON session_tokens (session_id);
