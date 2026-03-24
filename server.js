const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const dotenv = require('dotenv');

const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  dotenv.config({ path: envPath });
} else {
  dotenv.config();
}

const resolveDataDir = (dir) => {
  if (!dir) {
    return path.join(__dirname, 'data');
  }
  return path.isAbsolute(dir) ? dir : path.join(__dirname, dir);
};

const DATA_DIR = resolveDataDir(process.env.PIXEL_DATA_DIR);
fs.mkdirSync(DATA_DIR, { recursive: true });

const DASHBOARD_PASSWORD = process.env.DASHBOARD_PASSWORD || 'pixeladmin';

const dataPath = (filename) => path.join(DATA_DIR, filename);
const CONFIG_PATH = dataPath('pixel-config.json');
const AGENTS_PATH = dataPath('agents.json');
const LOG_PATH = dataPath('pixel_actions.jsonl');
const MAP_PATH = dataPath('map.json');
const COLLISION_PATH = dataPath('pixel_collision.json');
const ROOMS_PATH = dataPath('pixel_rooms.json');
const CHAT_HISTORY_DIR = dataPath('chat_histories');
const AMAZON_AUTH_DIR = dataPath('amazon_auth');
const AMAZON_RECEIPTS_DIR = dataPath('amazon_receipts');
const agentMessagePath = (id) => dataPath(`agent_${id}_message.txt`);
const ARRIVED_OFFICE_PATH = dataPath('pep_arrived_office');
const ARRIVED_RECEPTION_PATH = dataPath('pep_arrived_reception');
const CHAT_UPLOADS_ROOT = path.join(DATA_DIR, 'chat_uploads');
const MAX_CHAT_ATTACHMENT_BYTES = 4 * 1024 * 1024;
const OPENCLAW_WORKSPACE_ROOT = (process.env.OPENCLAW_WORKSPACE_ROOT || '').trim().replace(/\/+$/, '');
fs.mkdirSync(CHAT_UPLOADS_ROOT, { recursive: true });
fs.mkdirSync(CHAT_HISTORY_DIR, { recursive: true });
fs.mkdirSync(AMAZON_AUTH_DIR, { recursive: true });
fs.mkdirSync(AMAZON_RECEIPTS_DIR, { recursive: true });

const SELLER_WALLETS_PATH = dataPath('seller_wallets.json');
const TOKEN_LEDGER_PATH = dataPath('token_ledger.json');

function chatHistoryPath(agentId) {
  return path.join(CHAT_HISTORY_DIR, `agent_${agentId}_history.json`);
}

function readChatHistory(agentId) {
  try {
    const fp = chatHistoryPath(agentId);
    const raw = fs.readFileSync(fp, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.messages)) return parsed.messages;
    return [];
  } catch (_) {
    return [];
  }
}

function writeChatHistory(agentId, messages) {
  const fp = chatHistoryPath(agentId);
  fs.writeFileSync(fp, JSON.stringify({ messages: messages || [] }, null, 2), 'utf8');
}

function limitChatHistory(messages, limit = 200) {
  if (!Array.isArray(messages)) return [];
  if (typeof limit !== 'number' || !isFinite(limit) || limit <= 0) return messages;
  if (messages.length <= limit) return messages;
  return messages.slice(-limit);
}

function sanitizeUploadBasename(name) {
  const s = String(name || 'file').replace(/[/\\?%*:|"<>]/g, '_').replace(/\s+/g, '_').slice(0, 180);
  return s || 'file';
}

/** 工作区内专门存放「对话框上传文件」的目录名，agent 在此目录读/改文件 */
const OPENCLAW_UPLOADS_DIR = 'uploads';

/**
 * 聊天附件落盘，保证 agent 工作目录里一定有文件：
 * 1) 必定写入 data/agent_workspaces/pixel-office-{id}/uploads/（项目内可写，agent 工作区）
 * 2) 若配置 OPENCLAW_WORKSPACE_ROOT 且可写，再写一份到 OpenClaw 根下的 workspace/.../uploads/
 * 3) 同时写入 data/chat_uploads/ 日期/ 作备份
 * 若 OpenClaw 里 agent 的 workspace 指向项目下 data/agent_workspaces/pixel-office-{id}，agent 即可在 uploads/ 中看到文件。
 */
function persistChatAttachments(attachments, agentId) {
  if (!Array.isArray(attachments) || !attachments.length) return [];
  const day = new Date().toISOString().slice(0, 10);
  const projectDir = path.join(CHAT_UPLOADS_ROOT, day);
  fs.mkdirSync(projectDir, { recursive: true });
  const list = [];
  const agentWorkspaceUploads = path.join(DATA_DIR, 'agent_workspaces', 'pixel-office-' + agentId, OPENCLAW_UPLOADS_DIR);
  try { fs.mkdirSync(agentWorkspaceUploads, { recursive: true }); } catch (_) {}
  const openclawUploadsDir = OPENCLAW_WORKSPACE_ROOT
    ? path.join(OPENCLAW_WORKSPACE_ROOT, 'workspace', 'pixel-office-' + agentId, OPENCLAW_UPLOADS_DIR)
    : '';
  if (openclawUploadsDir) {
    try { fs.mkdirSync(openclawUploadsDir, { recursive: true }); } catch (_) {}
  }
  for (const a of attachments.slice(0, 8)) {
    if (!a || !a.data) continue;
    let b64 = String(a.data).replace(/^data:[^;]+;base64,/, '');
    const buf = Buffer.from(b64, 'base64');
    if (!buf.length || buf.length > MAX_CHAT_ATTACHMENT_BYTES) continue;
    const base = sanitizeUploadBasename(a.name);
    const fn = `${Date.now()}_agent${agentId}_${base}`;
    const fp = path.join(projectDir, fn);
    const simpleName = base || 'upload';
    const out = {
      savedAs: fn,
      absolutePath: fp,
      relativeToRepo: path.relative(__dirname, fp).replace(/\\/g, '/')
    };
    try {
      fs.writeFileSync(fp, buf);
    } catch (err) {
      console.warn('[chat_uploads]', err.message);
      continue;
    }
    const agentWorkspaceFp = path.join(agentWorkspaceUploads, simpleName);
    try {
      fs.writeFileSync(agentWorkspaceFp, buf);
      out.openclawWorkspacePath = agentWorkspaceFp;
      out.openclawWorkspaceRelative = simpleName;
    } catch (err) {
      console.warn('[chat_uploads] agent_workspaces uploads write failed:', err.message);
    }
    if (openclawUploadsDir && openclawUploadsDir !== path.dirname(agentWorkspaceFp)) {
      const openclawFp = path.join(openclawUploadsDir, simpleName);
      try {
        fs.writeFileSync(openclawFp, buf);
      } catch (err) {
        console.warn('[chat_uploads] openclaw uploads write failed:', err.message);
      }
    }
    list.push(out);
  }
  return list;
}

const readJSONFile = (filePath) => {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    return null;
  }
};

const writeJSONFile = (filePath, data) => {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
};

function readOrInitJSON(filePath, defaultValue) {
  try {
    const v = readJSONFile(filePath);
    return v == null ? defaultValue : v;
  } catch (_) {
    return defaultValue;
  }
}

function loadSellerWallets() {
  return readOrInitJSON(SELLER_WALLETS_PATH, {});
}

function saveSellerWallets(wallets) {
  writeJSONFile(SELLER_WALLETS_PATH, wallets || {});
}

function tokenLedgerPath() {
  return TOKEN_LEDGER_PATH;
}

function loadTokenLedger() {
  return readOrInitJSON(tokenLedgerPath(), { sellers: {} });
}

function saveTokenLedger(ledger) {
  writeJSONFile(tokenLedgerPath(), ledger || { sellers: {} });
}

function getSellerTokenConsumedAmount(sellerId) {
  const ledger = loadTokenLedger();
  const s = ledger && ledger.sellers ? ledger.sellers[String(sellerId)] : null;
  if (!s || !Array.isArray(s.consumes)) return 0;
  return s.consumes.reduce((acc, c) => acc + (Number(c && c.amount) || 0), 0);
}

function amazonReceiptsPath(sellerId) {
  return path.join(AMAZON_RECEIPTS_DIR, `seller_${sellerId}_receipts.json`);
}

function loadAmazonReceipts(sellerId) {
  const fp = amazonReceiptsPath(sellerId);
  const data = readJSONFile(fp);
  if (!data) return { receipts: [] };
  if (data && Array.isArray(data.receipts)) return data;
  return { receipts: [] };
}

function saveAmazonReceipts(sellerId, receiptsObj) {
  const fp = amazonReceiptsPath(sellerId);
  writeJSONFile(fp, receiptsObj || { receipts: [] });
}

function receiptKey(receipt) {
  // settlementId is the intended idempotency key; fallback to hash if provided
  if (!receipt) return '';
  return receipt.settlementId ? String(receipt.settlementId) : String(receipt.hash || '');
}

const loadAgentsFromDisk = () => {
  const agentsData = readJSONFile(AGENTS_PATH);
  if (Array.isArray(agentsData) && agentsData.length) {
    return agentsData;
  }
  const legacyConfig = readJSONFile(CONFIG_PATH);
  if (legacyConfig && Array.isArray(legacyConfig.agents)) {
    return legacyConfig.agents;
  }
  return null;
};

const persistAgents = (agents) => {
  if (Array.isArray(agents)) {
    writeJSONFile(AGENTS_PATH, agents);
  }
};

const loadMapData = () => {
  const mapData = readJSONFile(MAP_PATH);
  if (mapData) {
    return mapData;
  }
  return {
    collision: readJSONFile(COLLISION_PATH),
    rooms: readJSONFile(ROOMS_PATH)
  };
};

const persistMapData = (updates = {}) => {
  const current = loadMapData() || {};
  const merged = {
    ...current,
    ...updates,
    updatedAt: new Date().toISOString()
  };
  writeJSONFile(MAP_PATH, merged);
  if (merged.rooms) {
    writeJSONFile(ROOMS_PATH, merged.rooms);
  }
  if (merged.collision) {
    writeJSONFile(COLLISION_PATH, merged.collision);
  }
  return merged;
};

const app = express();
const PORT = parseInt(process.env.PORT, 10) || 19000;

app.use(express.json({ limit: '20mb' }));
app.use(express.static(path.join(__dirname)));

// Configuración inicial: todos los agentes disponibles, activados según checks
let config = {
  agents: [
    { id: 0, name: "Dustin", role: "Agente Principal", color: 0, x: 320, y: 400, state: "idle", active: true },
    { id: 1, name: "Pep", role: "Gestor de Correo", color: 1, x: 200, y: 300, state: "idle", active: true },
    { id: 2, name: "Agente 3", role: "Sin rol", color: 2, x: 400, y: 500, state: "idle", active: false },
    { id: 3, name: "Agente 4", role: "Sin rol", color: 3, x: 500, y: 400, state: "idle", active: false },
    { id: 4, name: "Agente 5", role: "Sin rol", color: 4, x: 150, y: 600, state: "idle", active: false },
    { id: 5, name: "Agente 6", role: "Sin rol", color: 5, x: 450, y: 200, state: "idle", active: false }
  ],
  rooms: [
    { name: "Recepción", x: 320, y: 700 },
    { name: "Sala Principal", x: 320, y: 400 },
    { name: "Sala Reuniones", x: 320, y: 100 },
    { name: "Despacho", x: 550, y: 200 },
    { name: "Cafetería", x: 100, y: 600 }
  ]
};

const defaultAgents = JSON.parse(JSON.stringify(config.agents));
const defaultRooms = JSON.parse(JSON.stringify(config.rooms));

// Cargar configuración guardada
try {
  const storedAgents = loadAgentsFromDisk();
  if (storedAgents) {
    config.agents = storedAgents;
    console.log('Agentes cargados desde disco');
  } else if (fs.existsSync(CONFIG_PATH)) {
    const savedConfig = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    if (Array.isArray(savedConfig.agents)) {
      config.agents = savedConfig.agents;
    }
    if (Array.isArray(savedConfig.rooms)) {
      config.rooms = savedConfig.rooms;
    }
    persistAgents(config.agents);
    console.log('Configuración cargada (legacy)');
  } else {
    console.log('Usando configuración inicial');
  }
} catch (e) {
  console.log('Usando configuración inicial');
}

const initialMapData = loadMapData() || {};
if (Array.isArray(initialMapData.rooms) && initialMapData.rooms.length) {
  config.rooms = initialMapData.rooms;
} else if (!Array.isArray(initialMapData.rooms)) {
  initialMapData.rooms = defaultRooms;
}
if (!fs.existsSync(MAP_PATH)) {
  persistMapData({
    rooms: initialMapData.rooms,
    collision: initialMapData.collision || null
  });
}

if (!fs.existsSync(AGENTS_PATH)) {
  persistAgents(config.agents);
}

app.get('/api/config', (req, res) => {
  res.json({
    agents: config.agents,
    rooms: config.rooms
  });
});

console.log('Dashboard auth route ready');
app.post('/api/auth/login', (req, res) => {
  const { password } = req.body || {};
  if (!DASHBOARD_PASSWORD) {
    return res.json({ success: true });
  }
  if (password && password === DASHBOARD_PASSWORD) {
    return res.json({ success: true });
  }
  return res.status(401).json({ success: false });
});

app.post('/api/config', (req, res) => {
  config = req.body || {};
  if (!Array.isArray(config.agents)) {
    config.agents = defaultAgents;
  }
  if (!Array.isArray(config.rooms)) {
    config.rooms = defaultRooms;
  }
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2));
  persistAgents(config.agents);
  persistMapData({ rooms: config.rooms });
  console.log('Configuración guardada');
  res.json({ success: true, config });
});

// === Marketplace (Agent 应用市场) ===
const MARKETPLACE_PATH = dataPath('marketplace.json');

function loadMarketplace() {
  const mp = readJSONFile(MARKETPLACE_PATH) || {};
  if (!Array.isArray(mp.modules)) {
    mp.modules = [
      { id: 'amazon_ops', name: '亚马逊运营', order: 1 },
      { id: 'data', name: '数据分析', order: 2 },
      { id: 'general', name: '通用', order: 99 }
    ];
  }
  if (!Array.isArray(mp.agents)) mp.agents = [];
  const now = new Date().toISOString();
  const defaults = [
    {
      marketAgentId: 'amazon_ship_fulfillment',
      moduleId: 'amazon_ops',
      name: '物流发货 Agent',
      summary: '负责发货计划、库存与物流异常跟进，输出可执行清单。',
      skills: ['补货', '物流异常', '库存周转', 'FBA/FBM'],
      avatarId: 1,
      version: '1.0'
    },
    {
      marketAgentId: 'amazon_customer_support',
      moduleId: 'amazon_ops',
      name: '客服回复 Agent',
      summary: '根据场景生成专业回复话术，并整理高频问题与优化建议。',
      skills: ['邮件模板', '差评沟通', '售后', 'FAQ'],
      avatarId: 3,
      version: '1.0'
    },
    {
      marketAgentId: 'amazon_market_research',
      moduleId: 'amazon_ops',
      name: '市场调研 Agent',
      summary: '做竞品/类目调研，输出机会点、差异化卖点与行动建议。',
      skills: ['竞品分析', '类目结构', '定价', '趋势'],
      avatarId: 4,
      version: '1.0'
    },
    {
      marketAgentId: 'amazon_appeals',
      moduleId: 'amazon_ops',
      name: '申诉 Agent',
      summary: '协助撰写 POA/申诉材料，梳理证据链与整改方案。',
      skills: ['POA', '证据整理', '合规整改', '风控'],
      avatarId: 5,
      version: '1.0'
    },
    {
      marketAgentId: 'amazon_finance_accounting',
      moduleId: 'amazon_ops',
      name: '财务核算 Agent',
      summary: '核对回款、费用与利润，输出可复用的核算表结构与结论。',
      skills: ['利润核算', '回款对账', '费用归因', '报表'],
      avatarId: 2,
      version: '1.0'
    }
  ];
  const existingIds = new Set((mp.agents || []).map(a => (a && a.marketAgentId) ? String(a.marketAgentId) : ''));
  let changed = false;
  for (const d of defaults) {
    if (existingIds.has(String(d.marketAgentId))) continue;
    mp.agents.push({ ...d, createdAt: now, updatedAt: now });
    changed = true;
  }
  if (changed) {
    try { saveMarketplace(mp); } catch (_) {}
  }
  return mp;
}

function saveMarketplace(mp) {
  writeJSONFile(MARKETPLACE_PATH, mp || { modules: [], agents: [] });
}

function listProvisionedOpenClawAgentIds() {
  const ids = new Set();
  let reliable = false;
  const candidates = [
    '/root/.openclaw/openclaw.json',
    path.join(process.env.HOME || '', '.openclaw', 'openclaw.json')
  ].filter(Boolean);
  for (const p of candidates) {
    try {
      if (!fs.existsSync(p)) continue;
      const raw = fs.readFileSync(p, 'utf8'); // may throw EACCES
      const cfg = JSON.parse(raw);
      const list = cfg && cfg.agents && Array.isArray(cfg.agents.list) ? cfg.agents.list : [];
      list.forEach(a => {
        if (a && a.id) ids.add(String(a.id));
      });
      // 仅当该配置确实包含 pixel_agent_0（Pixel 的 OpenClaw 配置）时才认为校验可靠
      if (ids.has('pixel_agent_0')) reliable = true;
    } catch (e) {
      // 权限不足/解析失败时，不把它当成“未预注册”，而是标记为不可确认
      if (e && (e.code === 'EACCES' || e.code === 'EPERM')) {
        console.warn('[marketplace] cannot read openclaw.json for provision check:', p, e.code);
      }
    }
  }
  return { ids, reliable };
}

app.get('/api/marketplace', (req, res) => {
  const mp = loadMarketplace();
  res.json(mp);
});

// 发布：仅允许发布「自己在控制台创建的」agent（雇佣来的 hiredFromMarket 不能发布）
app.post('/api/marketplace/agents', (req, res) => {
  try {
    const body = req.body || {};
    const mp = loadMarketplace();
    const agentId = body.agentId != null ? parseInt(body.agentId, 10) : null;
    if (agentId == null || isNaN(agentId)) return res.status(400).json({ error: '请先选择要发布的 Agent（仅限在控制台创建的角色）' });
    const myAgent = config.agents && config.agents.find(a => a.id === agentId);
    if (!myAgent) return res.status(404).json({ error: '未找到该角色' });
    if (myAgent.hiredFromMarket === true) return res.status(400).json({ error: '雇佣来的 Agent 不能发布，只能发布在控制台自己创建的角色' });

    const agent = body.agent || body;
    const marketAgentId = String(agent.marketAgentId || ('mkt_agent' + agentId + '_' + Date.now()));
    const moduleId = String(body.moduleId || agent.moduleId || 'general');
    const name = String((body.name || agent.name || myAgent.name || '').trim()).slice(0, 60) || myAgent.name || ('Agent ' + agentId);
    const summary = String(body.summary || agent.summary || '').slice(0, 240);
    const skills = Array.isArray(body.skills) ? body.skills.slice(0, 12).map(s => String(s).slice(0, 40)) : (Array.isArray(agent.skills) ? agent.skills : []);
    const avatarId = (body.avatarId != null || agent.avatarId != null) ? parseInt(body.avatarId != null ? body.avatarId : agent.avatarId, 10) : (myAgent.avatarId != null ? parseInt(myAgent.avatarId, 10) : 0);
    const now = new Date().toISOString();
    const entry = {
      marketAgentId,
      moduleId,
      name,
      summary,
      skills,
      avatarId: isNaN(avatarId) ? 0 : avatarId,
      version: String(body.version || agent.version || '1.0'),
      createdAt: agent.createdAt || now,
      updatedAt: now,
      sourceAgentId: agentId
    };
    const idx = mp.agents.findIndex(a => a && (String(a.marketAgentId) === marketAgentId || (a.sourceAgentId === agentId)));
    if (idx >= 0) mp.agents[idx] = { ...mp.agents[idx], ...entry };
    else mp.agents.push(entry);
    saveMarketplace(mp);
    res.json({ success: true, agent: entry });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/marketplace/hire', (req, res) => {
  try {
    const { marketAgentId } = req.body || {};
    if (!marketAgentId) return res.status(400).json({ error: '需要 marketAgentId' });
    const mp = loadMarketplace();
    const m = mp.agents.find(a => a && String(a.marketAgentId) === String(marketAgentId));
    if (!m) return res.status(404).json({ error: 'market agent not found' });

    const maxId = (config.agents || []).reduce((acc, a) => Math.max(acc, (a && a.id != null ? parseInt(a.id, 10) : -1)), -1);
    const newId = (isNaN(maxId) ? -1 : maxId) + 1;
    const openclawAgentId = 'pixel_agent_' + newId;

    const prov = listProvisionedOpenClawAgentIds();
    if (prov.reliable && !prov.ids.has(openclawAgentId)) {
      return res.status(400).json({
        error: 'openclaw agent not provisioned',
        hint: `需要先在 OpenClaw 里预注册 ${openclawAgentId}（建议批量创建 pixel_agent_0..N），然后重启 OpenClaw Gateway。`
      });
    }

    const newAgent = {
      id: newId,
      name: m.name,
      role: m.moduleId || '',
      room: '',
      color: newId,
      state: 'idle',
      active: true,
      avatarId: m.avatarId != null ? m.avatarId : 0,
      openclawEnabled: true,
      openclawAgentId,
      openclawSoul: '',
      openclawMemory: '',
      openclawSkills: '',
      hiredFromMarket: true
      // x/y 留空让前端随机落点
    };
    config.agents = Array.isArray(config.agents) ? config.agents : [];
    config.agents.push(newAgent);
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2));
    persistAgents(config.agents);

    // 确保项目内工作区存在（与 use-project-agent-workspace.py 对齐）
    try {
      const ws = path.join(DATA_DIR, 'agent_workspaces', 'pixel-office-' + newId, 'uploads');
      fs.mkdirSync(ws, { recursive: true });
    } catch (_) {}

    res.json({ success: true, agent: newAgent, provisionCheck: prov.reliable ? 'verified' : 'skipped' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/agent/:id/move', (req, res) => {
  const id = parseInt(req.params.id);
  const { x, y, state } = req.body;
  const agent = config.agents.find(a => a.id === id);
  if (agent) {
    if (x !== undefined) agent.x = x;
    if (y !== undefined) agent.y = y;
    if (state) agent.state = state;
    console.log(`[${agent.name}] Mover a (${x}, ${y})`);
    res.json({ success: true, agent });
  } else {
    res.status(404).json({ error: 'Agente no encontrado' });
  }
});

// API para obtener log de acciones
app.get('/api/log', (req, res) => {
  try {
    const logData = fs.readFileSync(LOG_PATH, 'utf8')
      .split('\n')
      .filter(line => line.trim())
      .map(line => JSON.parse(line))
      .slice(-50);
    res.json(logData);
  } catch (e) {
    res.json([]);
  }
});

// API para limpiar log
app.post('/api/log/clear', (req, res) => {
  try {
    fs.writeFileSync(LOG_PATH, '');
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// API para obtener comandos de agentes (movimientos)
const agentCommands = {};
const commandTimestamps = {};

app.get('/api/agent/:id/command', (req, res) => {
  const id = parseInt(req.params.id);
  const cmd = agentCommands[id];
  
  // Si hay comando y tiene menos de 30 segundos, devolverlo y consumirlo inmediatamente
  if (cmd && commandTimestamps[id]) {
    const age = Date.now() - commandTimestamps[id];
    if (age < 30000) { // Comando válido por 30 segundos
      // Consumir inmediatamente para evitar que otros navegadores lo lean
      agentCommands[id] = null;
      commandTimestamps[id] = null;
      return res.json(cmd);
    } else {
      // Comando expirado, limpiar
      agentCommands[id] = null;
      commandTimestamps[id] = null;
    }
  }
  res.json(null);
});

// Endpoint para confirmar que el agente llegó físicamente al destino
app.post('/api/agent/:id/arrived', (req, res) => {
  const id = parseInt(req.params.id);
  const { location } = req.body;
  
  // Crear archivo de señalización para el controller
  if (location === 'office') {
    fs.writeFileSync(ARRIVED_OFFICE_PATH, '1');
  } else if (location === 'reception') {
    fs.writeFileSync(ARRIVED_RECEPTION_PATH, '1');
  }
  
  console.log(`[Llegada] Agente ${id} llegó a: ${location}`);
  res.json({ success: true });
});
app.post('/api/agent/:id/command/ack', (req, res) => {
  const id = parseInt(req.params.id);
  agentCommands[id] = null;
  commandTimestamps[id] = null;
  res.json({ success: true });
});

app.post('/api/agent/:id/command', (req, res) => {
  const id = parseInt(req.params.id);
  agentCommands[id] = req.body;
  commandTimestamps[id] = Date.now();
  console.log(`[Comando] Agente ${id}:`, req.body);
  res.json({ success: true });
});

// Pixel Agent / OpenClaw：与角色对话（多通道对接）
const OPENCLAW_GATEWAY = (process.env.OPENCLAW_GATEWAY_URL || '').replace(/\/$/, '');
const OPENCLAW_TOKEN = process.env.OPENCLAW_TOKEN || '';
const PIXEL_AGENT_URL = (process.env.PIXEL_AGENT_URL || '').replace(/\/$/, '');
const PIXEL_AGENT_CHAR_MODEL = process.env.PIXEL_AGENT_CHAR_MODEL || 'gpt-4o';

function getOpenClawAgentId(agent) {
  if (agent && agent.openclawAgentId) return agent.openclawAgentId;
  const id = agent && (agent.id !== undefined) ? agent.id : -1;
  return 'pixel_agent_' + id;
}

function extractChatTextFromBody(data) {
  if (!data || typeof data !== 'object') return null;
  if (typeof data.text === 'string') return data.text;
  if (typeof data.reply === 'string') return data.reply;
  const msg = data.choices && data.choices[0] && data.choices[0].message;
  if (msg && typeof msg.content === 'string') return msg.content;
  return null;
}

function oneApiChatUrl(base) {
  const b = (base || '').replace(/\/$/, '');
  return b.endsWith('/v1') ? b + '/chat/completions' : b + '/v1/chat/completions';
}

function buildAgentSystemPrompt(agent) {
  const name = agent.name || 'Agent';
  const soul = (agent.openclawSoul && String(agent.openclawSoul).trim()) || '';
  const memory = (agent.openclawMemory && String(agent.openclawMemory).trim()) || '';
  const skills = (agent.openclawSkills && String(agent.openclawSkills).trim()) || '';
  let text = `你是 ${name}。`;
  if (soul) text += '\n\n## 人设 (SOUL)\n' + soul;
  if (memory) text += '\n\n## 记忆与背景\n' + memory;
  if (skills) text += '\n\n## 技能与工具\n' + skills;
  if (!soul && !memory && !skills) {
    text += ' 办公室虚拟角色，回复简短自然。';
  }
  text += '\n\n当用户要你修改、改名或发回文件时：请在工作区 uploads/ 目录内操作；若需让用户在对话里下载文件，在回复中写出路径 uploads/文件名（例如 uploads/123.csv），前端会显示为可下载链接。';
  return text;
}

/** 调用后端获取 AI 回复，供 /api/agent/:id/chat 与 Telegram webhook 复用。返回 { text, via } 或 null。 */
async function fetchAgentReply(agent, messages, oneApiModel) {
  const openclawAgentId = getOpenClawAgentId(agent);
  const oneBase = process.env.ONE_API_BASE_URL || '';
  const oneToken = process.env.ONE_API_TOKEN || '';
  if (PIXEL_AGENT_URL) {
    const fullMessageText = typeof messages[messages.length - 1]?.content === 'string'
      ? messages[messages.length - 1].content
      : getUserMessageText(messages[messages.length - 1]?.content);
    const r = await fetch(PIXEL_AGENT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(process.env.PIXEL_AGENT_TOKEN ? { Authorization: 'Bearer ' + process.env.PIXEL_AGENT_TOKEN } : {}) },
      body: JSON.stringify({
        agentId: openclawAgentId,
        agentName: agent.name,
        message: fullMessageText || '',
        messages,
        system: messages[0]?.content || ''
      })
    });
    const raw = await r.text();
    if (r.ok) {
      let data;
      try { data = JSON.parse(raw); } catch (_) { data = { text: raw }; }
      const text = extractChatTextFromBody(data);
      if (text) return { text, via: 'pixel_agent_url' };
    }
    console.warn('[PixelAgent] PIXEL_AGENT_URL', r.status, raw.slice(0, 200));
  }
  const lastContent = messages[messages.length - 1]?.content;
  const isMultimodal = Array.isArray(lastContent);
  if (OPENCLAW_GATEWAY && !isMultimodal) {
    const url = OPENCLAW_GATEWAY + '/v1/chat/completions';
    const headers = { 'Content-Type': 'application/json', 'x-openclaw-agent-id': openclawAgentId };
    if (OPENCLAW_TOKEN) headers.Authorization = 'Bearer ' + OPENCLAW_TOKEN;
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ model: 'openclaw', messages, temperature: 0.7 })
    });
    const raw = await response.text();
    if (response.ok) {
      let data;
      try { data = JSON.parse(raw); } catch (e) { console.warn('[OpenClaw] invalid JSON', raw.slice(0, 100)); }
      if (data) {
        const text = extractChatTextFromBody(data);
        if (text) return { text, via: 'openclaw' };
      }
    }
    if (response.status !== 404 && !raw.includes('Not Found')) console.warn('[OpenClaw]', response.status, raw.slice(0, 200));
  }
  if (oneBase && oneToken) {
    const url = oneApiChatUrl(oneBase);
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + oneToken },
      body: JSON.stringify({ model: oneApiModel, messages, temperature: 0.7 })
    });
    const raw = await response.text();
    if (response.ok) {
      let data;
      try { data = JSON.parse(raw); } catch (e) { return null; }
      const text = extractChatTextFromBody(data);
      if (text) return { text, via: 'one_api' };
    }
  }
  return null;
}

/** 仅文本消息时获取 Agent 回复，供 Telegram 等渠道使用。history 为 { role, content }[]。 */
async function getAgentReplyForMessage(agent, userText, history = []) {
  const systemContent = buildAgentSystemPrompt(agent);
  const messages = [
    { role: 'system', content: systemContent },
    ...history.slice(-20).map(m => ({
      role: m.role || 'user',
      content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content || '')
    })),
    { role: 'user', content: (userText && String(userText).trim()) || '…' }
  ];
  const result = await fetchAgentReply(agent, messages, PIXEL_AGENT_CHAR_MODEL);
  return result ? result.text : null;
}

app.post('/api/agent/:id/openclaw-allocate', (req, res) => {
  const id = parseInt(req.params.id);
  const agent = config.agents.find(a => a.id === id);
  if (!agent) return res.status(404).json({ error: 'Agente no encontrado' });
  agent.openclawEnabled = true;
  if (!agent.openclawAgentId) agent.openclawAgentId = 'pixel_agent_' + id;
  const body = req.body || {};
  if (body.openclawSoul != null) agent.openclawSoul = body.openclawSoul;
  if (body.openclawMemory != null) agent.openclawMemory = body.openclawMemory;
  if (body.openclawSkills != null) agent.openclawSkills = body.openclawSkills;
  persistAgents(config.agents);
  console.log(`[PixelAgent] Asignado agente ${id} -> ${agent.openclawAgentId}`);
  res.json({ success: true, openclawAgentId: agent.openclawAgentId });
});

/** 导出 SOUL.md / MEMORY.md / SKILLS.md 到 data/openclaw_export/<agentId>/，便于复制到 OpenClaw agent 目录 */
app.post('/api/agent/:id/openclaw-export', (req, res) => {
  const id = parseInt(req.params.id);
  const agent = config.agents.find(a => a.id === id);
  if (!agent) return res.status(404).json({ error: 'Agente no encontrado' });
  const agentId = getOpenClawAgentId(agent);
  const base = path.join(DATA_DIR, 'openclaw_export', agentId);
  fs.mkdirSync(base, { recursive: true });
  const soul = String(agent.openclawSoul || '').trim() || '# SOUL\n\n（在 Pixel 控制台填写人设后重新导出）\n';
  const memory = String(agent.openclawMemory || '').trim() || '# MEMORY\n\n（长期记忆、用户背景…）\n';
  const skills = String(agent.openclawSkills || '').trim() || '# SKILLS\n\n（工具与工作方式…）\n';
  const paths = [];
  for (const [file, content] of [['SOUL.md', soul], ['MEMORY.md', memory], ['SKILLS.md', skills]]) {
    const fp = path.join(base, file);
    fs.writeFileSync(fp, content, 'utf8');
    paths.push(fp);
  }
  res.json({ success: true, agentId, dir: base, paths });
});

/**
 * 仅保存文件到 data/chat_uploads/（不调 AI）。body: { filename, data }，data 为纯 base64。
 * 例：curl -X POST http://127.0.0.1:19000/api/storage/upload -H "Content-Type: application/json" -d '{"filename":"FBA198Q2760V.csv","data":"'"$(base64 -w0 file.csv)"'"}'
 */
const STORAGE_UPLOAD_MAX = 15 * 1024 * 1024;
app.post('/api/storage/upload', (req, res) => {
  try {
    const { filename, data } = req.body || {};
    if (!filename || data == null) return res.status(400).json({ error: '需要 filename + data（base64）' });
    const b64 = String(data).replace(/^data:[^;]+;base64,/, '');
    const buf = Buffer.from(b64, 'base64');
    if (!buf.length) return res.status(400).json({ error: '无效 base64' });
    if (buf.length > STORAGE_UPLOAD_MAX) return res.status(400).json({ error: '文件过大（≤15MB）' });
    const day = new Date().toISOString().slice(0, 10);
    const dir = path.join(CHAT_UPLOADS_ROOT, day);
    fs.mkdirSync(dir, { recursive: true });
    const base = sanitizeUploadBasename(filename);
    const fn = `${Date.now()}_upload_${base}`;
    const fp = path.join(dir, fn);
    fs.writeFileSync(fp, buf);
    res.json({
      ok: true,
      absolutePath: fp,
      relativeToRepo: path.relative(__dirname, fp).replace(/\\/g, '/'),
      note: '可复制 absolutePath 到资源管理器；改名 123.csv 在本地自行操作即可。'
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/**
 * 与角色对话：按优先级对接
 * 1) PIXEL_AGENT_URL — 自定义 Pixel Agent 服务 POST { agentId, agentName, message, messages, system }
 * 2) OpenClaw Gateway /v1/chat/completions（需在 openclaw 配置里开启 chatCompletions）
 * 3) One API（与导演同源）— OpenClaw 未开或失败时自动回退
 */
const MAX_CHAT_ATTACHMENTS = 8;

function buildUserChatContent(message, attachments) {
  let text = (message && String(message).trim()) || '';
  const parts = [];
  const imgs = [];
  const isTextLike = (mime, name) =>
    mime.startsWith('text/') || mime === 'application/json' || mime === 'application/csv' ||
    /\.(txt|md|csv|log|json|xml|html|htm|yml|yaml)$/i.test(String(name));
  if (Array.isArray(attachments)) {
    for (const a of attachments.slice(0, MAX_CHAT_ATTACHMENTS)) {
      if (!a || !a.data) continue;
      const mime = String(a.mime || 'application/octet-stream').split(';')[0].trim().toLowerCase();
      const name = String(a.name || 'file');
      let b64 = String(a.data).replace(/^data:[^;]+;base64,/, '');
      const buf = Buffer.from(b64, 'base64');
      if (buf.length > MAX_CHAT_ATTACHMENT_BYTES) continue;
      if (mime.startsWith('image/') && /^image\/(jpeg|png|gif|webp)$/i.test(mime)) {
        imgs.push({ type: 'image_url', image_url: { url: `data:${mime};base64,${b64}` } });
      } else if (isTextLike(mime, name)) {
        try {
          const fileBody = buf.toString('utf8').slice(0, 120000);
          text += (text ? '\n\n' : '') + `【以下为用户发送的文件「${name}」的完整内容，请直接基于该内容回复，勿回复“仅收到占位”或“收不到文件”。】\n--- 附件 ${name} ---\n${fileBody}`;
        } catch (_) {
          text += (text ? '\n\n' : '') + `（附件 ${name}，编码非 UTF-8，无法解析为文本）`;
        }
      } else {
        text += (text ? '\n\n' : '') + `（二进制附件：${name}，无法在消息内展开；请结合文字说明。）`;
      }
    }
  }
  if (!text && imgs.length) text = '（见图片）';
  if (!text && !imgs.length) text = '…';
  if (imgs.length) {
    parts.push({ type: 'text', text });
    parts.push(...imgs);
    return parts;
  }
  return text;
}

/** 从 userContent 抽出纯文本（供只读 message 字段的下游使用） */
function getUserMessageText(userContent) {
  if (typeof userContent === 'string') return userContent;
  if (Array.isArray(userContent)) {
    const textPart = userContent.find(p => p && p.type === 'text');
    return (textPart && textPart.text) ? textPart.text : '';
  }
  return '';
}

app.post('/api/agent/:id/chat', async (req, res) => {
  const id = parseInt(req.params.id);
  const agent = config.agents.find(a => a.id === id);
  if (!agent) return res.status(404).json({ error: 'Agente no encontrado' });
  const { message, history = [], model: bodyModel, attachments } = req.body || {};
  const msgStr = message != null ? String(message) : '';
  const hasAtt = Array.isArray(attachments) && attachments.some(a => a && a.data);
  if (!msgStr.trim() && !hasAtt) return res.status(400).json({ error: 'Falta message' });
  const savedFiles = persistChatAttachments(attachments, id);
  const attachmentNames = Array.isArray(attachments)
    ? attachments
      .filter(a => a && typeof a.name === 'string' && a.name.trim())
      .map(a => String(a.name).trim())
      .slice(0, 12)
    : [];
  const oneApiModel = (bodyModel && String(bodyModel).trim() && bodyModel !== 'chatgpt-test')
    ? String(bodyModel).trim()
    : PIXEL_AGENT_CHAR_MODEL;

  const openclawAgentId = getOpenClawAgentId(agent);
  const systemContent = buildAgentSystemPrompt(agent);
  let userContent = buildUserChatContent(msgStr, attachments);
  const openclawNames = savedFiles.filter(s => s.openclawWorkspaceRelative).map(s => s.openclawWorkspaceRelative);
  if (openclawNames.length) {
    const hint = '【用户上传的文件已保存到你工作区的 uploads/ 目录，可直接读取或修改，文件名：' + openclawNames.join('、') + '】\n\n';
    if (typeof userContent === 'string') {
      userContent = hint + userContent;
    } else if (Array.isArray(userContent)) {
      const textPart = userContent.find(p => p && p.type === 'text');
      if (textPart && textPart.text) textPart.text = hint + textPart.text;
    }
  }
  const userMessage = { role: 'user', content: userContent };
  const messages = [
    { role: 'system', content: systemContent },
    ...history.slice(-20).map(m => {
      const c = m.content;
      if (typeof c === 'string') return { role: m.role || 'user', content: c };
      return { role: m.role || 'user', content: JSON.stringify(c) };
    }),
    userMessage
  ];

  try {
    const result = await fetchAgentReply(agent, messages, oneApiModel);
    if (result) {
      // Persist history for UI switching (per-agent)
      try {
        const limit = parseInt(process.env.PIXEL_CHAT_HISTORY_LIMIT || '200', 10);
        const stored = readChatHistory(id);
        const userHistoryText = (msgStr || '').trim() + (attachmentNames.length ? ' [附件:' + attachmentNames.join(',') + ']' : '');
        const newEntries = [
          { role: 'user', content: userHistoryText || '…', ts: new Date().toISOString() },
          { role: 'assistant', content: result.text || '', ts: new Date().toISOString() }
        ];
        const merged = limitChatHistory([...(stored || []), ...newEntries], limit);
        writeChatHistory(id, merged);
      } catch (e) {
        console.warn('[chat_history] persist failed:', e.message);
      }
      return res.json({ text: result.text, via: result.via, savedFiles });
    }
    return res.status(503).json({
      error: 'PixelAgent: configura OPENCLAW_GATEWAY_URL + chatCompletions en OpenClaw, o ONE_API_BASE_URL+ONE_API_TOKEN, o PIXEL_AGENT_URL. Ver docs/PIXEL_AGENT.md',
      savedFiles
    });
  } catch (e) {
    console.error('[PixelAgent]', e.message);
    res.status(502).json({ error: e.message || 'PixelAgent request failed', savedFiles });
  }
});

// 获取 agent 的持久化聊天历史（用于切换选中角色时渲染）
app.get('/api/agent/:id/history', (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const limit = parseInt((req.query && req.query.limit) ? String(req.query.limit) : '50', 10);
    const stored = readChatHistory(id);
    const limited = limitChatHistory(stored, limit || 50);
    res.json({ messages: limited });
  } catch (e) {
    res.status(500).json({ error: e.message || 'history error' });
  }
});

// === 卖家授权：亚马逊 LWA（用于后续 SP-API 调用）+ receipt + token 离线账本 ===
function amazonAuthFile(sellerId) {
  return path.join(AMAZON_AUTH_DIR, `seller_${sellerId}_lwa.json`);
}

function loadAmazonAuth(sellerId) {
  try {
    const fp = amazonAuthFile(sellerId);
    const data = readJSONFile(fp);
    return data || null;
  } catch (_) {
    return null;
  }
}

function saveAmazonAuth(sellerId, auth) {
  const fp = amazonAuthFile(sellerId);
  writeJSONFile(fp, auth || {});
}

function sha256Hex(s) {
  return crypto.createHash('sha256').update(String(s)).digest('hex');
}

function computeMintAmountByGrossSales(grossSales, rate = 0.05) {
  const n = Number(grossSales);
  if (!isFinite(n) || n <= 0) return 0;
  return n * rate;
}

function normalizeReceiptBase(receipt) {
  return {
    settlementId: receipt.settlementId,
    period: receipt.period || '',
    grossSales: Number(receipt.grossSales) || 0,
    mintRate: receipt.mintRate == null ? 0.05 : Number(receipt.mintRate),
    mintAmount: Number(receipt.mintAmount) || 0,
    source: receipt.source || 'amazon'
  };
}

function makeReceiptHash(receiptWithoutHash) {
  return sha256Hex(JSON.stringify(receiptWithoutHash, Object.keys(receiptWithoutHash).sort()));
}

// 1) 生成授权链接（LWA OAuth2 Authorization Code）
app.get('/api/amazon/auth/url', (req, res) => {
  try {
    const sellerId = String((req.query && (req.query.sellerId || req.query.seller_id)) || '').trim();
    if (!sellerId) return res.status(400).json({ error: '需要 sellerId' });
    const clientId = (process.env.AMAZON_LWA_CLIENT_ID || '').trim();
    const scope = (process.env.AMAZON_LWA_SCOPE || 'sellingpartnerapi::migration').trim();
    const redirectUri = (process.env.AMAZON_LWA_REDIRECT_URI || '').trim();
    if (!clientId) return res.status(400).json({ error: '缺少 AMAZON_LWA_CLIENT_ID（.env）' });
    if (!redirectUri) return res.status(400).json({ error: '缺少 AMAZON_LWA_REDIRECT_URI（.env）' });

    const nonce = crypto.randomBytes(12).toString('hex');
    const stateObj = { sellerId, nonce };
    const state = Buffer.from(JSON.stringify(stateObj)).toString('base64');

    const url =
      'https://www.amazon.com/ap/oa?' +
      `client_id=${encodeURIComponent(clientId)}` +
      `&scope=${encodeURIComponent(scope)}` +
      `&response_type=code` +
      `&redirect_uri=${encodeURIComponent(redirectUri)}` +
      `&state=${encodeURIComponent(state)}`;

    res.json({ url, state });
  } catch (e) {
    res.status(500).json({ error: e.message || 'auth url error' });
  }
});

// 2) 回调：code -> refresh_token
app.get('/api/amazon/auth/callback', async (req, res) => {
  try {
    const code = String(req.query && req.query.code ? req.query.code : '').trim();
    const state = String(req.query && req.query.state ? req.query.state : '').trim();
    if (!code || !state) return res.status(400).json({ error: '缺少 code 或 state' });

    const clientId = (process.env.AMAZON_LWA_CLIENT_ID || '').trim();
    const clientSecret = (process.env.AMAZON_LWA_CLIENT_SECRET || '').trim();
    const redirectUri = (process.env.AMAZON_LWA_REDIRECT_URI || '').trim();
    if (!clientId || !clientSecret) return res.status(400).json({ error: '缺少 AMAZON_LWA_CLIENT_ID/AMAZON_LWA_CLIENT_SECRET（.env）' });

    let stateObj = null;
    try {
      const raw = Buffer.from(state, 'base64').toString('utf8');
      stateObj = JSON.parse(raw);
    } catch (_) {}
    const sellerId = stateObj && stateObj.sellerId ? String(stateObj.sellerId) : '';
    if (!sellerId) return res.status(400).json({ error: '无效 state（无法解析 sellerId）' });

    const tokenResp = await fetch('https://api.amazon.com/auth/o2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body:
        `grant_type=${encodeURIComponent('authorization_code')}` +
        `&code=${encodeURIComponent(code)}` +
        `&client_id=${encodeURIComponent(clientId)}` +
        `&client_secret=${encodeURIComponent(clientSecret)}` +
        `&redirect_uri=${encodeURIComponent(redirectUri)}`
    });

    const tokenJson = await tokenResp.json().catch(() => ({}));
    if (!tokenResp.ok || !tokenJson || !tokenJson.refresh_token) {
      return res.status(400).json({ error: tokenJson && tokenJson.error_description ? tokenJson.error_description : 'token exchange failed', detail: tokenJson });
    }

    saveAmazonAuth(sellerId, {
      sellerId,
      refresh_token: tokenJson.refresh_token,
      scope: tokenJson.scope || '',
      token_type: tokenJson.token_type || '',
      obtainedAt: new Date().toISOString()
    });

    res.json({ success: true, sellerId, scope: tokenJson.scope || '' });
  } catch (e) {
    res.status(500).json({ error: e.message || 'auth callback error' });
  }
});

// 3) 授权状态
app.get('/api/amazon/status/:sellerId', (req, res) => {
  try {
    const sellerId = String(req.params.sellerId);
    const auth = loadAmazonAuth(sellerId);
    res.json({ sellerId, authorized: !!auth, hasRefreshToken: !!(auth && auth.refresh_token) });
  } catch (e) {
    res.status(500).json({ error: e.message || 'status error' });
  }
});

// 4) 同步并生成 receipt（MVP：支持 testGrossSales 入参，等你接通真正 SP-API 采集逻辑即可）
app.post('/api/amazon/sync/:sellerId', async (req, res) => {
  try {
    const sellerId = String(req.params.sellerId);
    const body = req.body || {};
    if (body.testSettlementId && body.testGrossSales != null) {
      // MVP 测试模式：允许你手动传入销售额，验证“5%铸造 receipt + 离线账本”
      const settlementId = String(body.testSettlementId);
      const grossSales = Number(body.testGrossSales);
      if (!settlementId || !isFinite(grossSales) || grossSales <= 0) return res.status(400).json({ error: 'testSettlementId/testGrossSales 参数无效' });

      const receiptsObj = loadAmazonReceipts(sellerId);
      const exists = Array.isArray(receiptsObj.receipts)
        ? receiptsObj.receipts.some(r => String(r.settlementId) === settlementId)
        : false;
      if (exists) return res.json({ ok: true, skipped: true, settlementId });

      const base = {
        settlementId,
        period: String(body.period || ''),
        grossSales,
        mintRate: 0.05,
        mintAmount: computeMintAmountByGrossSales(grossSales, 0.05),
        source: 'amazon'
      };
      base.hash = makeReceiptHash(base);
      base.createdAt = new Date().toISOString();

      receiptsObj.receipts = Array.isArray(receiptsObj.receipts) ? receiptsObj.receipts : [];
      receiptsObj.receipts.push(base);
      saveAmazonReceipts(sellerId, receiptsObj);

      return res.json({ ok: true, mintedAmount: base.mintAmount, receipt: base });
    }

    const auth = loadAmazonAuth(sellerId);
    if (!auth || !auth.refresh_token) return res.status(400).json({ error: '未授权：缺少 refresh_token，请先完成授权' });

    // TODO: 这里接入真正 SP-API 拉取 settlement/payout 并计算 grossSales 的逻辑
    // 你后续只需要把以下函数替换掉即可：
    //   - fetchAmazonGrossSalesDelta(auth.refresh_token, lastSyncCursor)
    // 当前先返回“未实现”以避免误铸币。
    return res.status(501).json({
      error: 'SP-API 拉数未接入（MVP 当前仅支持 testGrossSales 模式）。',
      hint: '请先调用 POST /api/amazon/sync/:sellerId，body 传入 { testSettlementId, testGrossSales } 验证 receipt/账本流程'
    });
  } catch (e) {
    res.status(500).json({ error: e.message || 'amazon sync error' });
  }
});

// 5) 卖家钱包绑定：sellerId -> walletAddress
app.post('/api/seller/:sellerId/wallet', (req, res) => {
  try {
    const sellerId = String(req.params.sellerId);
    const walletAddress = String(req.body && (req.body.walletAddress || req.body.address || '')).trim();
    if (!sellerId) return res.status(400).json({ error: '缺少 sellerId' });
    if (!walletAddress || !/^0x[a-fA-F0-9]{40}$/.test(walletAddress)) return res.status(400).json({ error: 'walletAddress 格式无效' });

    const wallets = loadSellerWallets();
    wallets[sellerId] = { walletAddress: walletAddress.toLowerCase(), updatedAt: new Date().toISOString() };
    saveSellerWallets(wallets);
    res.json({ success: true, sellerId, walletAddress: wallets[sellerId].walletAddress });
  } catch (e) {
    res.status(500).json({ error: e.message || 'wallet bind error' });
  }
});

// 6) token 离线余额（receipts - consumed）
app.get('/api/seller/:sellerId/token-balance', (req, res) => {
  try {
    const sellerId = String(req.params.sellerId);
    const receiptsObj = loadAmazonReceipts(sellerId);
    const receipts = (receiptsObj && Array.isArray(receiptsObj.receipts)) ? receiptsObj.receipts : [];
    const minted = receipts.reduce((acc, r) => acc + (Number(r && r.mintAmount) || 0), 0);
    const consumed = getSellerTokenConsumedAmount(sellerId);
    const balance = minted - consumed;
    res.json({
      sellerId,
      mintedAmount: minted,
      consumedAmount: consumed,
      balance: balance < 0 ? 0 : balance
    });
  } catch (e) {
    res.status(500).json({ error: e.message || 'token balance error' });
  }
});

// 7) token 消费（MVP：只做离线扣减；链上 burn/treasury 接入后可替换实现）
app.post('/api/seller/:sellerId/token/consume', (req, res) => {
  try {
    const sellerId = String(req.params.sellerId);
    const body = req.body || {};
    const type = String(body.type || 'consume').trim().slice(0, 40);
    const itemId = body.itemId != null ? String(body.itemId).slice(0, 80) : '';
    const amount = Number(body.amount);
    if (!isFinite(amount) || amount <= 0) return res.status(400).json({ error: 'amount 无效' });

    const receiptsObj = loadAmazonReceipts(sellerId);
    const receipts = (receiptsObj && Array.isArray(receiptsObj.receipts)) ? receiptsObj.receipts : [];
    const minted = receipts.reduce((acc, r) => acc + (Number(r && r.mintAmount) || 0), 0);
    const consumed = getSellerTokenConsumedAmount(sellerId);
    const balance = minted - consumed;
    if (balance < amount) return res.status(400).json({ error: 'token 不足', balance, required: amount });

    const ledger = loadTokenLedger();
    if (!ledger.sellers) ledger.sellers = {};
    if (!ledger.sellers[sellerId]) ledger.sellers[sellerId] = { consumes: [] };
    if (!Array.isArray(ledger.sellers[sellerId].consumes)) ledger.sellers[sellerId].consumes = [];

    ledger.sellers[sellerId].consumes.push({
      id: 'c_' + Date.now() + '_' + crypto.randomBytes(6).toString('hex'),
      type,
      itemId,
      amount,
      createdAt: new Date().toISOString()
    });

    saveTokenLedger(ledger);
    res.json({ success: true, sellerId, amount, balanceAfter: balance - amount });
  } catch (e) {
    res.status(500).json({ error: e.message || 'consume error' });
  }
});

// === 通讯渠道：Telegram ===
const PIXEL_PUBLIC_URL = (process.env.PIXEL_PUBLIC_URL || '').replace(/\/$/, '');

/** 设置 Telegram Bot Webhook，将收到的消息转发到本服务 /webhook/telegram/:agentId。支持 body.channelTelegramBotToken，未保存时前端可传当前输入的 token。 */
app.get('/api/agent/:id/telegram-set-webhook', (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.status(405).json({ error: '请使用 POST 请求，在控制台点击「设置 Webhook」按钮', success: false });
});

app.post('/api/agent/:id/telegram-set-webhook', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const agent = config.agents && config.agents.find(a => a.id === id);
  if (!agent) return res.status(404).json({ error: 'Agente no encontrado' });
  if (String(agent.channelType || '') !== 'telegram') return res.status(400).json({ error: '该角色未配置 Telegram 渠道' });
  const tokenFromBody = (req.body && (req.body.channelTelegramBotToken || req.body.token)) ? String(req.body.channelTelegramBotToken || req.body.token).trim() : '';
  const token = tokenFromBody || (agent.channelTelegramBotToken || '').trim();
  if (!token) return res.status(400).json({ error: '请先填写 Telegram Bot Token 并点击设置 Webhook（或先保存配置后再点）' });
  if (!PIXEL_PUBLIC_URL) return res.status(400).json({ error: '请先在 .env 中配置 PIXEL_PUBLIC_URL（公网可访问的 base URL，如 https://your-domain.com）' });
  if (tokenFromBody) {
    agent.channelTelegramBotToken = tokenFromBody;
    agent.channelType = 'telegram';
    try { fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2)); persistAgents(config.agents); } catch (e) { console.warn('[telegram-set-webhook] save config', e.message); }
  }
  const webhookUrl = PIXEL_PUBLIC_URL + '/webhook/telegram/' + id;
  try {
    const r = await fetch('https://api.telegram.org/bot' + token + '/setWebhook?url=' + encodeURIComponent(webhookUrl));
    const data = await r.json().catch(() => ({}));
    if (!data.ok) return res.status(400).json({ error: data.description || 'Telegram setWebhook 失败' });
    res.json({ success: true, webhookUrl });
  } catch (e) {
    res.status(502).json({ error: e.message || '请求 Telegram API 失败' });
  }
});

/** Telegram 官方回调：收到用户消息后调用 Agent 回复并 sendMessage。必须快速返回 200。 */
app.post('/webhook/telegram/:agentId', async (req, res) => {
  const agentId = parseInt(req.params.agentId, 10);
  if (isNaN(agentId)) return res.status(200).json({ ok: true });
  const agent = config.agents && config.agents.find(a => a.id === agentId);
  if (!agent || String(agent.channelType || '') !== 'telegram' || !(agent.channelTelegramBotToken || '').trim()) {
    return res.status(200).json({ ok: true });
  }
  const token = (agent.channelTelegramBotToken || '').trim();
  const update = req.body || {};
  const message = update.message;
  if (!message || !message.chat) return res.status(200).json({ ok: true });
  const chatId = message.chat.id;
  const text = message.text && String(message.text).trim();
  if (!text) return res.status(200).json({ ok: true });
  let replyText;
  try {
    replyText = await getAgentReplyForMessage(agent, text, []);
  } catch (e) {
    console.error('[Telegram] getAgentReplyForMessage', e.message);
    replyText = '处理中出错，请稍后再试。';
  }
  if (!replyText) replyText = '处理中出错，请稍后再试。';
  try {
    await fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: replyText })
    });
  } catch (e) {
    console.error('[Telegram] sendMessage', e.message);
  }
  res.status(200).json({ ok: true });
});

/** 下载该 agent 工作区内的文件（如 uploads/123.csv）。依次查：项目 data、OPENCLAW_WORKSPACE_ROOT、当前用户 ~/.openclaw、/root/.openclaw（OpenClaw 常以 root 运行）。 */
function resolveAgentFilePath(agentId, relPath) {
  const roots = [];
  roots.push(path.join(DATA_DIR, 'agent_workspaces', 'pixel-office-' + agentId));
  if (OPENCLAW_WORKSPACE_ROOT) {
    roots.push(path.join(OPENCLAW_WORKSPACE_ROOT, 'workspace', 'pixel-office-' + agentId));
  }
  const home = process.env.HOME || process.env.USERPROFILE || '';
  if (home) {
    roots.push(path.join(home, '.openclaw', 'workspace', 'pixel-office-' + agentId));
  }
  roots.push(path.join('/root', '.openclaw', 'workspace', 'pixel-office-' + agentId));
  for (const root of roots) {
    const fp = path.join(root, relPath);
    const resolvedRoot = path.resolve(root);
    if (!path.resolve(fp).startsWith(resolvedRoot)) continue;
    try {
      if (fs.existsSync(fp) && fs.statSync(fp).isFile()) return fp;
    } catch (_) {}
  }
  return null;
}

function resolveAgentFilePathWithLog(agentId, relPath) {
  const roots = [];
  roots.push(path.join(DATA_DIR, 'agent_workspaces', 'pixel-office-' + agentId));
  if (OPENCLAW_WORKSPACE_ROOT) {
    roots.push(path.join(OPENCLAW_WORKSPACE_ROOT, 'workspace', 'pixel-office-' + agentId));
  }
  const home = process.env.HOME || process.env.USERPROFILE || '';
  if (home) {
    roots.push(path.join(home, '.openclaw', 'workspace', 'pixel-office-' + agentId));
  }
  roots.push(path.join('/root', '.openclaw', 'workspace', 'pixel-office-' + agentId));
  for (const root of roots) {
    const fp = path.join(root, relPath);
    const resolvedRoot = path.resolve(root);
    if (!path.resolve(fp).startsWith(resolvedRoot)) continue;
    try {
      const exists = fs.existsSync(fp);
      const isFile = exists && fs.statSync(fp).isFile();
      if (exists && isFile) return fp;
      if (exists) console.log('[file] not a file:', fp);
      else console.log('[file] missing:', fp);
    } catch (e) {
      console.log('[file]', fp, '->', e.code || e.message);
    }
  }
  return null;
}

app.get('/api/agent/:id/file', (req, res) => {
  const id = parseInt(req.params.id);
  const agent = config.agents.find(a => a.id === id);
  if (!agent) return res.status(404).json({ error: 'Agente no encontrado' });
  let relPath = (req.query.path || req.query.file || '').trim().replace(/\\/g, '/').replace(/`/g, '');
  if (!relPath || relPath.includes('..')) return res.status(400).json({ error: 'path inválido' });
  if (relPath.startsWith('/')) relPath = relPath.slice(1);
  let fp = resolveAgentFilePath(id, relPath);
  if (!fp) {
    console.log('[file] 404 agentId=%s relPath=%s', id, relPath);
    resolveAgentFilePathWithLog(id, relPath);
    return res.status(404).json({
      error: 'archivo no encontrado',
      hint: '请确保已运行 scripts/use-project-agent-workspace.py，使 OpenClaw 工作区指向项目 data/agent_workspaces，这样 agent 创建的文件才能被下载。'
    });
  }
  try {
    const name = path.basename(fp);
    const ext = path.extname(name).toLowerCase();
    const mime = ext === '.csv' ? 'text/csv' : ext === '.json' ? 'application/json' : ext === '.txt' || ext === '.md' ? 'text/plain' : 'application/octet-stream';
    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Disposition', 'attachment; filename="' + name.replace(/"/g, '%22') + '"');
    res.sendFile(path.resolve(fp), (err) => {
      if (err && !res.headersSent) res.status(500).json({ error: err.message });
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/messages', (req, res) => {
  const messages = {};
  const agentIds = (config.agents || [])
    .filter(a => a && a.active !== false && a.id !== undefined && a.id !== null)
    .map(a => parseInt(a.id, 10))
    .filter(n => !isNaN(n))
    .sort((a, b) => a - b);
  for (const id of agentIds) {
    try {
      messages[id] = fs.readFileSync(agentMessagePath(id), 'utf8');
    } catch (e) {
      messages[id] = "";
    }
  }
  res.json(messages);
});

// API para guardar mapa de colisiones
app.post('/api/collision', (req, res) => {
  try {
    persistMapData({ collision: req.body });
    console.log('Collision map saved');
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// API para guardar salas
app.post('/api/rooms', (req, res) => {
  try {
    const updated = persistMapData({ rooms: req.body });
    if (Array.isArray(updated.rooms)) {
      config.rooms = updated.rooms;
    }
    console.log('Rooms saved');
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});
app.get('/api/collision', (req, res) => {
  try {
    const mapData = loadMapData();
    if (!mapData || !mapData.collision) {
      throw new Error('Mapa no disponible');
    }
    res.json(mapData.collision);
  } catch (e) {
    res.status(500).json({ error: e.message || 'Mapa no disponible' });
  }
});

// API para obtener salas
app.get('/api/rooms', (req, res) => {
  try {
    const mapData = loadMapData();
    if (mapData && Array.isArray(mapData.rooms)) {
      return res.json(mapData.rooms);
    }
  } catch (e) {
    // ignore and fallback below
  }
  res.json(config.rooms.map(r => ({ name: r.name, x: r.x, y: r.y, tiles: [] })));
});

// AI 代理：使用 .env 中的 ONE_API 或 PIXEL_GEMINI_API_KEY，供测试/统一分发
const ONE_API_BASE = process.env.ONE_API_BASE_URL || '';
const ONE_API_TOKEN = process.env.ONE_API_TOKEN || '';
const PIXEL_GEMINI_API_KEY = process.env.PIXEL_GEMINI_API_KEY || '';

// 从 OpenAI/One API 格式的响应里取出纯文本（content 可能是 string 或 array）
function getTextFromOpenAIResponse(data) {
  const msg = data.choices && data.choices[0] && data.choices[0].message;
  if (!msg) return null;
  const content = msg.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    const part = content.find(p => p && (p.text || (p.type === 'text' && p.content)));
    return part ? (part.text || part.content || '') : content.map(p => p.text || p.content || '').filter(Boolean).join('');
  }
  return null;
}

function oneApiUrl(base) {
  const b = (base || '').replace(/\/$/, '');
  return b.endsWith('/v1') ? b + '/chat/completions' : b + '/v1/chat/completions';
}

app.post('/api/ai/generate', async (req, res) => {
  const { command, systemPrompt, model, apiKey: userApiKey } = req.body || {};
  if (!command || !systemPrompt) {
    return res.status(400).json({ error: 'Missing command or systemPrompt' });
  }
  const modelName = model || 'gemini-2.0-flash';
  const openAIModel = modelName === 'chatgpt-test' ? 'gpt-4o' : modelName;

  // 测试使用 ChatGPT：用户填的是 One API token 时走 One API，否则直连 OpenAI
  if (userApiKey && typeof userApiKey === 'string' && (modelName === 'chatgpt-test' || openAIModel === 'gpt-4o' || openAIModel === 'gpt-4o-mini')) {
    const token = userApiKey.trim();
    if (ONE_API_BASE) {
      try {
        const url = oneApiUrl(ONE_API_BASE);
        const response = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify({
            model: openAIModel,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: command }
            ],
            temperature: 0.1
          })
        });
        const raw = await response.text();
        if (!response.ok) {
          console.error('One API (user token) error:', response.status, raw.slice(0, 300));
          return res.status(response.status).json({ error: raw || 'One API error' });
        }
        let data;
        try { data = JSON.parse(raw); } catch (e) {
          console.error('One API (user token) invalid JSON:', raw.slice(0, 200));
          return res.status(502).json({ error: 'One API returned non-JSON' });
        }
        const text = getTextFromOpenAIResponse(data);
        if (text == null || (typeof text === 'string' && !text.trim())) {
          console.error('One API (user token) empty content. Response:', JSON.stringify(data).slice(0, 500));
          return res.status(502).json({ error: 'Model returned empty response. Check One API channel and model name.' });
        }
        return res.json({ text });
      } catch (e) {
        console.error('One API (user token) request failed:', e.message);
        return res.status(502).json({ error: e.message || 'Proxy error' });
      }
    }
    try {
      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          model: openAIModel,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: command }
          ],
          temperature: 0.1
        })
      });
      if (!response.ok) {
        const errText = await response.text();
        console.error('OpenAI user-key error:', response.status, errText.slice(0, 200));
        return res.status(response.status).json({ error: errText || 'OpenAI error' });
      }
      const data = await response.json();
      const text = getTextFromOpenAIResponse(data);
      if (text == null || (typeof text === 'string' && !text.trim())) {
        console.error('OpenAI user-key empty content. Response:', JSON.stringify(data).slice(0, 500));
        return res.status(502).json({ error: 'Model returned empty response' });
      }
      return res.json({ text });
    } catch (e) {
      console.error('OpenAI request failed:', e.message);
      return res.status(502).json({ error: e.message || 'Proxy error' });
    }
  }

  if (ONE_API_BASE && ONE_API_TOKEN) {
    try {
      const url = oneApiUrl(ONE_API_BASE);
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${ONE_API_TOKEN}`
        },
        body: JSON.stringify({
          model: modelName,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: command }
          ],
          temperature: 0.1
        })
      });
      const raw = await response.text();
      if (!response.ok) {
        console.error('One API error:', response.status, raw.slice(0, 300));
        return res.status(response.status).json({ error: raw || 'One API error' });
      }
      let data;
      try { data = JSON.parse(raw); } catch (e) {
        return res.status(502).json({ error: 'One API returned non-JSON' });
      }
      const text = getTextFromOpenAIResponse(data);
      if (text == null || (typeof text === 'string' && !text.trim())) {
        return res.status(502).json({ error: 'Model returned empty response' });
      }
      return res.json({ text });
    } catch (e) {
      console.error('One API request failed:', e.message);
      return res.status(502).json({ error: e.message || 'Proxy error' });
    }
  }

  if (PIXEL_GEMINI_API_KEY && modelName.indexOf('gemini') !== -1) {
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${PIXEL_GEMINI_API_KEY}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: command }] }],
            systemInstruction: { parts: [{ text: systemPrompt }] },
            generationConfig: { responseMimeType: 'application/json', temperature: 0.1 }
          })
        }
      );
      if (!response.ok) {
        const errText = await response.text();
        console.error('Gemini error:', response.status, errText);
        return res.status(response.status).json({ error: errText || 'Gemini error' });
      }
      const data = await response.json();
      const text = data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts && data.candidates[0].content.parts[0] && data.candidates[0].content.parts[0].text;
      if (text == null) return res.status(502).json({ error: 'Invalid Gemini response' });
      return res.json({ text });
    } catch (e) {
      console.error('Gemini request failed:', e.message);
      return res.status(502).json({ error: e.message || 'Proxy error' });
    }
  }

  return res.status(503).json({ error: 'No AI key configured. Set ONE_API_BASE_URL+ONE_API_TOKEN or PIXEL_GEMINI_API_KEY in .env' });
});

// 告知前端是否可使用服务端密钥（不暴露密钥本身）
app.get('/api/ai/available', (req, res) => {
  const available = !!(ONE_API_BASE && ONE_API_TOKEN) || !!PIXEL_GEMINI_API_KEY;
  res.json({ available });
});

app.use((req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Pixel Office v3 en http://0.0.0.0:${PORT}`);
  console.log('Agentes activos:', config.agents.filter(a => a.active).map(a => a.name).join(', '));
});
