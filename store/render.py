"""Renders the Dukaan360 Play Store graphics with headless Chrome.

  python3 render.py icon feature            -> out/icon-512.png, out/icon-1024.png, out/feature-graphic.png
  python3 render.py shots <dir> [captions]  -> out/screenshot-N.png for each image in <dir> (sorted by name)
"""
import asyncio
import base64
import json
import os
import pathlib
import shutil
import sys

from playwright.async_api import async_playwright

HERE = pathlib.Path(__file__).parent
OUT = HERE / 'out'
FONTS = HERE / 'fonts'
if not FONTS.exists():
    # In the project: store/render.py reads Nunito from node_modules.
    FONTS = HERE.parent / 'node_modules' / '@expo-google-fonts' / 'nunito'


def _font(weight: int, name: str) -> pathlib.Path:
    flat = FONTS / f'Nunito_{weight}{name}.ttf'
    return flat if flat.exists() else FONTS / f'{weight}{name}' / f'Nunito_{weight}{name}.ttf'


def font_css() -> str:
    faces = []
    for weight, name in [(600, 'SemiBold'), (700, 'Bold'), (800, 'ExtraBold'), (900, 'Black')]:
        data = base64.b64encode(_font(weight, name).read_bytes()).decode()
        faces.append(f"@font-face{{font-family:Nunito;font-weight:{weight};src:url(data:font/ttf;base64,{data}) format('truetype');}}")
    return ''.join(faces)


# The app's mark: shop awning over a barcode, on terracotta clay. Drawn on a 100x100 grid.
def mark(awning='#FFF7F1', awning_alt='#FDD3BF', bars='#FFF7F1') -> str:
    bar_x = [(22, 4.2), (28.6, 1.9), (32.8, 3.4), (38.6, 1.9), (42.8, 4.4), (49.6, 1.9), (53.8, 3.4), (59.6, 1.9), (63.8, 4.2), (70.4, 1.9), (74.4, 3.6)]
    bars_svg = ''.join(f'<rect x="{x}" y="52" width="{w}" height="26" rx="0.9" fill="{bars}"/>' for x, w in bar_x)
    scallops = []
    for i in range(4):
        x0 = 20 + i * 15
        fill = awning if i % 2 == 0 else awning_alt
        scallops.append(f'<path d="M{x0} 30 h15 a7.5 7.5 0 0 1 -15 0z" fill="{fill}"/>')
    return f"""
      <rect x="18" y="23" width="64" height="8" rx="4" fill="{awning}"/>
      {''.join(scallops)}
      {bars_svg}"""


def icon_svg(full_bleed: bool) -> str:
    """full_bleed: square art for Google Play (Play rounds the corners itself)."""
    r = 0 if full_bleed else 24
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100%" height="100%">
  <defs>
    <linearGradient id="base" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#F2895B"/><stop offset="0.5" stop-color="#E5663A"/><stop offset="1" stop-color="#C24E24"/>
    </linearGradient>
    <radialGradient id="hi" cx="0.28" cy="0.24" r="0.62">
      <stop offset="0" stop-color="#FFFFFF" stop-opacity="0.38"/><stop offset="0.55" stop-color="#FFFFFF" stop-opacity="0.08"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="lo" cx="0.85" cy="0.92" r="0.7">
      <stop offset="0" stop-color="#7A2A0E" stop-opacity="0.35"/><stop offset="1" stop-color="#7A2A0E" stop-opacity="0"/>
    </radialGradient>
    <filter id="soft" x="-20%" y="-20%" width="140%" height="160%">
      <feDropShadow dx="0" dy="1.6" stdDeviation="1.4" flood-color="#6E240B" flood-opacity="0.35"/>
    </filter>
  </defs>
  <rect width="100" height="100" rx="{r}" fill="url(#base)"/>
  <rect width="100" height="100" rx="{r}" fill="url(#lo)"/>
  <rect width="100" height="100" rx="{r}" fill="url(#hi)"/>
  <g filter="url(#soft)">{mark()}</g>
</svg>"""


def adaptive_svg(layer: str) -> str:
    """Android adaptive icon layers on a 108dp canvas: the mark stays inside the 66dp safe circle."""
    if layer == 'background':
        return """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100%" height="100%">
  <defs>
    <linearGradient id="base" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F2895B"/><stop offset="0.5" stop-color="#E5663A"/><stop offset="1" stop-color="#C24E24"/></linearGradient>
    <radialGradient id="hi" cx="0.32" cy="0.28" r="0.6"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0.32"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="100" height="100" fill="url(#base)"/><rect width="100" height="100" fill="url(#hi)"/>
</svg>"""
    # 64 units of mark -> 440 of 1024 px, centred, so its corners stay inside the 66dp safe circle.
    span = 1024 * 64 / 440
    x0, y0 = 50 - span / 2, 50.5 - span / 2
    if layer == 'monochrome':
        body = mark('#FFFFFF', '#FFFFFF', '#FFFFFF')
        defs = ''
    else:
        body = f'<g filter="url(#soft)">{mark()}</g>'
        defs = '<defs><filter id="soft" x="-20%" y="-20%" width="140%" height="160%"><feDropShadow dx="0" dy="1.6" stdDeviation="1.4" flood-color="#6E240B" flood-opacity="0.35"/></filter></defs>'
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x0:.2f} {y0:.2f} {span:.2f} {span:.2f}" width="100%" height="100%">{defs}{body}</svg>'


def layer_html(svg: str, size: int = 1024) -> str:
    return f"""<!DOCTYPE html><html><head><style>html,body{{margin:0;width:{size}px;height:{size}px;overflow:hidden;background:transparent}}</style></head>
<body>{svg}</body></html>"""


def icon_html(size: int) -> str:
    return f"""<!DOCTYPE html><html><head><style>html,body{{margin:0;width:{size}px;height:{size}px;overflow:hidden;background:transparent}}</style></head>
<body>{icon_svg(True)}</body></html>"""


def feature_html() -> str:
    tile = icon_svg(False)
    return f"""<!DOCTYPE html><html><head><style>
{font_css()}
*{{box-sizing:border-box}}
html,body{{margin:0;width:1024px;height:500px;overflow:hidden}}
body{{font-family:Nunito,sans-serif;color:#2B2118;background:#F3EEE8;position:relative;
  background-image:radial-gradient(520px 380px at 8% 0%,rgba(232,103,58,.22),transparent 70%),
                   radial-gradient(520px 420px at 100% 100%,rgba(47,125,116,.20),transparent 70%)}}
.left{{position:absolute;left:64px;top:0;bottom:0;width:520px;display:flex;flex-direction:column;justify-content:center;gap:14px}}
.brand{{display:flex;align-items:center;gap:22px}}
.tile{{width:118px;height:118px;filter:drop-shadow(0 16px 22px rgba(194,78,36,.35)) drop-shadow(0 4px 6px rgba(120,60,30,.18))}}
h1{{margin:0;font-weight:900;font-size:68px;letter-spacing:-1.5px;line-height:1}}
.tag{{font-weight:800;font-size:29px;line-height:1.25;color:#5C4E42;max-width:500px}}
.pills{{display:flex;gap:8px;margin-top:6px}}
.pill{{font-weight:800;font-size:16px;padding:8px 14px;white-space:nowrap;border-radius:999px;background:rgba(253,250,246,.85);color:#5C4E42;
  box-shadow:0 6px 14px rgba(120,82,48,.10),inset 0 1px 0 rgba(255,255,255,.9),inset -2px -3px 6px rgba(176,140,104,.12)}}
.pill b{{color:#C24E24}}
.card{{position:absolute;background:rgba(253,250,246,.92);border-radius:26px;padding:18px 20px;
  box-shadow:0 18px 34px rgba(120,82,48,.16),0 4px 10px rgba(120,82,48,.08),inset 0 1px 0 #fff,inset -4px -6px 14px rgba(176,140,104,.12)}}
.row{{display:flex;align-items:center;gap:14px}}
.blob{{width:50px;height:50px;border-radius:17px;display:grid;place-items:center;flex:none}}
.blob svg{{width:26px;height:26px}}
.t{{font-weight:900;font-size:21px;line-height:1.15}}
.s{{font-weight:700;font-size:15px;color:#8C7D70}}
.amt{{font-weight:900;font-size:34px;letter-spacing:-.5px}}
.btn{{margin-top:12px;border-radius:16px;padding:11px 16px;font-weight:900;font-size:17px;color:#fff;text-align:center;background:#E8673A;
  box-shadow:0 8px 16px rgba(194,78,36,.3),inset 0 1px 0 rgba(255,255,255,.45),inset -3px -4px 8px rgba(120,40,15,.3)}}
.mini .blob{{width:42px;height:42px;border-radius:14px}}
.mini .blob svg{{width:22px;height:22px}}
.mini .t{{font-size:18px;white-space:nowrap}}
.mini .s{{font-size:14px;white-space:nowrap}}
.mini .row{{gap:11px}}
.bar{{height:9px;border-radius:9px;background:#EAE1D7;margin-top:10px;overflow:hidden}}
.bar i{{display:block;height:100%;border-radius:9px}}
</style></head><body>
<div class="left">
  <div class="brand"><div class="tile">{tile}</div><h1>Dukaan360</h1></div>
  <div class="tag">Point of sale, stock and customer credit for your shop</div>
  <div class="pills"><span class="pill"><b>✓</b> Works offline</span><span class="pill"><b>✓</b> Retail &amp; wholesale</span><span class="pill"><b>✓</b> English &amp; اردو</span></div>
</div>

<div class="card" style="left:650px;top:40px;width:300px;transform:rotate(-3deg)">
  <div class="row"><span class="blob" style="background:#DAF0E2;color:#3E9E68">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>
    <div><div class="t">Sale complete</div><div class="s">INV-1042 · 6 items</div></div></div>
  <div class="amt" style="margin-top:12px">2,450.00</div>
  <div class="btn">Share receipt</div>
</div>

<div class="card mini" style="left:806px;top:300px;padding:15px 16px;transform:rotate(4deg)">
  <div class="row"><span class="blob" style="background:#F8EACB;color:#C9861C">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.5"/></svg></span>
    <div><div class="t">Low stock</div><div class="s">3 items to reorder</div></div></div>
  <div class="bar"><i style="width:22%;background:#C9861C"></i></div>
</div>

<div class="card mini" style="left:598px;top:332px;padding:15px 16px;transform:rotate(-3deg)">
  <div class="row"><span class="blob" style="background:#D6ECE8;color:#1F5C55">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8.5" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 5.5a3.2 3.2 0 0 1 0 6.2M18 20a6 6 0 0 0-2.5-4.9"/></svg></span>
    <div><div class="t">Credit due</div><div class="s">12 customers</div></div></div>
</div>
</body></html>"""


CAPTIONS = [
    ['Sell in seconds', 'Search or scan, take cash or credit, share the receipt'],
    ['Every customer’s khata', 'Credit sales, payments and balances, always up to date'],
    ['Stock you can trust', 'Low stock and expiry alerts, cartons and batches'],
    ['Retail and wholesale', 'Separate prices, orders and quotations'],
    ['Reports that make sense', 'Sales, profit, expenses and cash drawer'],
    ['Safe in your Google Drive', 'Automatic backups, Urdu and dark mode'],
]
THEMES = [('#FBE3D7', '#E8673A'), ('#D6ECE8', '#2F7D74'), ('#F8EACB', '#C9861C'), ('#DDE9F8', '#4C8DD9'), ('#EBE0F6', '#8A5CC2'), ('#DAF0E2', '#3E9E68')]


def shot_html(img_b64: str | None, title: str, sub: str, soft: str, accent: str) -> str:
    screen = (f'<img src="data:image/png;base64,{img_b64}">' if img_b64
              else '<div class="ph">Your screenshot<br>goes here</div>')
    return f"""<!DOCTYPE html><html><head><style>
{font_css()}
*{{box-sizing:border-box}}
html,body{{margin:0;width:1080px;height:1920px;overflow:hidden}}
body{{font-family:Nunito,sans-serif;color:#2B2118;background:#F3EEE8;position:relative;
  background-image:radial-gradient(900px 700px at 0% 0%,{soft},transparent 70%),radial-gradient(800px 700px at 100% 100%,{soft},transparent 70%)}}
.cap{{position:absolute;left:90px;right:90px;top:120px;text-align:center}}
h1{{margin:0;font-weight:900;font-size:86px;letter-spacing:-2px;line-height:1.02}}
h1 i{{font-style:normal;color:{accent}}}
p{{margin:26px 0 0;font-weight:800;font-size:40px;line-height:1.3;color:#5C4E42;text-wrap:balance}}
.phone{{position:absolute;left:50%;top:470px;width:760px;height:1560px;transform:translateX(-50%);border-radius:96px;padding:22px;
  background:linear-gradient(145deg,#3A2E26,#1E1713);box-shadow:0 50px 90px rgba(80,50,25,.30),0 12px 26px rgba(80,50,25,.18),inset 0 2px 0 rgba(255,255,255,.18)}}
.screen{{width:100%;height:100%;border-radius:76px;overflow:hidden;background:#F3EEE8}}
.screen img{{width:100%;height:100%;object-fit:cover;object-position:top}}
.ph{{height:100%;display:grid;place-items:center;text-align:center;font-weight:900;font-size:48px;color:#B7AA9C;
  background:repeating-linear-gradient(45deg,#F3EEE8 0 30px,#EAE1D7 30px 60px)}}
</style></head><body>
<div class="cap"><h1>{title}</h1><p>{sub}</p></div>
<div class="phone"><div class="screen">{screen}</div></div>
</body></html>"""


def chrome_path() -> str:
    candidates = [
        os.environ.get('CHROME_PATH'),
        shutil.which('google-chrome'),
        shutil.which('chromium'),
        shutil.which('chromium-browser'),
        shutil.which('chrome'),
    ]
    if sys.platform == 'win32':
        for root in (os.environ.get('PROGRAMFILES'), os.environ.get('PROGRAMFILES(X86)'), os.environ.get('LOCALAPPDATA')):
            if root:
                candidates.append(str(pathlib.Path(root) / 'Google' / 'Chrome' / 'Application' / 'chrome.exe'))
    for candidate in candidates:
        if candidate and pathlib.Path(candidate).is_file():
            return candidate
    raise FileNotFoundError('Google Chrome was not found. Set CHROME_PATH to its executable.')


async def render(pages: list[tuple[str, str, int, int, bool]]) -> None:
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=chrome_path())
        for html, out, w, h, transparent in pages:
            pg = await b.new_page(viewport={'width': w, 'height': h}, device_scale_factor=1)
            await pg.set_content(html)
            await pg.evaluate('document.fonts.ready')
            await pg.wait_for_timeout(150)
            await pg.screenshot(path=str(OUT / out), omit_background=transparent, full_page=False)
            await pg.close()
        await b.close()


def main() -> None:
    OUT.mkdir(exist_ok=True)
    args = sys.argv[1:]
    jobs = []
    if 'icon' in args:
        jobs += [(icon_html(512), 'icon-512.png', 512, 512, False), (icon_html(1024), 'icon-1024.png', 1024, 1024, False)]
    if 'adaptive' in args:
        jobs += [
            (layer_html(adaptive_svg('foreground')), 'adaptive-icon.png', 1024, 1024, True),
            (layer_html(adaptive_svg('background')), 'adaptive-icon-background.png', 1024, 1024, False),
            (layer_html(adaptive_svg('monochrome')), 'adaptive-icon-monochrome.png', 1024, 1024, True),
        ]
    if 'feature' in args:
        jobs.append((feature_html(), 'feature-graphic.png', 1024, 500, False))
    if 'shots' in args:
        i = args.index('shots')
        folder = pathlib.Path(args[i + 1]) if len(args) > i + 1 else None
        caps = json.loads(pathlib.Path(args[i + 2]).read_text()) if len(args) > i + 2 else CAPTIONS
        imgs = sorted(folder.glob('*.png')) + sorted(folder.glob('*.jpg')) if folder and folder.exists() else []
        n = max(len(imgs), 1)
        for k in range(n):
            title, sub = caps[k % len(caps)]
            first, rest = (title.split(' ', 1) + [''])[:2]
            soft, accent = THEMES[k % len(THEMES)]
            data = base64.b64encode(imgs[k].read_bytes()).decode() if imgs else None
            jobs.append((shot_html(data, f'<i>{first}</i> {rest}', sub, soft, accent), f'screenshot-{k + 1}.png', 1080, 1920, False))
    asyncio.run(render(jobs))
    print('rendered', [j[1] for j in jobs])


if __name__ == '__main__':
    main()
