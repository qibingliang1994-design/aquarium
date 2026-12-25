"""小样贴图：标准输入一行一个 JSON（src 或 glb、out、size、quality、alpha、linear），缩小后存成 WebP。由 build.mjs 调用。"""
import io
import json
import struct
import sys
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image


def glb_image(path):
    """取 GLB 里的第一张图。"""
    raw = open(path, "rb").read()
    n = struct.unpack_from("<I", raw, 12)[0]
    gltf = json.loads(raw[20 : 20 + n])
    view = gltf["bufferViews"][gltf["images"][0]["bufferView"]]
    start = 28 + n + view.get("byteOffset", 0)
    return Image.open(io.BytesIO(raw[start : start + view["byteLength"]]))


def shrink(im, size, linear):
    """颜色在线性光里缩小：直接缩 sRGB 会整体偏暗、饱和处发灰。透明度先预乘，免得透明底色渗进鳍边。"""
    a = np.asarray(im.convert("RGBA"), np.float32) / 255
    rgb, alpha = a[..., :3], a[..., 3:]
    if linear:
        rgb = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
    planes = [rgb[..., i] * alpha[..., 0] for i in range(3)] + [alpha[..., 0]]
    small = [np.asarray(Image.fromarray(p.astype(np.float32)).resize(size, Image.LANCZOS)) for p in planes]
    alpha = np.clip(small[3], 0, 1)
    rgb = np.clip(np.stack(small[:3], -1) / np.maximum(alpha, 1e-3)[..., None], 0, 1)
    if linear:
        rgb = np.where(rgb <= 0.0031308, rgb * 12.92, 1.055 * rgb ** (1 / 2.4) - 0.055)
    out = np.concatenate([rgb, alpha[..., None]], -1)
    out = Image.fromarray(np.round(out * 255).astype(np.uint8), "RGBA")
    return out if im.mode == "RGBA" else out.convert("RGB")


def run(line):
    job = json.loads(line)
    im = glb_image(job["glb"]) if "glb" in job else Image.open(job["src"])
    k = job["size"] / max(im.size)
    size = (round(im.width * k), round(im.height * k))
    small = shrink(im, size, job.get("linear", True))
    small.save(job["out"], "WEBP", quality=job["quality"], alpha_quality=job.get("alpha", 100), method=6)


if __name__ == "__main__":
    with ThreadPoolExecutor(4) as pool:      # 解码、缩放和编码都不占 GIL；再多只会撑大内存
        list(pool.map(run, sys.stdin.read().splitlines()))
