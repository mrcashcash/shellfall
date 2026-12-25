"""
Packs the vehicles' files smaller for the game to fetch: each .glb in the folder is read and written again with its
shapes Draco-compressed. kit.py writes them packed already; this is for files made before it did. Run with

    blender --background --python tools/blender/pack.py -- public/models
"""
import os
import sys

import bpy

DRACO = dict(export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7, export_draco_position_quantization=14,
             export_draco_normal_quantization=10, export_draco_texcoord_quantization=14)

if __name__ == '__main__':
    folder = sys.argv[sys.argv.index('--') + 1]
    for file in sorted(os.listdir(folder)):
        if not file.endswith('.glb'):
            continue
        path = os.path.join(folder, file)
        before = os.path.getsize(path)
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=path)
        meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
        tris = sum(len(p.vertices) - 2 for o in meshes for p in o.data.polygons)
        for o in meshes:
            o.data.materials.clear()
        bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_materials='NONE', export_texcoords=True, export_normals=True, export_yup=True,
                                  export_apply=False, export_animations=False, **DRACO)
        print(f'PACKED {file}: {len(meshes)} meshes ({", ".join(sorted(o.name for o in meshes))}), {tris} triangles, {before / 1e6:.2f} MB -> {os.path.getsize(path) / 1e6:.2f} MB')
