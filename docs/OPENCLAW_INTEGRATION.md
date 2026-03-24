# OpenClaw 集成方案：一键分配工作环境与千级并发

## 一、目标

- 云服务器上部署 Pixel Office，用户可在**控制台**为每个角色「一键」分配 OpenClaw 工作环境。
- 角色设置（名字、人设等）可配置，并同步到 OpenClaw。
- 新增角色时自动分配新的 OpenClaw 工作环境。
- 支持大量角色（如 1000 个）同时使用，**无冲突**、可扩展。

---

## 二、整体思路

1. **在服务器上预先部署 OpenClaw**（一次部署，多 agent 复用）。
2. **不按「每个角色一台机器」**，而是：每个 Pixel 角色 = OpenClaw 里的**一个逻辑 agent**（独立 workspace + 独立 session）。
3. **「一键分配」** = 在 Pixel 里为该角色分配/创建对应的 OpenClaw agent（调用 CLI 或写配置），并可选写入角色人设（SOUL 等）。
4. **冲突与千级规模**：通过**唯一 agent-id** 和（可选）**多实例分片** 解决。

---

## 三、服务器上先部署好 OpenClaw

### 3.1 单实例部署（推荐起步）

- 在**同一台云服务器**（或内网另一台机）上部署 **一份** OpenClaw，例如：
  - Docker：`docker run` / docker-compose 跑 OpenClaw（含 Gateway）。
  - 或按官方文档用 Node 等直接跑 OpenClaw 服务。
- 记录：
  - **Gateway 地址**：如 `http://127.0.0.1:18789`（或内网 IP + 端口）。
  - 若启用鉴权：**Token** 用于请求 `Authorization: Bearer <token>`。

### 3.2 与 Pixel Office 的关系

- Pixel Office 的 Node 服务（如 `server.js`）和 OpenClaw 可同机或不同机。
- 若同机：Gateway 可用 `http://127.0.0.1:18789`。
- 若不同机：Gateway 填内网/公网 URL，并保证 Pixel 所在环境能访问该 URL。

---

## 四、「一键分配」OpenClaw 工作环境

### 4.1 含义

- 用户操作：在**控制台**里对某个角色点击「显示」/「启用」或「新增角色」。
- 系统行为：为该角色**分配一个唯一的 OpenClaw agent**，相当于「自动分配一个 OpenClaw 工作环境」。

### 4.2 实现方式（两种可选）

**方式 A：按需创建（推荐）**

- 在 Pixel 后端（如 Node）维护「角色 id → OpenClaw agent-id」的映射（可存数据库或 JSON 文件）。
- 当用户**首次**为某角色启用 OpenClaw（或新增角色并启用）时：
  1. 为该角色生成唯一 **OpenClaw agent-id**，例如：`pixel_agent_${agentId}`（单租户）或 `pixel_${tenantId}_${agentId}`（多租户）。
  2. 在 OpenClaw 中**创建**该 agent：
     - 若 OpenClaw 提供 HTTP API 创建 agent：调用 API。
     - 若仅支持 CLI：在 Pixel 后端用 `child_process` 执行：  
       `openclaw agents add <openclaw_agent_id> [--workspace <path>]`
  3. 可选：根据控制台里该角色的「角色设置」（名字、人设简述）生成 `SOUL.md` 等内容，写入该 agent 的 workspace 目录（OpenClaw 默认如 `~/.openclaw/agents/<openclaw_agent_id>/`）。
  4. 把「Pixel 角色 id → openclaw_agent_id」写入映射并持久化。
- 之后该角色对话时，所有请求都带这个 `openclaw_agent_id`（如 Gateway 的 `x-openclaw-agent-id`），即固定使用该工作环境，**不会和别的角色冲突**。

**方式 B：预创建一批 agent**

- 在 OpenClaw 里预先创建一批 agent，如 `pixel_agent_0` … `pixel_agent_999`（或按你最大角色数）。
- Pixel 里「启用」或「新增角色」时，只做**分配**：从池子里选一个未占用的 id，绑定到该角色并标记为已用。
- 优点：无需在运行时调 CLI；缺点：要预先估计数量，且人设写入仍需在分配时或首次对话前写 SOUL 等。

建议：**先实现方式 A（按需创建）**，便于和「新增角色即新工作环境」一致；若后续量特别大再考虑池化（方式 B）。

### 4.3 角色设置同步到 OpenClaw

- 控制台可编辑：角色名、角色描述/人设（一段话或几段）。
- 保存时：
  - Pixel 侧：更新 `config.agents`（或数据库）里该角色的 name、role、soul 等字段。
  - OpenClaw 侧：找到该角色对应的 OpenClaw workspace，写入或更新 `SOUL.md`（及可选 `USER.md`、`IDENTITY.md`），内容由角色名、人设等拼出。
- 这样「一键分配」时创建 agent，之后在控制台改人设时只更新文件即可，无需再创建 agent。

---

## 五、1000 个角色同时使用：如何不冲突、可扩展

### 5.1 冲突从哪来

- **会冲突**的情况：多个 Pixel 角色共用了**同一个** OpenClaw agent-id / 同一个 session，导致对话串线、记忆混用。
- **不冲突**的条件：每个 Pixel 角色在 OpenClaw 里都有**唯一**的 agent-id，且请求时始终带该 id。

### 5.2 方案一：单实例 + 唯一 agent-id（建议先做）

- **一个** OpenClaw 实例，支持**多个** agent（OpenClaw 设计即如此）。
- 为每个 Pixel 角色分配**唯一**的 OpenClaw agent-id，例如：
  - 单租户：`pixel_agent_0`, `pixel_agent_1`, …  
  - 多租户：`pixel_tenant1_0`, `pixel_tenant2_0`, …
- 对话请求一律带 `x-openclaw-agent-id: <该角色的 openclaw_agent_id>`，Gateway 会路由到对应 agent 的 workspace/session，**彼此隔离，无冲突**。
- **1000 个角色** = 同一 OpenClaw 实例里 1000 个 agent。瓶颈主要在：
  - OpenClaw 单机内存/CPU 能支撑的并发会话数；
  - 磁盘（每个 agent 一个 workspace）。
- 若单机足够（例如 8G+ 内存、足够磁盘），可先不拆实例，仅做**限流 + 监控**（见下）。

### 5.3 方案二：多实例分片（千级及以上可考虑）

- 当单实例压力过大时，部署**多台** OpenClaw（例如 3～10 台），每台负责一部分 agent。
- **分片规则**（在 Pixel 后端实现）：
  - 对「OpenClaw agent-id」做确定性分片，例如：  
    `shard = hash(openclaw_agent_id) % N`  
    N = OpenClaw 实例数。
  - 每个 agent-id 永远落在同一台实例，保证**同一角色始终命中同一实例**（会话、记忆不跨实例）。
- Pixel 后端维护「OpenClaw 实例列表」+ 分片规则，请求时：
  1. 根据当前角色的 `openclaw_agent_id` 算出 `shard`；
  2. 请求发往第 `shard` 台 OpenClaw 的 Gateway（不同实例不同端口或不同 host）。
- 这样 1000 个角色分散到多台，**仍然每个角色一个 agent、无冲突**，只是多了一层路由。

### 5.4 限流与保护

- 在 Pixel 后端对「每个 agent」或「每个 IP/用户」做**限流**（如每分钟/每 agent 最多 N 次对话），避免单 agent 或单用户打满 OpenClaw。
- OpenClaw 若支持全局并发限制，也可在 OpenClaw 侧配置，避免过载。

---

## 六、推荐实施顺序

1. **在云服务器上部署一份 OpenClaw**（Docker 或官方推荐方式），确认 Gateway 可访问、可选配 Token。
2. **Pixel 后端**：
   - 增加配置：`OPENCLAW_GATEWAY_URL`、`OPENCLAW_TOKEN`（可选）、`OPENCLAW_CLI_PATH`（若用 CLI 创建 agent）。
   - 实现「角色 → OpenClaw agent-id」的映射存储（文件或 DB）。
   - 实现「一键分配」：用户启用/新增角色时，若尚未分配则创建 OpenClaw agent（CLI 或 API），并写入/更新 SOUL 等。
   - 实现 `POST /api/agent/:id/chat`：根据角色 id 查 openclaw_agent_id，请求 OpenClaw Gateway `POST /v1/chat/completions`，带 `x-openclaw-agent-id`，返回回复给前端。
3. **控制台**：
   - 在角色列表/详情中增加「启用 OpenClaw」或「分配工作环境」按钮，以及可选的「人设/角色设置」编辑（写入 SOUL）。
4. **前端对话**：
   - 对话栏旁展示 agent 列表，选择某角色后发送消息即调用 `POST /api/agent/:id/chat`，展示该 OpenClaw agent 的回复。
5. **规模上来后**：
   - 加限流、监控；
   - 若单实例不够，再上**多实例分片**（方案二）。

---

## 七、小结

| 问题           | 做法                                                                 |
|----------------|----------------------------------------------------------------------|
| 一键分配环境   | 用户启用/新增角色时，在 OpenClaw 中按需创建对应 agent（CLI 或 API），并写入角色人设（SOUL）。 |
| 角色设置       | 控制台编辑名字/人设，保存时同步到该角色对应 OpenClaw workspace 的 SOUL.md（等）。          |
| 新增角色       | 新增角色并启用 OpenClaw 时，为其分配新的 openclaw_agent_id 并创建 agent，即新工作环境。     |
| 1000 人冲突    | 每个角色唯一 agent-id，请求带该 id；单实例多 agent 即可隔离。若需扩展则多实例分片。         |

按上述方式，**先在服务器上部署好 OpenClaw，再在 Pixel 里按「一个角色一个 OpenClaw agent」做分配与对话**，即可实现你要的一键分配和千级无冲突使用；需要的话我可以再帮你把「创建 agent」和「写 SOUL」的具体命令或 API 调用写成示例代码（Node）。
