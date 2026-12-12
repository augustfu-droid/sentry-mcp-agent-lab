"""Generate 1280x640 Zero-PII cover image for DEV.to Sentry Agent Tracing Challenge."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

OUT = Path(__file__).resolve().parent.parent / "media" / "sentry-challenge-cover.png"
OUT.parent.mkdir(parents=True, exist_ok=True)

W, H = 1280, 640
img = Image.new("RGB", (W, H), "#0b0d17")
draw = ImageDraw.Draw(img)

# Subtle grid lines
for x in range(0, W, 64):
    draw.line([(x, 0), (x, H)], fill="#14182a", width=1)
for y in range(0, H, 64):
    draw.line([(0, y), (W, y)], fill="#14182a", width=1)

# Top accent bar
draw.rectangle([0, 0, W, 8], fill="#6c5fc7")

def load_font(size, bold=False):
    candidates = [
        "C:/Windows/Fonts/segoeuib.ttf" if bold else "C:/Windows/Fonts/segoeui.ttf",
        "C:/Windows/Fonts/arialbd.ttf" if bold else "C:/Windows/Fonts/arial.ttf",
    ]
    for p in candidates:
        if Path(p).exists():
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()

f_tag = load_font(22, bold=True)
f_title = load_font(52, bold=True)
f_sub = load_font(24)
f_h2 = load_font(28, bold=True)
f_stat = load_font(44, bold=True)
f_label = load_font(20)

# Pill badge
draw.rounded_rectangle([64, 48, 540, 92], radius=22, fill="#1d1838", outline="#7c6be6", width=2)
draw.text((88, 57), "DEV.to x Sentry Agent Tracing Challenge", font=f_tag, fill="#c4b5fd")

# Title
draw.text((64, 118), "Debugging 4 Silent MCP Agent Bugs", font=f_title, fill="#f8fafc")
draw.text((64, 182), "with Sentry AI Agent Tracing", font=f_title, fill="#a78bfa")
draw.text((64, 252), "MCP Schema Bloat  |  Prompt-Cache Busting  |  Silent Retry Loop  |  Lockfile Dump", font=f_sub, fill="#94a3b8")

# Before card (Red)
draw.rounded_rectangle([64, 316, 610, 580], radius=18, fill="#18121f", outline="#ef4444", width=2)
draw.text((92, 340), "BEFORE  (--mode broken)", font=f_h2, fill="#f87171")
draw.text((92, 396), "24 MCP Tools  |  6 LLM Turns", font=f_label, fill="#cbd5e1")
draw.text((92, 434), "0% Cache Hit  |  0/3 MCP Bugs Caught", font=f_label, fill="#fca5a5")
draw.text((92, 486), ">90% Wasted Tokens", font=f_stat, fill="#ef4444")

# After card (Green)
draw.rounded_rectangle([670, 316, 1216, 580], radius=18, fill="#0f1d1c", outline="#10b981", width=2)
draw.text((698, 340), "AFTER  (--mode fixed)", font=f_h2, fill="#34d399")
draw.text((698, 396), "4 Scoped Tools  |  3 LLM Turns", font=f_label, fill="#cbd5e1")
draw.text((698, 434), "Static Prefix Cache  |  3/3 MCP Bugs Caught", font=f_label, fill="#6ee7b7")
draw.text((698, 486), "-85%+ Cost & Tokens", font=f_stat, fill="#10b981")

img.save(OUT, "PNG")
print(f"Saved {OUT} ({OUT.stat().st_size} bytes)")
