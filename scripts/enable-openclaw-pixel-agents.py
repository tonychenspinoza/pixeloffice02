#!/usr/bin/env python3
"""
在 root 的 OpenClaw 上：开启 chatCompletions；注册 pixel_agent_0..5。
需 sudo 运行：sudo python3 scripts/enable-openclaw-pixel-agents.py
"""
import json
import os
import shutil
import argparse

CONFIG = "/root/.openclaw/openclaw.json"
BASE = "/root/.openclaw"
DEFAULT_MODEL = "openai-codex/gpt-5.3-codex"

SOUL = """# Pixel Office 角色

你在 Pixel Office 虚拟办公室里扮演一名同事。回复简短、口语化，可适当用中文或用户使用的语言。
"""

def name_for_idx(i: int) -> str:
    if i == 0:
        return "Pixel-Dustin"
    if i == 1:
        return "Pixel-Pep"
    return f"Pixel-Agent{i+1}"


def main():
    ap = argparse.ArgumentParser(description="Enable OpenClaw gateway and pre-provision pixel_agent_0..N-1")
    ap.add_argument("--count", type=int, default=6, help="How many agents to provision (default: 6)")
    args = ap.parse_args()
    count = max(1, int(args.count))

    if not os.path.isfile(CONFIG):
        print("未找到", CONFIG)
        return 1
    with open(CONFIG, "r", encoding="utf-8") as f:
        cfg = json.load(f)

    g = cfg.setdefault("gateway", {})
    g.setdefault("http", {})["endpoints"] = {"chatCompletions": {"enabled": True}}
    print("已设置 gateway.http.endpoints.chatCompletions.enabled = true")

    alist = cfg.setdefault("agents", {}).setdefault("list", [])
    existing = {a.get("id") for a in alist}
    for idx in range(count):
        aid = f"pixel_agent_{idx}"
        name = name_for_idx(idx)
        if aid in existing:
            print("已存在 agent:", aid)
            continue
        ws = f"{BASE}/workspace/pixel-office-{idx}"
        adir = f"{BASE}/agents/{aid}/agent"
        os.makedirs(ws, exist_ok=True)
        os.makedirs(adir, exist_ok=True)
        soul_path = os.path.join(adir, "SOUL.md")
        if not os.path.isfile(soul_path):
            with open(soul_path, "w", encoding="utf-8") as sf:
                sf.write(SOUL + f"\n## 角色名\n{name}\n")
        entry = {
            "id": aid,
            "name": name,
            "workspace": ws,
            "agentDir": adir,
            "model": DEFAULT_MODEL,
        }
        alist.append(entry)
        print("已添加 agent:", aid, "->", ws)

    with open(CONFIG, "w", encoding="utf-8") as f:
        json.dump(cfg, f, indent=2, ensure_ascii=False)
        f.write("\n")
    print("已写回", CONFIG)
    tok = (cfg.get("gateway") or {}).get("auth", {}).get("token", "")
    env_line = f'OPENCLAW_TOKEN={tok}\n'
    env_file = os.path.join(os.path.dirname(os.path.dirname(__file__)), ".env")
    if tok and os.path.isfile(env_file):
        with open(env_file, "r", encoding="utf-8") as f:
            lines = f.readlines()
        out = []
        seen = False
        for line in lines:
            if line.startswith("OPENCLAW_TOKEN="):
                out.append(env_line)
                seen = True
            else:
                out.append(line)
        if not seen:
            out.append("\n# OpenClaw Gateway Bearer（与 gateway.auth.token 一致）\n")
            out.append(env_line)
        with open(env_file, "w", encoding="utf-8") as f:
            f.writelines(out)
        print("已更新 pixel-office/.env 中的 OPENCLAW_TOKEN")
    print("\n请重启 OpenClaw Gateway，例如：")
    print("  sudo systemctl restart openclaw-gateway   # 若用 systemd")
    print("  或结束进程后重新 openclaw-gateway")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
