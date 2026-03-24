# Pixel Agent 对接说明

办公室「与角色对话」会按下面顺序调用后端 **`POST /api/agent/:id/chat`**，服务端自动选择可用通道：

| 优先级 | 条件 | 说明 |
|--------|------|------|
| 1 | `PIXEL_AGENT_URL` 已配置 | POST 到你的自定义服务（见下文 JSON 约定） |
| 2 | `OPENCLAW_GATEWAY_URL` 且 Gateway 返回 200 | OpenClaw `POST …/v1/chat/completions` + `x-openclaw-agent-id` |
| 3 | `ONE_API_BASE_URL` + `ONE_API_TOKEN` | 与导演同源，用同一套 One API 做角色对话（**推荐**：不依赖 OpenClaw 开启 HTTP） |

只要 **One API 已配置**，即使 OpenClaw 未开 Chat Completions，角色对话也会**自动走 One API**，无需再改前端。

---

## OpenClaw：开启 Chat Completions（本仓库已提供脚本）

默认 Gateway **未开启** `/v1/chat/completions`。已在服务器上执行：

`sudo python3 scripts/enable-openclaw-pixel-agents.py`

并在 OpenClaw 中注册 `pixel_agent_0` … `pixel_agent_5`。若在新环境部署，仍可手动在配置里打开：

```json
{
  "gateway": {
    "http": {
      "endpoints": {
        "chatCompletions": { "enabled": true }
      }
    }
  }
}
```

并按要求配置 `Authorization: Bearer …`。详见：[OpenAI Chat Completions – OpenClaw](https://openclawcn.com/en/docs/gateway/openai-http-api/)

`.env` 示例：

```env
OPENCLAW_GATEWAY_URL=http://127.0.0.1:18789
OPENCLAW_TOKEN=你的Gateway令牌
```

---

## 环境变量（`.env`）

```env
# 角色对话优先：自定义 Pixel Agent HTTP（可选）
# PIXEL_AGENT_URL=http://127.0.0.1:9999/chat
# PIXEL_AGENT_TOKEN=

# OpenClaw Gateway（可选）
# OPENCLAW_GATEWAY_URL=http://127.0.0.1:18789
# OPENCLAW_TOKEN=

# 回退 / 主用：One API（与导演相同）
ONE_API_BASE_URL=http://localhost:3001/v1
ONE_API_TOKEN=sk-xxx

# 经 One API 调用的模型名（角色对话）
PIXEL_AGENT_CHAR_MODEL=gpt-4o
```

---

## 自定义 `PIXEL_AGENT_URL` 协议

**请求** `POST PIXEL_AGENT_URL`，`Content-Type: application/json`，可选头 `Authorization: Bearer PIXEL_AGENT_TOKEN`。

```json
{
  "agentId": "pixel_agent_0",
  "agentName": "Dustin",
  "message": "用户本轮输入",
  "system": "Eres Dustin. …",
  "messages": [
    { "role": "system", "content": "…" },
    { "role": "user", "content": "…" }
  ]
}
```

**响应**（任选其一即可）：

```json
{ "text": "模型回复" }
```

或

```json
{ "reply": "模型回复" }
```

或 OpenAI 兼容：

```json
{ "choices": [{ "message": { "content": "模型回复" } }] }
```

---

## 控制台：人设（对齐 OpenClaw）

每个角色在控制台有 **三块可编辑内容**，与 OpenClaw agent 目录里常见文件**含义一致**：

| 区块 | 持久化字段 | 建议对应 OpenClaw 文件 |
|------|------------|------------------------|
| ① SOUL | `openclawSoul` | `SOUL.md`（人设、性格、边界） |
| ② MEMORY | `openclawMemory` | 长期记忆 / `MEMORY.md` 或 USER 侧笔记 |
| ③ SKILLS | `openclawSkills` | 技能与工具说明 / `SKILLS.md` 或 AGENTS 说明 |

- 保存控制台配置后，上述字段写入 `data/agents.json`（及 `pixel-config.json`）。
- **`POST /api/agent/:id/chat`** 会把三块合并进 **一条 system 提示**（段落：`## 人设 (SOUL)`、`## 记忆与背景`、`## 技能与工具`），与 OpenClaw 网关或 One API 回退共用。
- **导出**：控制台「导出 .md」或 **`POST /api/agent/:id/openclaw-export`** → 在 `data/openclaw_export/<openclawAgentId>/` 生成 `SOUL.md`、`MEMORY.md`、`SKILLS.md`。可复制到本机 `~/.openclaw/agents/pixel_agent_N/agent/` 与 OpenClaw 完全对齐。

其它：

- 勾选 **OpenClaw** 并 **分配 ID** 后，得到稳定 `openclawAgentId`（如 `pixel_agent_0`），请求里会带 `x-openclaw-agent-id`。
