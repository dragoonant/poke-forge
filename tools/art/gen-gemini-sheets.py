#!/usr/bin/env python3
"""
Batch 4K 3x3 Card Sheet Generator for Poke Forge using Gemini Nano Banana 3.
Reads art/audition/gemini/sheets-plan.json and generates any missing 3x3 4K sheets
(9 cards per API call -> 18 calls for all 160 remaining cards!).
"""
import base64
import concurrent.futures
import json
import os
import sys
import time
from pathlib import Path
from google import genai

REPO_ROOT = Path(__file__).resolve().parents[2]
ENV_PATH = REPO_ROOT / ".env"
PLAN_PATH = REPO_ROOT / "art" / "audition" / "gemini" / "sheets-plan.json"


def load_env(path: Path) -> None:
    if not path.exists():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ[k.strip()] = v.strip().strip('"').strip("'")


def build_sheet_prompt(sheet: dict) -> str:
    cards = sheet["cards"]
    has_pokemon = any(c["supertype"] == "Pokemon" for c in cards)
    has_supporter = any(c["supertype"] == "Trainer" and c.get("sub") == "Supporter" for c in cards)

    style_note = (
        "Unified art style across all 9 panels: polished theatrical 2D Japanese anime collector illustration, "
        "razor-clean tapered ink lineart, rich multi-step glossy cel shading, vivid rim highlights, "
        "dynamic lighting, pure 2D hand-drawn Japanese anime aesthetic, wordless and untitled."
    )
    if has_pokemon and not has_supporter:
        style_note += " Every panel features an expressive non-human fantasy monster creature in a rich scenic habitat or battle arena."
    elif has_supporter and not has_pokemon:
        style_note += " Every panel features an expressive Japanese anime trainer character in a dramatic cinematic composition with rich background depth."
    elif not has_pokemon and not has_supporter:
        style_note += " Every panel features iconic bright stylized Japanese anime items, arenas, or luminous elemental energy art with dramatic studio rim lighting and rich atmospheric backgrounds."

    lines = [
        "An exact, rigid, edge-to-edge 3 columns by 3 rows (3x3) grid sheet containing 9 completely separate, "
        "independent 4:3 rectangular 2D Japanese anime collector illustrations, separated strictly by razor-thin "
        "uniform solid black (#000000) straight grid divider lines (4 pixels wide) with zero outer margin, zero padding, "
        "zero borders, zero rounded corners, wordless and untitled. Every single one of the 9 panels is an exact equal "
        "one-third width by one-third height rectangle filled edge-to-edge with its own distinct scene, lighting, and background.",
        "",
        style_note,
        "",
        "Exact 9 panels (left-to-right, top-to-bottom):",
    ]

    for idx in range(9):
        row = idx // 3 + 1
        col = idx % 3 + 1
        if idx < len(cards):
            c = cards[idx]
            prefix = ""
            if c["supertype"] == "Pokemon":
                prefix = "Non-human fantasy monster creature: "
            elif c["supertype"] == "Trainer" and c.get("sub") == "Supporter":
                prefix = "Japanese anime trainer character: "
            lines.append(f"Row {row} Column {col}: {prefix}{c['subject']}.")
        else:
            lines.append(f"Row {row} Column {col}: Solid uniform flat pitch-black (#000000) empty panel.")

    return "\n".join(lines)


def generate_sheet(sheet: dict, force: bool = False) -> dict:
    out_path = REPO_ROOT / sheet["file"]
    if out_path.exists() and out_path.stat().st_size > 200_000 and not force:
        return {"id": sheet["id"], "status": "cached", "path": str(out_path)}

    prompt = build_sheet_prompt(sheet)
    client = genai.Client(http_options={"api_version": "v1beta", "timeout": 300_000})

    last_err = None
    for attempt in range(1, 5):
        t0 = time.time()
        try:
            interaction = client.interactions.create(
                model="gemini-nano-banana-3",
                input=prompt,
                response_modalities=["image"],
                generation_config={"thinking_level": "medium"},
                response_format={
                    "type": "image",
                    "aspect_ratio": "4:3",
                    "image_size": "4K",
                    "mime_type": "image/png",
                },
            )
            img = interaction.output_image
            if not img or not img.data:
                raise RuntimeError(f"No image returned (status={getattr(interaction, 'status', '?')})")
            raw = base64.b64decode(img.data)
            out_path.parent.mkdir(parents=True, exist_ok=True)
            out_path.write_bytes(raw)
            elapsed = time.time() - t0
            return {
                "id": sheet["id"],
                "status": "generated",
                "elapsed": round(elapsed, 1),
                "bytes": len(raw),
                "path": str(out_path),
            }
        except Exception as e:
            last_err = f"{type(e).__name__}: {e}"
            wait_s = min(30, 5 * attempt)
            print(f"[{sheet['id']}] attempt {attempt} error: {last_err} — retrying in {wait_s}s", flush=True)
            time.sleep(wait_s)

    raise RuntimeError(f"[{sheet['id']}] failed after retries: {last_err}")


def main() -> int:
    load_env(ENV_PATH)
    if not os.environ.get("GEMINI_API_KEY"):
        print("ERROR: GEMINI_API_KEY not found in .env or environment", file=sys.stderr)
        return 1

    force = "--force" in sys.argv
    only_ids = [a for a in sys.argv[1:] if a.startswith("sheet-")]
    plan = json.loads(PLAN_PATH.read_text(encoding="utf-8"))
    sheets = plan["sheets"]
    if only_ids:
        sheets = [s for s in sheets if s["id"] in only_ids]

    todo = [s for s in sheets if force or not (REPO_ROOT / s["file"]).exists()]
    print(f"Sheets total: {len(sheets)}, to generate: {len(todo)} (concurrency=4)", flush=True)
    if not todo:
        print("All sheets already cached!")
        return 0

    t_start = time.time()
    failed = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        fut_map = {pool.submit(generate_sheet, s, force): s for s in todo}
        done_count = 0
        for fut in concurrent.futures.as_completed(fut_map):
            sh = fut_map[fut]
            try:
                res = fut.result()
                done_count += 1
                print(
                    f"[{done_count}/{len(todo)}] OK {res['id']} ({res.get('elapsed', 0)}s, {res.get('bytes', 0)} bytes)",
                    flush=True,
                )
            except Exception as e:
                failed.append((sh["id"], str(e)))
                print(f"FAIL {sh['id']}: {e}", flush=True)

    print(f"Batch finished in {time.time() - t_start:.1f}s. Failed: {len(failed)}", flush=True)
    if failed:
        for sid, err in failed:
            print(f"  - {sid}: {err}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
