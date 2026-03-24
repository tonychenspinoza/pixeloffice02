#!/usr/bin/env python3
"""
把 OpenClaw 里 pixel_agent_0..5 的 workspace 改为本项目下的 data/agent_workspaces/pixel-office-N，
这样对话框上传的文件（落在该目录的 uploads/ 下）agent 能直接看到并修改。
需 sudo 运行：sudo python3 scripts/use-project-agent-workspace.py
"""
import json
import os
import argparse

CONFIG = "/root/.openclaw/openclaw.json"
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(SCRIPT_DIR)


def main():
    ap = argparse.ArgumentParser(description="Point pixel_agent_0..N-1 workspace to this project's data/agent_workspaces/")
    ap.add_argument("--count", type=int, default=6, help="How many agents to update (default: 6)")
    args = ap.parse_args()
    count = max(1, int(args.count))

    if not os.path.isfile(CONFIG):
        print("未找到", CONFIG, "，请先部署 OpenClaw 并运行 enable-openclaw-pixel-agents.py")
        return 1
    with open(CONFIG, "r", encoding="utf-8") as f:
        cfg = json.load(f)
    alist = cfg.get("agents", {}).get("list", [])
    updated = 0
    for i in range(count):
        aid = f"pixel_agent_{i}"
        ws = os.path.join(PROJECT_ROOT, "data", "agent_workspaces", f"pixel-office-{i}")
        os.makedirs(ws, exist_ok=True)
        os.makedirs(os.path.join(ws, "uploads"), exist_ok=True)
        for a in alist:
            if a.get("id") == aid:
                old_ws = a.get("workspace", "")
                a["workspace"] = ws
                if old_ws != ws:
                    updated += 1
                    print("  ", aid, "->", ws)
                break
    if updated:
        with open(CONFIG, "w", encoding="utf-8") as f:
            json.dump(cfg, f, indent=2, ensure_ascii=False)
            f.write("\n")
        print("已写回", CONFIG, "，请重启 OpenClaw Gateway。")
    else:
        print("workspace 已指向项目内 data/agent_workspaces/，无需变更。")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
