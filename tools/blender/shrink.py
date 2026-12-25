"""
Makes the vehicles' shade pictures smaller for the game to fetch: each -ao.webp in the folder that is larger than the
size asked for is averaged down to it and written again. kit.py writes them at this size already; this is for
pictures made before it did. Run with

    blender --background --python tools/blender/shrink.py -- public/models [size] [quality]
"""
import os
import sys

import bpy
import numpy as np

if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:]
    folder, size, quality = os.path.abspath(args[0]), int(args[1]) if len(args) > 1 else 1024, int(args[2]) if len(args) > 2 else 88
    for file in sorted(os.listdir(folder)):
        if not file.endswith('-ao.webp'):
            continue
        path = os.path.join(folder, file)
        before = os.path.getsize(path)
        src = bpy.data.images.load(path)
        src.colorspace_settings.name = 'Non-Color'
        w, h = src.size
        k = w // size
        if w != h or k < 1 or w != size * k or (k == 1 and len(args) < 3):
            print(f'LEFT {file}: {w} x {h}')
            continue
        px = np.empty(w * h * 4, dtype=np.float32)
        src.pixels.foreach_get(px)
        # every dot of the smaller picture is the mean of the square of dots it stands for
        px = px.reshape(size, k, size, k, 4).mean(axis=(1, 3))
        px[..., 3] = 1.0
        img = bpy.data.images.new(file, size, size, alpha=False, float_buffer=False)
        img.colorspace_settings.name = 'Non-Color'
        img.pixels.foreach_set(px.ravel())
        img.filepath_raw = path
        img.file_format = 'WEBP'
        img.save(quality=quality)
        print(f'SHRUNK {file}: {w} -> {size} across, {before / 1e6:.2f} MB -> {os.path.getsize(path) / 1e6:.2f} MB')
