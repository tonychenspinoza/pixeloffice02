# One API 部署与对接说明

[One API](https://github.com/songquanpeng/one-api) 是本项目推荐的 **LLM API 管理与分发系统**，支持 OpenAI、Azure、Anthropic Claude、Google Gemini、DeepSeek、字节豆包、ChatGLM、文心一言、讯飞星火、通义千问、360 智脑、腾讯混元等主流模型，统一 OpenAI 格式 API，可用于 key 管理与二次分发。

## 一键部署（Docker）

在项目根目录执行：

```bash
docker compose -f docker-compose.one-api.yml up -d
```

- 访问地址：**http://localhost:3001**（若在 compose 中改为 `3000:3000` 则为 http://localhost:3000）
- 初始账号：`root`
- 初始密码：`123456`（**登录后务必立即修改**）

数据持久化在 Docker volume `one-api-data`，重启或更新容器后数据保留。

## 基本配置

1. **登录**  
   浏览器打开 http://localhost:3001，使用 root / 123456 登录，并在「用户」中修改密码。

2. **添加渠道（API Key）**  
   - 进入「渠道」→「添加渠道」  
   - 选择类型（如 Google Gemini、OpenAI、Claude、DeepSeek 等）  
   - 填写该厂商的 API Key 或代理地址  
   - 保存后 One API 会按该渠道转发请求  

3. **创建令牌（给业务用）**  
   - 进入「令牌」→「新增」  
   - 可设置额度、过期时间、允许的模型等  
   - 复制生成的 token（如 `sk-xxx`），供 Pixel Office 或其它客户端使用  

## 与 Pixel Office 配合使用

当前 Pixel Office 的「AI 导演」支持两种方式使用大模型：

### 方式一：直连厂商（当前默认）

- 在控制台（dashboard）中填写 **Gemini API Key**，仅支持 Google Gemini。
- 前端直接请求 `generativelanguage.googleapis.com`，不经过 One API。

### 方式二：通过 One API 统一入口（推荐）

1. 部署并配置好 One API（见上文），在 One API 中添加至少一个渠道（如 Gemini / OpenAI / Claude 等），并创建一个**令牌**。  
2. 若 Pixel Office 后续支持「API Base + 令牌」配置，则：  
   - **API Base** 填：`http://localhost:3001/v1`（或你的 One API 对外地址）  
   - **API Key** 填：One API 中创建的令牌  
   这样所有请求经 One API 转发，可统一管理 key、用量和模型。  
3. 若当前版本尚未支持，可在 One API 中配置好渠道与令牌后，由管理员在环境变量或配置中设置 One API 地址与令牌，由服务端代理转发（需实现服务端代理逻辑）。

## 常用命令

```bash
# 启动
docker compose -f docker-compose.one-api.yml up -d

# 查看日志
docker compose -f docker-compose.one-api.yml logs -f one-api

# 停止
docker compose -f docker-compose.one-api.yml down

# 停止并删除数据卷（慎用，会清空所有配置与数据）
docker compose -f docker-compose.one-api.yml down -v
```

## 参考

- One API 仓库：<https://github.com/songquanpeng/one-api>  
- 使用方式与 OpenAI API 一致，API Base 设为 One API 地址（如 `http://localhost:3000/v1`），API Key 设为 One API 中创建的令牌即可。
