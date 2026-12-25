#!/usr/bin/env python3
"""
Gemini Nano Banana 3 Championship Arena Playmat Generator for Poke Forge.
Generates a 16:9 2K full-bleed overhead woven tournament playmat master to
art/masters/stadium-mat.png.
"""
import base64
import os
import sys
import time
from pathlib import Path
from google import genai

REPO_ROOT = Path(__file__).resolve().parents[2]
ENV_PATH = REPO_ROOT / ".env"
MASTER_PATH = REPO_ROOT / "art" / "masters" / "stadium-mat.png"
MASTER_PATH.parent.mkdir(parents=True, exist_ok=True)


def load_env(path: Path) -> None:
    if not path.exists():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ[k.strip()] = v.strip().strip('"').strip("'")


PROMPT = (
    "Ultra-crisp full-bleed top-down orthographic overhead background surface of a luxury championship "
    "tournament battle playmat filling 100 percent of the 16:9 frame edge-to-edge. "
    "Rich velvety deep ruby-crimson upper half transitioning cleanly into vibrant deep sapphire-cobalt "
    "lower half across a sleek, razor-straight luminous cyan-white horizontal center horizon energy line. "
    "Dead-center on the horizontal horizon line sits an iconic symmetrical glowing circular championship "
    "arena ring with refined concentric brushed-metallic gold and luminous electric-cyan accent arcs, "
    "perfectly balanced left-to-right. "
    "Subtle premium woven neoprene tournament fabric micro-texture across the entire surface, overlaid with "
    "delicate, clean, low-contrast futuristic hexagonal circuit-arena geometry and gentle sweeping stadium "
    "floodlight beams radiating softly from the center. "
    "Calm, clean, richly darkened outer corners providing high visual contrast behind tabletop cards. "
    "Strictly flat overhead orthographic 2D surface view, completely wordless and untitled, edge-to-edge full-bleed."
)


def main() -> int:
    load_env(ENV_PATH)
    if not os.environ.get("GEMINI_API_KEY"):
        print("ERROR: GEMINI_API_KEY not found", file=sys.stderr)
        return 1

    client = genai.Client(http_options={"api_version": "v1beta", "timeout": 300_000})
    t0 = time.time()
    interaction = client.interactions.create(
        model="gemini-nano-banana-3",
        input=PROMPT,
        response_modalities=["image"],
        generation_config={"thinking_level": "medium"},
        response_format={
            "type": "image",
            "aspect_ratio": "16:9",
            "image_size": "2K",
            "mime_type": "image/png",
        },
    )
    img = interaction.output_image
    if not img or not img.data:
        raise RuntimeError("No image returned for playmat")
    raw = base64.b64decode(img.data)
    MASTER_PATH.write_bytes(raw)
    print(f"OK playmat generated in {time.time() - t0:.1f}s ({len(raw)} bytes) -> {MASTER_PATH}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
