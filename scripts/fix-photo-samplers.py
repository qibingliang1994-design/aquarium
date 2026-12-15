"""将全部照片皮鱼 GLB 的 sampler 环绕模式设为 CLAMP_TO_EDGE (33071)。

仅修改含 _FIN 属性的照片皮鱼 GLB 的 JSON chunk（4 字节空格对齐并更新总长度），
原样保留 BIN chunk 字节，不重压缩贴图或改动任何网格顶点。
"""

import json
import struct
from pathlib import Path

CLAMP_TO_EDGE = 33071
SPECIES_DIR = Path(__file__).resolve().parents[1] / "public" / "fish-models" / "species"


def fix_glb_samplers(path: Path) -> bool:
    """为单个照片皮鱼 GLB 的 samplers 设置 CLAMP_TO_EDGE，若有修改返回 True。"""
    raw = path.read_bytes()
    if raw[:4] != b"glTF":
        return False
    json_len, json_type = struct.unpack_from("<II", raw, 12)
    if json_type != 0x4E4F534A:
        return False
    gltf = json.loads(raw[20 : 20 + json_len].decode("utf-8"))

    has_fin = any(
        "_FIN" in prim.get("attributes", {})
        for mesh in gltf.get("meshes", [])
        for prim in mesh.get("primitives", [])
    )
    if not has_fin:
        return False

    samplers = gltf.get("samplers")
    if not samplers:
        return False

    changed = False
    for s in samplers:
        if s.get("wrapS") != CLAMP_TO_EDGE or s.get("wrapT") != CLAMP_TO_EDGE:
            s["wrapS"] = CLAMP_TO_EDGE
            s["wrapT"] = CLAMP_TO_EDGE
            changed = True

    if not changed:
        return False

    new_json = json.dumps(gltf, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    pad = (-len(new_json)) % 4
    if pad:
        new_json += b" " * pad

    bin_chunk = raw[20 + json_len :]
    total_len = 12 + 8 + len(new_json) + len(bin_chunk)
    out = bytearray()
    out += struct.pack("<III", 0x46546C67, 2, total_len)
    out += struct.pack("<II", len(new_json), 0x4E4F534A)
    out += new_json
    out += bin_chunk
    path.write_bytes(bytes(out))
    return True


def main() -> None:
    updated = []
    for glb_path in sorted(SPECIES_DIR.glob("*.glb")):
        if fix_glb_samplers(glb_path):
            updated.append(glb_path.name)
    print(f"Updated {len(updated)} photo-fish GLB samplers to CLAMP_TO_EDGE: {updated}")


if __name__ == "__main__":
    main()
