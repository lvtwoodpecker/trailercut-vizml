"""Build the code half of the public site: the four pages with their config, scripts, styles and the TrailerScope table.

The public site is split in two Cloudflare Pages projects. This half (about 1.5 MB, all from git) is what changes
often, so a GitHub Action builds and deploys it on every push (.github/workflows/deploy.yml). The heavy half
(thumbnail sheets, per-trailer page data, video/: about 4.3 GB, none of it in git) lives in
the assets project and only changes when the pipeline is rerun (scripts/deploy_assets.sh). The pages find it
through window.SITE, which this writes into each page at its <!-- site-config --> marker:
  frames  thumbnail sheets      data  page data (index.json, rq1.json, {id}.json)      assets  root (video/)
With --assets "" everything is local (site_build uses that for the single-folder build).

Standard library only, so it runs anywhere without the data or the project's packages.

  python -m trailercut.site_code [--out site_code] [--assets https://what-makes-the-cut-assets.pages.dev/]
"""
import argparse
import json
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
VIZ = ROOT / "viz"
ASSETS = "https://what-makes-the-cut-assets.pages.dev/"
PAGES = ["index.html", "findings.html", "trailerScope.html", "about.html", "features.html", "trailerView.html"]
MARK = "<!-- site-config -->"
# the Trailer View used to be the home page: send its old links (/?id=...) on
HOP = '<script>if (new URLSearchParams(location.search).get("id")) location.replace("/trailerView.html" + location.search);</script>'
REDIRECTS = "/about2.html /about.html 301\n/about2 /about 301\n/rq1.html / 301\n/rq1 / 301\n/rq2/overview.html /trailerScope.html 301\n/rq2/overview /trailerScope 301\n"


def config(assets):
    return dict(mode="public", frames=f"{assets}thumbs/", data=f"{assets}data/", assets=assets)


def build(out, assets=ASSETS):
    """Write the pages, js/, styles/ and _redirects into out (the folder may also hold the heavy files)."""
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    tag = f"<script>window.SITE = {json.dumps(config(assets))};</script>"
    for name in PAGES:
        page = (VIZ / name).read_text()
        if MARK in page:
            page = page.replace(MARK, tag)
        if name == "index.html":
            page = page.replace("<head>", "<head>\n  " + HOP, 1)
        (out / name).write_text(page)
    for d in ["js", "styles"]:
        shutil.rmtree(out / d, ignore_errors=True)
        shutil.copytree(VIZ / d, out / d)
    (out / "_redirects").write_text(REDIRECTS)
    # RQ2's table is in git, so it ships with the code and a clustering rerun goes out with the next push
    table = ROOT / "data" / "features" / "clusters.csv"
    (out / "data" / "features").mkdir(parents=True, exist_ok=True)
    shutil.copy(table, out / "data" / "features" / "clusters.csv")
    # each TrailerScope map's features with a label and plain description (cluster.py), for a features-by-family table
    groups = ROOT / "data" / "features" / "feature_groups.json"
    if groups.exists():
        shutil.copy(groups, out / "data" / "features" / "feature_groups.json")
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="site_code")
    ap.add_argument("--assets", default=ASSETS, help='URL of the assets project ("" = heavy files in the same folder)')
    a = ap.parse_args()
    out = build(ROOT / a.out, a.assets)
    size = sum(p.stat().st_size for p in out.rglob("*") if p.is_file())
    print(f"-> {out} ({size / 1e6:.1f} MB, assets from {a.assets or 'the same folder'})")


if __name__ == "__main__":
    main()
