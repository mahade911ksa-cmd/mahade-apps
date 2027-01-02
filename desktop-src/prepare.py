#!/usr/bin/env python3
"""Prepare the three desktop (Electron) app folders: Windows + Mac + Linux, one codebase."""
import base64
import io
import json
import os
import shutil
import struct

from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.abspath(__file__))
WS = os.path.expanduser("~/workspace")
PHOTO = os.path.join(WS, "user/files/29098_3_wepp.jpg")

APPS = [
    dict(appId="bishwo-monitor", dirName="bishwo-monitor",
         bundleName="Bishwo Monitor", displayName="বিশ্ব মনিটর",
         dataDirName="BishwoMonitor", src="bishwo-monitor-pc",
         width=1500, height=950, minWidth=950, minHeight=620,
         userAgent="BishwoMonitor/1.0", icon="monitor"),
    dict(appId="pakhi-footprint", dirName="pakhi-footprint",
         bundleName="Pakhi Footprint", displayName="পাখি ফুটপ্রিন্ট",
         dataDirName="PakhiFootprint", src="footprint-pc",
         width=1600, height=980, minWidth=1000, minHeight=640,
         userAgent="PakhiFootprint/1.0", icon="footprint"),
    dict(appId="xauusd-journal", dirName="xauusd-journal",
         bundleName="XAUUSD Trade Journal", displayName="XAUUSD ট্রেড জার্নাল",
         dataDirName="XauusdTradeJournal", src="xauusd-journal-pc",
         width=1400, height=900, minWidth=900, minHeight=600,
         userAgent="XauusdJournal/1.0", icon="journal"),
    dict(appId="forex-watchlist", dirName="forex-watchlist",
         bundleName="Forex Watchlist", displayName="ফরেক্স লাইভ ওয়াচলিস্ট",
         dataDirName="ForexWatchlist", src="forex-watchlist-pc",
         width=1100, height=950, minWidth=760, minHeight=640,
         userAgent="ForexWatchlist/1.0", icon="watchlist"),
    dict(appId="mahade-mail", dirName="mahade-mail",
         bundleName="Mahade Mail", displayName="মাহাদে মেইল",
         dataDirName="MahadeMail", src="mahade-mail-pc",
         width=1400, height=900, minWidth=900, minHeight=600,
         userAgent="MahadeMail/1.0", icon="mail",
         category="public.app-category.productivity",
         linuxCategory="Network",
         extraFiles=["mail.js"],
         dependencies={"imapflow": "^1.0.164", "nodemailer": "^6.9.16",
                       "mailparser": "^3.7.2"}),
    dict(appId="mahade-office", dirName="mahade-office",
         bundleName="Mahade Office", displayName="মাহাদে অফিস",
         dataDirName="MahadeOffice", src="mahade-office-pc",
         width=1400, height=920, minWidth=900, minHeight=600,
         userAgent="MahadeOffice/1.0", icon="office",
         category="public.app-category.productivity",
         linuxCategory="Office",
         extraFiles=["office.js"],
         extraBuildFiles=["node_modules/pdfjs-dist/build/pdf.min.js",
                          "node_modules/pdfjs-dist/build/pdf.worker.min.js"],
         dependencies={"pdfjs-dist": "3.11.174"}),
    dict(appId="mahade-media-player", dirName="mahade-media-player",
         bundleName="Mahade Media Player", displayName="মাহাদে মিডিয়া প্লেয়ার",
         dataDirName="MahadeMediaPlayer", src="mahade-media-player-pc",
         width=1280, height=860, minWidth=820, minHeight=560,
         userAgent="MahadeMediaPlayer/1.0", icon="media",
         category="public.app-category.music",
         linuxCategory="AudioVideo",
         extraFiles=["media.js"]),    dict(appId="mahade-music-player", dirName="mahade-music-player",
         bundleName="Mahade Music Player", displayName="মাহাদে মিউজিক প্লেয়ার",
         dataDirName="MahadeMusicPlayer", src="mahade-music-player-pc",
         width=1100, height=820, minWidth=760, minHeight=560,
         userAgent="MahadeMusicPlayer/1.0", icon="music",
         category="public.app-category.music",
         linuxCategory="AudioVideo",
         extraFiles=["media.js"]),
    dict(appId="bangla-keyboard", dirName="bangla-keyboard",
         bundleName="Bangla Keyboard", displayName="বাংলা কিবোর্ড",
         dataDirName="BanglaKeyboard", src="bangla-keyboard-pc",
         width=1000, height=760, minWidth=640, minHeight=520,
         userAgent="BanglaKeyboard/1.0", icon="keyboard",
         category="public.app-category.productivity",
         linuxCategory="Utility"),
    dict(appId="video-downloader", dirName="video-downloader",
         bundleName="Video Downloader", displayName="ভিডিও ডাউনলোডার",
         dataDirName="VideoDownloader", src="video-downloader-pc",
         width=980, height=800, minWidth=680, minHeight=540,
         userAgent="VideoDownloader/1.0", icon="download",
         category="public.app-category.entertainment",
         linuxCategory="Network",
         extraFiles=["downloader.js"]),
    dict(appId="market-pulse", dirName="market-pulse",
         bundleName="Market Pulse", displayName="মার্কেট পালস",
         dataDirName="MarketPulse", src="market-pulse-pc",
         width=1280, height=900, minWidth=900, minHeight=620,
         userAgent="MarketPulse/1.0", icon="pulse",
         extraFiles=["pulse.js"]),
    dict(appId="gold-trader", dirName="gold-trader",
         bundleName="Gold Trader System", displayName="গোল্ড ট্রেডার সিস্টেম",
         dataDirName="GoldTraderSystem", src="gold-trader-pc",
         width=1280, height=920, minWidth=900, minHeight=620,
         userAgent="GoldTraderSystem/1.0", icon="gold",
         extraFiles=["gold.js"]),
    dict(appId="pakhi-browser", dirName="pakhi-browser",
         bundleName="Pakhi Browser", displayName="পাখি ব্রাউজার",
         dataDirName="PakhiBrowser", src="pakhi-browser-pc",
         width=480, height=800, minWidth=360, minHeight=520,
         userAgent="PakhiBrowser/1.0", icon="browser",
         category="public.app-category.productivity",
         linuxCategory="Network",
         extraFiles=["browser.js"],
         aboutNote="এটা Mahade-এর নিজের বানানো ছোট ব্রাউজার, যা muse.ai খোলে — "
                   "অফিসিয়াল Muse অ্যাপ নয়। লগইন শুধু এই কম্পিউটারেই থাকে।<br>"
                   "A small browser made by Mahade that opens muse.ai — "
                   "not the official Muse app. Your login stays on this computer only."),
]
VERSION = json.load(open(os.path.join(ROOT, "version.json")))["version"]


def draw_icon(kind, size=1024):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    m = int(size * 0.06)
    d.rounded_rectangle([m, m, size - m, size - m], radius=int(size * 0.20),
                        fill=(10, 20, 34, 255), outline=(32, 199, 154, 255),
                        width=max(4, size // 90))
    s = size / 1024.0
    if kind == "monitor":  # rising gold chart line
        pts = [(200, 700), (380, 560), (520, 640), (700, 400), (830, 300)]
        pts = [(x * s, y * s) for x, y in pts]
        d.line(pts, fill=(245, 197, 66, 255), width=int(42 * s), joint="curve")
        for x, y in pts:
            r = 34 * s
            d.ellipse([x - r, y - r, x + r, y + r], fill=(32, 199, 154, 255))
    elif kind == "footprint":  # bid x ask blocks
        colors = [(32, 199, 154), (224, 72, 72), (245, 197, 66)]
        for row in range(4):
            for col in range(3):
                x0 = (250 + col * 190) * s
                y0 = (240 + row * 150) * s
                d.rounded_rectangle(
                    [x0, y0, x0 + 150 * s, y0 + 105 * s], radius=18 * s,
                    fill=colors[(row + col) % 3] + (255,))
    elif kind == "watchlist":  # table rows, green/red change badges
        for i in range(5):
            y = (230 + i * 130) * s
            d.rounded_rectangle([200 * s, y, 560 * s, y + 58 * s],
                                radius=16 * s, fill=(220, 230, 240, 255))
            d.rounded_rectangle([620 * s, y, 830 * s, y + 58 * s],
                                radius=16 * s,
                                fill=((14, 122, 61) if i % 2 == 0
                                      else (198, 40, 40)) + (255,))
    elif kind == "mail":  # envelope
        d.rounded_rectangle([180*s, 300*s, 844*s, 724*s], radius=36*s,
                            fill=(232, 238, 245, 255))
        d.polygon([(180*s, 320*s), (512*s, 580*s), (844*s, 320*s)],
                  fill=(32, 199, 154, 255))
        d.line([(200*s, 700*s), (430*s, 500*s)], fill=(140, 160, 180, 255),
               width=int(26*s))
        d.line([(824*s, 700*s), (594*s, 500*s)], fill=(140, 160, 180, 255),
               width=int(26*s))
    elif kind == "office":  # document page with folded corner + lines
        d.rounded_rectangle([260*s, 170*s, 764*s, 854*s], radius=28*s,
                            fill=(232, 238, 245, 255))
        d.polygon([(620*s, 170*s), (764*s, 314*s), (620*s, 314*s)],
                  fill=(140, 170, 205, 255))
        for i, w in enumerate((380, 380, 300, 380, 240)):
            y = (400 + i * 92) * s
            d.rounded_rectangle([340*s, y, (340 + w)*s, y + 44*s],
                                radius=20*s,
                                fill=((32, 199, 154) if i == 0
                                      else (70, 95, 125)) + (255,))
    elif kind == "music":  # music note on green disc
        d.ellipse([212*s, 212*s, 812*s, 812*s], fill=(14, 122, 92, 255),
                  outline=(46, 204, 143, 255), width=int(26*s))
        d.ellipse([330*s, 620*s, 500*s, 760*s], fill=(255, 255, 255, 255))
        d.ellipse([560*s, 560*s, 730*s, 700*s], fill=(255, 255, 255, 255))
        d.rectangle([470*s, 330*s, 510*s, 680*s], fill=(255, 255, 255, 255))
        d.rectangle([700*s, 270*s, 740*s, 620*s], fill=(255, 255, 255, 255))
        d.polygon([(470*s, 330*s), (740*s, 270*s), (740*s, 400*s),
                   (470*s, 460*s)], fill=(245, 197, 66, 255))
    elif kind == "media":  # play button + music note bars
        d.ellipse([212*s, 212*s, 812*s, 812*s], fill=(14, 122, 92, 255),
                  outline=(32, 199, 154, 255), width=int(26*s))
        d.polygon([(440*s, 360*s), (440*s, 664*s), (700*s, 512*s)],
                  fill=(255, 255, 255, 255))
        for i, h in enumerate((90, 150, 90)):
            x = (300 + i * 170) * s
            d.rounded_rectangle([x, (880-h)*s, x+70*s, 880*s], radius=30*s,
                                fill=(245, 197, 66, 255))
    elif kind == "keyboard":  # keyboard keys + অ
        for row in range(3):
            for col in range(5):
                x0=(190+col*135)*s; y0=(300+row*140)*s
                d.rounded_rectangle([x0,y0,x0+105*s,y0+100*s],radius=18*s,
                    fill=((32,199,154) if (row+col)%3==0 else (220,230,240))+(255,))
        d.rounded_rectangle([300*s,730*s,724*s,820*s],radius=24*s,fill=(245,197,66,255))
    elif kind == "pulse":  # heartbeat / market pulse line
        pts = [(170, 512), (350, 512), (440, 300), (560, 724), (650, 420),
               (720, 512), (854, 512)]
        pts = [(x * s, y * s) for x, y in pts]
        d.line(pts, fill=(245, 197, 66, 255), width=int(46 * s), joint="curve")
        for x, y in (pts[2], pts[3]):
            r = 36 * s
            d.ellipse([x - r, y - r, x + r, y + r], fill=(32, 199, 154, 255))
    elif kind == "gold":  # gold bars + rising line
        for i, h in enumerate((260, 380, 320)):
            x = (240 + i * 200) * s
            d.rounded_rectangle([x, (820-h)*s, x+150*s, 820*s], radius=20*s,
                                fill=(245, 197, 66, 255))
            d.rectangle([x, (820-h)*s, x+150*s, (860-h)*s],
                        fill=(184, 134, 11, 255))
        pts = [(200, 420), (420, 320), (600, 380), (830, 200)]
        pts = [(x * s, y * s) for x, y in pts]
        d.line(pts, fill=(46, 204, 143, 255), width=int(40 * s), joint="curve")
    elif kind == "browser":  # globe + bird
        d.ellipse([212*s, 212*s, 812*s, 812*s], outline=(32, 199, 154, 255),
                  width=int(34*s))
        d.ellipse([362*s, 212*s, 662*s, 812*s], outline=(32, 199, 154, 255),
                  width=int(22*s))
        d.line([(212*s, 512*s), (812*s, 512*s)], fill=(32, 199, 154, 255),
               width=int(22*s))
        # ছোট পাখি (শরীর + মাথা + ঠোঁট)
        d.ellipse([380*s, 430*s, 640*s, 620*s], fill=(90, 170, 255, 255))
        d.ellipse([560*s, 330*s, 700*s, 470*s], fill=(90, 170, 255, 255))
        d.polygon([(690*s, 380*s), (790*s, 415*s), (690*s, 450*s)],
                  fill=(245, 197, 66, 255))
        d.ellipse([615*s, 375*s, 650*s, 410*s], fill=(10, 20, 34, 255))
        d.polygon([(430*s, 470*s), (560*s, 420*s), (540*s, 560*s)],
                  fill=(46, 120, 220, 255))
    elif kind == "download":  # down arrow into tray
        d.rectangle([442*s,190*s,582*s,560*s],fill=(32,199,154,255))
        d.polygon([(300*s,520*s),(724*s,520*s),(512*s,760*s)],fill=(32,199,154,255))
        d.rounded_rectangle([240*s,800*s,784*s,880*s],radius=36*s,fill=(245,197,66,255))
    else:  # journal lines + check
        for i in range(4):
            y = (300 + i * 140) * s
            d.rounded_rectangle([240 * s, y, 790 * s, y + 52 * s],
                                radius=26 * s, fill=(220, 230, 240, 255))
        d.line([(300 * s, 760 * s), (440 * s, 880 * s), (760 * s, 620 * s)],
               fill=(32, 199, 154, 255), width=int(56 * s), joint="curve")
    return img


def write_icns(img, path):
    entries = [(b"ic07", 128), (b"ic08", 256), (b"ic09", 512), (b"ic10", 1024)]
    chunks = b""
    for tag, size in entries:
        buf = io.BytesIO()
        img.resize((size, size), Image.LANCZOS).save(buf, "PNG")
        data = buf.getvalue()
        chunks += tag + struct.pack(">I", len(data) + 8) + data
    with open(path, "wb") as fh:
        fh.write(b"icns" + struct.pack(">I", len(chunks) + 8) + chunks)


def about_html(app):
    photo = Image.open(PHOTO).convert("RGB")
    w, h = photo.size
    side = min(w, h)
    photo = photo.crop(((w - side) // 2, 0, (w + side) // 2, side)).resize((320, 320))
    buf = io.BytesIO()
    photo.save(buf, "JPEG", quality=85)
    b64 = base64.b64encode(buf.getvalue()).decode()
    return f"""<!DOCTYPE html>
<html lang="bn"><head><meta charset="utf-8"><title>About</title>
<style>
body{{font-family:-apple-system,'Noto Sans Bengali',sans-serif;background:#0a0e14;
color:#e8eef5;text-align:center;padding:28px 20px;margin:0}}
img{{width:150px;height:150px;border-radius:50%;object-fit:cover;
border:3px solid #20c79a}}
h1{{font-size:22px;margin:16px 0 4px}}
.ver{{color:#8fa3b8;margin:0 0 18px}}
.credit{{font-size:17px;font-weight:700;font-style:italic;line-height:1.7}}
.note{{color:#b9c9da;font-size:14px;line-height:1.8;margin-top:18px}}
</style></head><body>
<img src="data:image/jpeg;base64,{b64}" alt="Mahade Hassan">
<h1>{app['displayName']}</h1>
<p class="ver">Version {VERSION}</p>
<p class="credit">Developer by Mahade Hassan<br>Email: mahade911@yandex.com</p>
{('<p class="note">' + app['aboutNote'] + '</p>') if app.get('aboutNote') else ''}
</body></html>
"""


for app in APPS:
    dest = os.path.join(ROOT, "apps", app["dirName"])
    shutil.rmtree(dest, ignore_errors=True)
    os.makedirs(dest)
    for f in ("main.js", "preload.js", "updater.js") + tuple(app.get("extraFiles", ())):
        shutil.copy(os.path.join(ROOT, "shell", f), os.path.join(dest, f))
    html = open(os.path.join(WS, app["src"], "app.html"), encoding="utf-8").read()
    html = html.replace("Windows চালু হলে", "কম্পিউটার চালু হলে")
    html = html.replace("(%AppData%\\XauusdTradeJournal)", "(এই কম্পিউটারেই)")
    open(os.path.join(dest, "app.html"), "w", encoding="utf-8").write(html)
    cfg = {k: app[k] for k in ("appId", "displayName", "dataDirName", "width",
                               "height", "minWidth", "minHeight", "userAgent")}
    cfg["version"] = VERSION
    json.dump(cfg, open(os.path.join(dest, "config.json"), "w", encoding="utf-8"),
              ensure_ascii=False, indent=2)
    img = draw_icon(app["icon"])
    img.resize((512, 512), Image.LANCZOS).save(os.path.join(dest, "icon.png"))
    img.resize((256, 256), Image.LANCZOS).save(
        os.path.join(dest, "icon.ico"),
        sizes=[(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    write_icns(img, os.path.join(dest, "icon.icns"))
    json.dump({
        "name": app["appId"], "version": VERSION,
        "description": app["displayName"],
        "main": "main.js", "author": "Mahade Hassan <mahade911@yandex.com>",
        "license": "UNLICENSED",
        "homepage": "https://github.com/mahade911ksa-cmd/mahade-apps",
        "dependencies": app.get("dependencies", {}),
        "build": {
            "appId": "com.mahade." + app["appId"].replace("-", ""),
            "electronVersion": "37.10.3",
            "productName": app["bundleName"],
            "files": ["main.js", "preload.js", "updater.js", "app.html",
                      "about.html", "config.json", "icon.png", "package.json"]
                     + app.get("extraFiles", [])
                     + app.get("extraBuildFiles", []),
            "win": {"target": [{"target": "nsis", "arch": ["x64"]}],
                    "icon": "icon.ico",
                    "artifactName": app["appId"] + "-${version}-windows-x64-setup.exe"},
            "nsis": {"oneClick": False, "allowToChangeInstallationDirectory": True,
                     "createDesktopShortcut": True, "createStartMenuShortcut": True},
            "mac": {"target": [{"target": "zip", "arch": ["x64", "arm64"]}],
                    "icon": "icon.icns", "category": app.get("category", "public.app-category.finance"),
                    "identity": None,
                    "extendInfo": {
                        "NSCameraUsageDescription":
                            "Document scanner camera / ডকুমেন্ট স্ক্যানারের ক্যামেরা",
                    },
                    "artifactName": app["appId"] + "-${version}-mac-${arch}.zip"},
            # শুধু AppImage: deb-ও বানালে Release আপলোড অনেক বড় হয়ে যায়
            "linux": {"target": [{"target": "AppImage", "arch": ["x64"]}],
                      "icon": "icon.png", "category": app.get("linuxCategory", "Finance"),
                      "artifactName": app["appId"] + "-${version}-linux-x64.${ext}",
                      "executableName": app["appId"]},
        },
    }, open(os.path.join(dest, "package.json"), "w"), indent=2)
    open(os.path.join(dest, "about.html"), "w", encoding="utf-8").write(about_html(app))
    print("prepared", app["dirName"])
print("done")
