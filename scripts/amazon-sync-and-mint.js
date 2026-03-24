/**
 * Amazon 同步 worker（MVP：只负责触发服务端 receipt 计算接口）
 *
 * 你接入真正 SP-API 拉取 settlement/payout 之后，只需要在 server.js 的
 * /api/amazon/sync/:sellerId 里替换“未接入”逻辑即可；该脚本依然可用。
 *
 * 用法：
 *   node scripts/amazon-sync-and-mint.js [sellerId]
 *
 * 默认会读取 data/amazon_auth/ 目录里已授权的 seller 文件并逐个触发。
 */
const fs = require('fs');
const path = require('path');

const PIXEL_DATA_DIR = process.env.PIXEL_DATA_DIR || './data';
const BASE_URL = process.env.PIXEL_BASE_URL || 'http://127.0.0.1:19000';

const AMAZON_AUTH_DIR = path.join(path.resolve(process.cwd(), PIXEL_DATA_DIR), 'amazon_auth');

function listSellerIds() {
  try {
    if (!fs.existsSync(AMAZON_AUTH_DIR)) return [];
    const files = fs.readdirSync(AMAZON_AUTH_DIR);
    const ids = files
      .map(f => {
        const m = String(f).match(/^seller_(.+)_lwa\.json$/);
        return m ? m[1] : null;
      })
      .filter(Boolean);
    return ids;
  } catch (_) {
    return [];
  }
}

async function postJSON(url, body) {
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {})
  });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) {}
  return { status: r.status, ok: r.ok, json, raw: text };
}

async function main() {
  const argSellerId = process.argv[2] ? String(process.argv[2]) : '';
  const sellerIds = argSellerId ? [argSellerId] : listSellerIds();

  if (!sellerIds.length) {
    console.log('[amazon-sync-and-mint] no authorized seller found under:', AMAZON_AUTH_DIR);
    return;
  }

  console.log('[amazon-sync-and-mint] sellers to sync:', sellerIds.join(', '));

  for (const sellerId of sellerIds) {
    try {
      const url = `${BASE_URL}/api/amazon/sync/${encodeURIComponent(sellerId)}`;
      console.log('[amazon-sync-and-mint] sync seller:', sellerId);
      const r = await postJSON(url, {});
      console.log('[amazon-sync-and-mint] status:', r.status, 'result:', r.json || r.raw.slice(0, 200));
    } catch (e) {
      console.error('[amazon-sync-and-mint] failed seller:', sellerId, e && e.message ? e.message : e);
    }
  }
}

main().catch(e => {
  console.error(e);
  process.exit(1);
});

