# OpenClaw 已与 Pixel Office 打通（本机已执行）

## 已完成的配置

1. **`/root/.openclaw/openclaw.json`**
   - `gateway.http.endpoints.chatCompletions.enabled = true`（开启 HTTP 对话接口）
2. **新增 6 个 Agent**（与办公室角色 id 0–5 一一对应）
   - `pixel_agent_0` … `pixel_agent_5`
   - 各自独立 `workspace`、`agentDir`、`SOUL.md`
3. **Pixel Office `.env`**
   - `OPENCLAW_GATEWAY_URL=http://127.0.0.1:18789`
   - `OPENCLAW_TOKEN=` 与 OpenClaw 里 `gateway.auth.token` 一致（Bearer）

## 若 Gateway 重启后 18789 不通

需用与你环境相同的方式再次启动 Gateway（例如 cron、脚本或 `openclaw gateway`）。配置改过后**必须重启 Gateway** 才会加载 `chatCompletions`。

## 再次应用脚本（另一台机器或还原后）

```bash
cd /path/to/pixel-office
sudo python3 scripts/enable-openclaw-pixel-agents.py
# 然后重启 Gateway + 重启 Node：node server.js
```

## 验证

```bash
TOKEN='你的 gateway.auth.token'
curl -sS http://127.0.0.1:18789/v1/chat/completions\\
  -H "Authorization: Bearer $TOKEN"\\
  -H "Content-Type: application/json"\\
  -H "x-openclaw-agent-id: pixel_agent_0"\\
  -d '{"model":"openclaw","messages":[{"role":"user","content":"hi"}]}'
```

应返回 JSON，内含 `choices[0].message.content`。

## Pixel 行为

- 控制台「分配工作环境」会得到 `pixel_agent_<id>`，与 OpenClaw 里 id 一致。
- 「与角色对话」时请求先走 OpenClaw；仅在 OpenClaw 不可用时回退 One API。
