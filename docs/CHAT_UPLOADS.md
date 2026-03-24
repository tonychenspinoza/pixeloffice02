# 聊天附件落盘说明

## 为什么 Cursor 里「复制」没有文件？

在对话里粘贴或描述文件，**不会**自动上传到你的电脑或本仓库。  
AI **拿不到**你本机剪贴板里的文件本体，上一段会话也不会替你存盘。

## Pixel 上传后存到哪？

### 1. 项目内（你当前工作区）

办公室聊天里发附件（回形针或拖放）时，附件**一定会**写入：

- **`data/chat_uploads/日期/时间戳_agent0_原文件名`**

即相对于项目根的路径，例如：

- `data/chat_uploads/2025-03-17/1739_agent0_FBA198Q2P5JK.csv`

在 Cursor 里打开「当前工作区」下的 `data/chat_uploads/` 对应日期文件夹即可看到，可直接在这里改名为 `123.csv`。

### 2. Agent 工作区里的 uploads/（保证 agent 能拿到文件）

在对话框里上传的文件，**一定会**写入当前对话角色对应的 **agent 工作区**下的 **`uploads/`** 目录，这样 agent 才能在你说了「帮我改名为 123 再发给我」时直接读到并修改。

- **固定落盘路径（项目内，无需 root 权限）**  
  **`data/agent_workspaces/pixel-office-{角色id}/uploads/原文件名`**  
  例如和 Dustin（角色 0）对话时上传 `xxx.csv`，会落到：  
  **`data/agent_workspaces/pixel-office-0/uploads/xxx.csv`**

- 若还配置了 **`OPENCLAW_WORKSPACE_ROOT=/root/.openclaw`**，会再写一份到 `/root/.openclaw/workspace/pixel-office-{id}/uploads/`（需要 Pixel 对该目录有写权限）。

**让 OpenClaw 使用项目内工作区（推荐）**：这样 agent 一定能看到 `uploads/` 里的文件。在服务器上执行：

```bash
cd /path/to/pixel-office
sudo python3 scripts/use-project-agent-workspace.py
# 然后重启 OpenClaw Gateway
```

脚本会把 OpenClaw 里 `pixel_agent_0`…`pixel_agent_5` 的 workspace 改为项目下的 `data/agent_workspaces/pixel-office-N`，与 Pixel 写入的路径一致，agent 即可在 `uploads/` 中读取、改名、回传。

### 3. 仅保存、不调 AI（适合先落盘再改名）

```bash
curl -s -X POST http://127.0.0.1:19000/api/storage/upload \
  -H "Content-Type: application/json" \
  -d "{\"filename\":\"FBA198Q2P5JK.csv\",\"data\":\"$(base64 -w0 ./FBA198Q2P5JK.csv)\"}"
```

返回里的 `absolutePath` 即本机完整路径；若配置了 OpenClaw workspace，不会通过本接口写入，聊天附件才会写两份。
