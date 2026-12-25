"""离线检索 1,000 份 GLSL 图形学研究（GLSL Studies，MIT License, Copyright (c) 2026 Gökay Aydoğan）。
不联网、只用标准库。定位到候选条目后，打开对应固定提交的源码提炼数学模型与光学机制，再转译为 TSL/WGSL 或 Blender 贴图/节点，切勿生搬片元代码。
用法：
  python -X utf8 desktop/tools/shader_lookup.py "caustic"
  python -X utf8 desktop/tools/shader_lookup.py "iridescent scales" --limit 8
  python -X utf8 desktop/tools/shader_lookup.py --group showcases/water --limit 15
  python -X utf8 desktop/tools/shader_lookup.py --list-groups
"""
import argparse
import json
import re
import sys
from collections import Counter
from pathlib import Path
from urllib.parse import quote

HERE = Path(__file__).resolve().parent
INDEX = next((p for p in (HERE / "shader-index.md", HERE.parent / "references" / "shader-index.md") if p.is_file()), None)
SOURCE = "https://github.com/gokayfem/glsl-studies/blob/"

# 英文同义词族（含水族箱常见光学、生物、水体、造景词条）
GROUPS = """
iridescent iridescence interference dichroic anodized thinfilm nacre pearl pearlescent
scale scales fish fin gill skin dermis
feather feathers plumage barbule barbules
fur fuzz fibre fiber strands fibres fibers
caustic caustics refraction refractive dispersion prism snell fresnel
water ocean sea pond river stream liquid fluid underwater
foam whitewater froth bubble bubbles spray splash ripples ripple wave waves wake
moss lichen algae kelp seaweed seagrass plant plants foliage leaf leaves fern frond
coral anemone reef polyp sponge marine fungi
wood driftwood bark timber grain log branch
rock stone pebble pebbles gravel sand sediment silt soil cliff mineral strata
brushed machined lathe turned
metal metalwork metals metallic foil silver chrome
powder pollen dust granular particulate plankton
cloth fabric textile textiles weave knit
flower petals bloom petal blossom lily lotus
concrete architecture architectural facade construction
smoke fog haze mist shaft volumetric godray sunbeam
flock flocking murmuration swarm school boids
gear gears gearwheel meshing
rust corrosion weathering wear grime
neon plasma glow bioluminescence bioluminescent
motion locomotion swim swimming undulation
refraction glass dielectric refract
scattering scatter translucency translucent subsurface sss backlit backlight
rotor blades iris
crowd collective swarm
clockwork clock gear watch
"""

# 常用中文检索词到英文关键词的轻量映射，方便直接用中文查
ZH_ALIASES = {
    "焦散": "caustic",
    "鱼鳞": "scales",
    "鳞片": "scales",
    "虹彩": "iridescence",
    "干涉": "interference",
    "水波": "water wave",
    "涟漪": "ripple",
    "白沫": "foam",
    "泡沫": "foam",
    "气泡": "bubble",
    "水草": "plant leaf",
    "叶片": "leaf",
    "叶脉": "vein leaf",
    "苔藓": "moss",
    "青苔": "moss",
    "珊瑚": "coral",
    "海葵": "anemone",
    "沉木": "wood bark",
    "树皮": "bark",
    "岩石": "rock stone",
    "卵石": "pebble",
    "底砂": "sand",
    "次表面": "subsurface",
    "透光": "translucent backlit",
    "折射": "refraction",
    "体积光": "fog shaft",
    "水雾": "fog haze",
    "群游": "flock swarm",
    "露珠": "droplet dew",
}


def tokens(value):
    for zh, en in ZH_ALIASES.items():
        if zh in value:
            value = value.replace(zh, f" {en} ")
    value = re.sub(r"([a-z])([A-Z])", r"\1 \2", value)
    return re.findall(r"[a-z]+|[0-9]+", value.lower())


def records():
    if INDEX is None:
        raise SystemExit("缺少 shader-index.md，请确保它与 shader_lookup.py 位于同一目录。")
    body = INDEX.read_text(encoding="utf-8")
    rev = re.search(r"Revision .([0-9a-f]{40}).", body)
    rows = [line.split("\t", 1) for line in body.splitlines() if ".glsl\t" in line]
    if not rev or len(rows) != 1000 or len({p for p, _ in rows}) != 1000:
        raise SystemExit("shader-index.md 条目不完整或被修改，期望恰好 1000 条。")
    if any(not re.fullmatch(r"[\w/-]+\.glsl", p) or p.startswith("/") for p, _ in rows):
        raise SystemExit("shader-index.md 中存在非法路径。")
    return rev[1], rows


def list_groups():
    _, rows = records()
    counts = Counter()
    for path, _ in rows:
        parts = path.split("/")
        key = "/".join(parts[:2]) if parts[0] == "showcases" else parts[0]
        counts[key] += 1
    return sorted(counts.items())


def lookup(query, group="", limit=6):
    revision, rows = records()
    terms = list(dict.fromkeys(tokens(query)))
    families = [set(line.split()) for line in GROUPS.splitlines() if line.strip()]
    alternatives = {t: set().union(*(s for s in families if t in s)) for t in terms}
    candidates = []
    for path, title in rows:
        if group and not path.startswith(group.rstrip("/") + "/"):
            continue
        words = set(tokens(title + " " + Path(path).stem))
        section = set(tokens(str(Path(path).parent)))
        points = sum(
            10 if t in words else
            4 if alternatives[t] & words else
            3 if t in section else
            1 if alternatives[t] & section else 0
            for t in terms
        )
        if terms and not points:
            continue
        if query and query.casefold() in path.casefold().split("/")[:-1]:
            points += 50
        if terms and " ".join(terms) in " ".join(tokens(title)):
            points += 20
        if query and (query.casefold() == title.casefold() or query == path):
            points += 100
        candidates.append((-points, path, title))
    for _, path, title in sorted(candidates)[:limit]:
        items = [path]
        if path == "showcases/sdf2d/fn-121-jfaStep2D.glsl":
            items.append(path[:-5] + "-buffer-a.glsl")
        yield dict(
            title=title,
            path=path,
            revision=revision,
            sources=[SOURCE + revision + "/" + quote(item) for item in items],
        )


def main(argv=None):
    cmd = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    cmd.add_argument("keywords", nargs="*")
    cmd.add_argument("--group", default="", help="按路径前缀筛选，如 fluids、plants、showcases/water")
    cmd.add_argument("--limit", type=int, default=6)
    cmd.add_argument("--json", action="store_true")
    cmd.add_argument("--list-groups", action="store_true", help="列出全部类目及条目数")
    args = cmd.parse_args(argv)
    if args.list_groups:
        groups = list_groups()
        if args.json:
            print(json.dumps(dict(groups), ensure_ascii=False, indent=2))
        else:
            for k, n in groups:
                print(f"{k:28s} {n:4d}")
        return 0
    if not (args.keywords or args.group) or not 1 <= args.limit <= 1000:
        cmd.error("请提供关键词或 --group，且 --limit 在 1 到 1000 之间。")
    hits = list(lookup(" ".join(args.keywords), args.group, args.limit))
    if args.json:
        print(json.dumps(hits, ensure_ascii=False, indent=2))
    elif hits:
        for hit in hits:
            print(hit["title"], hit["path"], *hit["sources"], sep="\n  ")
    else:
        print("未命中。请换用材质、光学现象或运动机制关键词。", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
