"""40 posters of 500 x 750, each its own, heavy enough to decode as a real one."""
import json, os, random
from PIL import Image, ImageFilter
os.makedirs('/tmp/pictures', exist_ok=True); names = []
for n in range(40):
    r = random.Random(n); im = Image.new('RGB', (50, 75))
    im.putdata([(r.randrange(256), r.randrange(256), r.randrange(256)) for _ in range(50 * 75)])
    p = f'/tmp/pictures/{n}.jpg'; im.resize((500, 750), Image.BICUBIC).filter(ImageFilter.GaussianBlur(2)).save(p, quality=85); names.append(p)
json.dump(names, open('/tmp/pictures/list.json', 'w')); print(os.path.getsize(names[0]))
