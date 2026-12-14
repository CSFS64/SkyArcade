"""Print the shop fascia, enamel plates, posters and fabric swatches for street-kit.py.
Run with ordinary Python and Pillow. The labels are fictional. No online assets.
"""
from pathlib import Path
import sys

# name: top-left x, y, width, height in the print sheet
PRINTS = {
    'grocer': (0, 0, 2048, 128),
    'club': (0, 128, 2048, 128),
    'school': (0, 256, 1024, 128), 'clinic': (1024, 256, 1024, 128),
    'council': (0, 384, 1024, 128), 'entry': (1024, 384, 512, 128),
    'post': (1536, 384, 512, 128),
    'hours': (0, 512, 320, 448), 'concert': (320, 512, 320, 448),
    'bread': (640, 512, 320, 448), 'notice': (960, 512, 320, 448),
    'boards': (1280, 512, 768, 448), 'paint': (0, 960, 2048, 64),
}


def main(out):
    import random
    from PIL import Image, ImageDraw, ImageFont
    rng = random.Random(1984)
    sheet = Image.new('RGB', (2048, 1024))
    cream, navy, red, jade, wheat = '#f7edd1', '#244257', '#9f3928', '#205651', '#e6b458'

    def label(y, text, size, color, bold=True):
        font = ImageFont.truetype('DejaVuSans-Bold.ttf' if bold else 'DejaVuSans.ttf', size)
        draw.text((w / 2, y), text, anchor='mm', font=font, fill=color)

    for k, (x, y, w, h) in PRINTS.items():
        titles = {
            'grocer': ('П Р О Д У К Т И', jade), 'club': ('Б У Д И Н О К    К У Л Ь Т У Р И', red),
            'school': ('Ш К О Л А', navy), 'clinic': ('А М Б У Л А Т О Р І Я', jade),
            'council': ('С І Л Ь С Ь К А   Р А Д А', navy), 'entry': ('ПІД’ЇЗД', navy), 'post': ('ПОШТА', navy)
        }
        panel = Image.new('RGB', (w, h), cream)
        draw = ImageDraw.Draw(panel)
        if k in titles:
            title, bg = titles[k]
            draw.rectangle((0, 0, w, h), bg)
            draw.rounded_rectangle((9, 9, w-10, h-10), 9, outline=cream, width=3)
            size = 91 if k == 'grocer' else 64 if k in ('clinic','council') else 76
            label(68, title, size, cream)
            if k == 'grocer':
                for a in (369, w-369):
                    draw.line((a-240, 64, a+240, 64), wheat, 3)
                    draw.polygon([(a-35, 64),(a, 29),(a+35, 64),(a, 99)], wheat)
                    draw.ellipse((a-12, 52, a+12, 76), jade)
            for a in (20, w-21):
                draw.ellipse((a-4,60,a+4,68), '#b6b3a3')
        elif k == 'hours':
            draw.rectangle((9,9,w-10,h-10), outline=jade, width=6)
            label(68, 'ГРАФІК РОБОТИ', 28, jade)
            for j, title in enumerate(['ПН – СБ','08 – 20','НЕДІЛЯ','09 – 18']):
                label(139+j*57, title, 51 if j%2 else 25, red if j%2 else navy)
            label(383, 'БЕЗ ПЕРЕРВИ', 21, jade)
        elif k == 'bread':
            draw.rectangle((0,0,w,h), red)
            for i in range(3):
                a = 90+i*70
                draw.line((a,70,a,277), wheat, 5)
                for j in range(6):
                    for s in [-1,1]:
                        b = 130+j*23
                        draw.polygon(((a,b),(a+26*s,b-22),(a+26*s,b-40),(a,b-17)), wheat)
            label(320, 'СВІЖИЙ', 43, cream)
            label(386, 'ХЛІБ', 72, cream)
        elif k == 'concert':
            draw.ellipse((37,36,283,282), red)
            for i in range(7):
                draw.arc((19+i*15,140+i*8,301-i*15,308-i*8), 0,180,navy,7)
            label(158, '♪', 144, cream)
            label(356, 'КОНЦЕРТ', 47, navy)
            label(404, 'СУБОТА   /   18:00', 23, red)
        elif k == 'notice':
            label(55, 'ОГОЛОШЕННЯ', 29, navy)
            for j in range(23):
                b = 93+j*14
                draw.rectangle((29,b,rng.randint(210,294),b+4), '#777467')
        elif k == 'boards':
            draw.rectangle((0,0,w,h), '#b99569')
            for j in range(550):
                a,b = rng.randrange(w),rng.randrange(h)
                t = rng.randrange(-30,20)
                draw.line((a,b,a+rng.randrange(30,450),b+rng.randrange(-4,4)),(185+t,149+t,105+t),rng.randrange(1,4))
        else:
            draw.rectangle((0,0,w,h),'#f8f8f8')
        # Worn ink, water marks and chips concentrated at folded metal edges.
        for _ in range(w*h//75):
            a,b = rng.randrange(w),rng.randrange(h)
            if min(a,b,w-a,h-b)<7 and k!='paint':
                draw.line((a,b,a+rng.randrange(1,9),b), '#78533c',2)
            else:
                t = rng.randrange(-30,7)
                draw.line((a,b,a+1,b+rng.randrange(1,7)), tuple(max(0,min(255,c+t)) for c in panel.getpixel((a,b))))
        sheet.paste(panel,(x,y))
    sheet.save(Path(out), quality=94, subsampling=0)


if __name__ == '__main__':
    main(sys.argv[-1])
