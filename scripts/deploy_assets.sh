#!/usr/bin/env bash
# Deploy the heavy half of the public site (thumbnail sheets, per-trailer page data, video/) to its
# own Cloudflare Pages project. Run after `python -m trailercut.site_build` whenever the pipeline output changed;
# the code half deploys itself from GitHub (.github/workflows/deploy.yml, trailercut/site_code.py).
# Only changed files are uploaded, so a rerun after small changes takes seconds.
#
#   scripts/deploy_assets.sh            # needs a Cloudflare login (npx wrangler login) and a built site/
set -euo pipefail
cd "$(dirname "$0")/.."
SRC=site
OUT=$(mktemp -d)
trap 'rm -rf "$OUT"' EXIT
[ -d "$SRC/thumbs" ] && [ -f "$SRC/data/index.json" ] || { echo "build the site first: python -m trailercut.site_build"; exit 1; }

# hard links: no copy of the 4 GB; data/features/ (the RQ2 table) ships with the code instead
python3 - "$SRC" "$OUT" <<'EOF'
import os, sys
from pathlib import Path
src, out = Path(sys.argv[1]), Path(sys.argv[2])
n = 0
for d in ["thumbs", "video", "data"]:
    for p in (src / d).rglob("*"):
        if p.is_file() and "features" not in p.relative_to(src).parts:
            q = out / p.relative_to(src)
            q.parent.mkdir(parents=True, exist_ok=True)
            os.link(p, q)
            n += 1
(out / "_headers").write_text("/*\n  Access-Control-Allow-Origin: *\n/thumbs/*\n  Cache-Control: public, max-age=86400\n/video/*\n  Cache-Control: public, max-age=86400\n")
print(f"{n} files staged")
EOF
npx wrangler pages deploy "$OUT" --project-name what-makes-the-cut-assets --branch main --commit-dirty=true
