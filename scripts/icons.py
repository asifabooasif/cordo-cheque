# Makes every icon, launch screen and Android picture from public/icons/icon.svg.  Needs: playwright, pillow
import re, os
from playwright.sync_api import sync_playwright
from PIL import Image
svg = open('public/icons/icon.svg').read()
C = '<polyline points="358.9,170 293.4,117.4 178.6,117.4 97.4,198.6 97.4,313.4 178.6,394.6 293.4,394.6 358.9,342" fill="none" stroke="#fff" stroke-width="58" stroke-linecap="round" stroke-linejoin="round"/><rect x="236" y="214" width="214" height="98" rx="14" fill="#fff"/>'
bell = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="60 60 420 392">{C}</svg>'
R = 'android/app/src/main/res/'
def small(p, n=128): Image.open(p).convert('RGB').quantize(n, dither=Image.Dither.NONE).save(p)
with sync_playwright() as p:
    b = p.chromium.launch()
    def shot(html, w, h, path, clear=False):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        g = b.new_page(viewport={'width': w, 'height': h}); g.set_content('<style>*{margin:0}svg{display:block}</style>' + html); g.screenshot(path=path, omit_background=clear); g.close()
    full = lambda s, extra='': f'<div style="width:{s}px;height:{s}px;overflow:hidden;{extra}">{svg}</div>'
    for n, s in [('icon-192', 192), ('icon-512', 512), ('maskable-512', 512), ('apple-touch-icon', 180)]: shot(full(s), s, s, f'public/icons/{n}.png')
    shot(bell, 96, 96, 'public/icons/badge.png', True)
    for w, h in re.findall(r'splash/(\d+)x(\d+)\.png', open('public/index.html').read()):
        w, h = int(w), int(h); s = round(112 * (3 if w > 900 else 2)); f = f'public/splash/{w}x{h}.png'
        shot(f'<div style="width:{w}px;height:{h}px;background:#f5f5f7;display:grid;place-items:center">{full(s, f"border-radius:{s//4}px")}</div>', w, h, f); small(f)
    for d, s in [('mdpi', 48), ('hdpi', 72), ('xhdpi', 96), ('xxhdpi', 144), ('xxxhdpi', 192)]:
        shot(full(s, f'border-radius:{s*.22}px'), s, s, f'{R}mipmap-{d}/ic_launcher.png', True)
        shot(full(s, 'border-radius:50%'), s, s, f'{R}mipmap-{d}/ic_launcher_round.png', True)
        k = s * 108 // 48; shot(full(k), k, k, f'{R}mipmap-{d}/ic_launcher_full.png')
    shot(full(336, 'border-radius:84px'), 336, 336, R + 'drawable-xxhdpi/splash.png', True)
    shot(bell, 96, 96, R + 'drawable-xxxhdpi/ic_notification_icon.png', True)
