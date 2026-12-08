"""Képernyőképek az alkalmazásról és a bemutatkozó oldalról (Playwright, Chromium).

Használat:  pip install playwright && playwright install chromium
            python tests/screenshots.py
A képek a tests/out mappába kerülnek. Az alkalmazás itt Claude nélkül fut, ezért a mintahetet mutatja.
"""
import asyncio
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "tests" / "out"
SHOTS = [
    ("app-mobil", ROOT / "app" / "index.html", 400, 860, False),
    ("landing-asztali", ROOT / "landing" / "index.html", 1200, 800, True),
    ("landing-mobil", ROOT / "landing" / "index.html", 390, 800, True),
]


async def main():
    OUT.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        for name, page_file, width, height, full in SHOTS:
            page = await browser.new_page(viewport={"width": width, "height": height})
            await page.goto(page_file.as_uri())
            await page.wait_for_timeout(600)
            await page.screenshot(path=str(OUT / f"{name}.png"), full_page=full)
            await page.close()
        await browser.close()
    print(f"Kész: {OUT}")


asyncio.run(main())
