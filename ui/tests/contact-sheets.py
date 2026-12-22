"""Arrange browser captures for visual review; optional Pillow utility, not app code."""
import json
from pathlib import Path
from PIL import Image, ImageDraw

results = Path(__file__).resolve().parents[1] / 'test-results'
states = dict.fromkeys(row['state'] for row in json.loads((results / 'matrix.json').read_text()))
for state in states:
    sheet = Image.new('RGB', (1640, 1520), '#ffffff')
    draw = ImageDraw.Draw(sheet)
    for row, theme in enumerate(('light', 'dark')):
        x = 0
        for width in (360, 1280, 1920):
            image = Image.open(results / f'{state}-{theme}-{width}.jpg')
            target_width = 360 if width == 360 else 640
            image = image.resize((target_width, round(image.height * target_width / image.width)))
            draw.text((x + 8, row * 760 + 8), f'{state} / {theme} / {width}px', fill='#17212b')
            sheet.paste(image, (x, row * 760 + 32))
            x += target_width
    sheet.save(results / f'{state}-contact.jpg', quality=90)
