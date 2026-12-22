"""Gera as fotografias periciais dos casos a partir das cenas (`scene`) dos arquivos JSON.

Uso (precisa do Blender como módulo do Python: pip install bpy pillow):
    python tools/render-photos.py               # só o que mudou
    python tools/render-photos.py easy-002      # um caso
    python tools/render-photos.py --force easy-002

Saída: fotos/<caso>/cena.jpg (introdução) e fotos/<caso>/<pista>.jpg, mais fotos/index.json.
"""
import glob
import hashlib
import json
import math
import os
import random
import sys

import bpy
from mathutils import Vector
from PIL import Image, ImageChops, ImageDraw, ImageEnhance, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'fotos')
U = 0.62          # metros por casa do mapa
WALL = 2.7        # altura das paredes
VERSION = 5       # subir quando o desenho mudar, para refazer todas as fotos
SIZE = (960, 676)
SAMPLES = int(os.environ.get('SAMPLES', 24))
TOPS = {'table': 0.75, 'desk': 0.75, 'counter': 0.92, 'stove': 0.92, 'bed': 0.55, 'sofa': 0.45, 'box': 0.45,
        'safe': 0.7, 'piano': 1.0, 'rug': 0.012, 'chair': 0.46}
SMALL = {'knife', 'gun', 'glass', 'bottle', 'clock', 'bag', 'paper', 'phone', 'key', 'candle', 'lamp', 'marker', 'tv', 'box', 'plant'}
FLAT = {'blood', 'spill', 'rug', 'footprints'}
_mats = {}


# ---------- materiais ----------

def rgb(value, fallback):
    h = (value or fallback).lstrip('#')
    if len(h) == 3:
        h = ''.join(c * 2 for c in h)
    srgb = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb) + (1.0,)


def mat(color, rough=0.6, metal=0.0, noise=0.12, scale=6.0, glass=False, emit=0.0, bump=0.0):
    """Material com variação de cor (desgaste) e relevo opcional."""
    key = (color, rough, metal, noise, scale, glass, emit, bump)
    if key in _mats:
        return _mats[key]
    m = bpy.data.materials.new('m')
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes['Principled BSDF']
    base = rgb(color, '#888888')
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    b.inputs['Base Color'].default_value = base
    if glass:
        b.inputs['Transmission Weight'].default_value = 0.92
        b.inputs['Roughness'].default_value = 0.04
    if emit:
        b.inputs['Emission Color'].default_value = base
        b.inputs['Emission Strength'].default_value = emit
    if noise and not glass:
        co = nt.nodes.new('ShaderNodeTexCoord')
        n = nt.nodes.new('ShaderNodeTexNoise')
        n.inputs['Scale'].default_value = scale
        n.inputs['Detail'].default_value = 8
        ramp = nt.nodes.new('ShaderNodeValToRGB')
        ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = 0.3, 0.72
        ramp.color_ramp.elements[0].color = tuple(c * (1 - noise * 2.6) for c in base[:3]) + (1,)
        ramp.color_ramp.elements[1].color = tuple(min(1, c * (1 + noise)) for c in base[:3]) + (1,)
        nt.links.new(co.outputs['Object'], n.inputs['Vector'])
        nt.links.new(n.outputs['Fac'], ramp.inputs['Fac'])
        nt.links.new(ramp.outputs['Color'], b.inputs['Base Color'])
        if bump:
            bp = nt.nodes.new('ShaderNodeBump')
            bp.inputs['Strength'].default_value = bump
            nt.links.new(n.outputs['Fac'], bp.inputs['Height'])
            nt.links.new(bp.outputs['Normal'], b.inputs['Normal'])
    _mats[key] = m
    return m


def wood(color='#6b452a', rough=0.42):
    key = ('wood', color, rough)
    if key in _mats:
        return _mats[key]
    m = bpy.data.materials.new('wood')
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes['Principled BSDF']
    b.inputs['Roughness'].default_value = rough
    base = rgb(color, '#6b452a')
    co = nt.nodes.new('ShaderNodeTexCoord')
    mp = nt.nodes.new('ShaderNodeMapping')
    mp.inputs['Scale'].default_value = (1.2, 14, 14)
    n = nt.nodes.new('ShaderNodeTexNoise')
    n.inputs['Scale'].default_value = 2.2
    n.inputs['Detail'].default_value = 9
    n.inputs['Distortion'].default_value = 0.8
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = 0.32, 0.7
    ramp.color_ramp.elements[0].color = tuple(c * 0.45 for c in base[:3]) + (1,)
    ramp.color_ramp.elements[1].color = tuple(min(1, c * 1.25) for c in base[:3]) + (1,)
    nt.links.new(co.outputs['Object'], mp.inputs['Vector'])
    nt.links.new(mp.outputs['Vector'], n.inputs['Vector'])
    nt.links.new(n.outputs['Fac'], ramp.inputs['Fac'])
    nt.links.new(ramp.outputs['Color'], b.inputs['Base Color'])
    _mats[key] = m
    return m


def floor_mat(kind):
    m = bpy.data.materials.new('floor')
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes['Principled BSDF']
    co = nt.nodes.new('ShaderNodeTexCoord')
    n = nt.nodes.new('ShaderNodeTexNoise')
    n.inputs['Detail'].default_value = 10
    nt.links.new(co.outputs['Object'], n.inputs['Vector'])
    bump = nt.nodes.new('ShaderNodeBump')
    nt.links.new(bump.outputs['Normal'], b.inputs['Normal'])
    mix = nt.nodes.new('ShaderNodeMixRGB')
    mix.blend_type = 'MULTIPLY'
    nt.links.new(n.outputs['Fac'], mix.inputs['Color2'])
    nt.links.new(mix.outputs['Color'], b.inputs['Base Color'])
    if kind in ('wood', 'tile'):
        br = nt.nodes.new('ShaderNodeTexBrick')
        nt.links.new(co.outputs['Object'], br.inputs['Vector'])
        if kind == 'wood':
            vals = dict(Scale=1.0, c1='#7a5233', c2='#553722', mo='#1d120b', bw=1.5, rh=0.13, ms=0.004)
            n.inputs['Scale'].default_value = 5
            b.inputs['Roughness'].default_value = 0.38
        else:
            vals = dict(Scale=1.0, c1='#d2cdc0', c2='#c2bcae', mo='#5d584e', bw=0.4, rh=0.4, ms=0.006)
            br.offset = 0
            n.inputs['Scale'].default_value = 2.5
            b.inputs['Roughness'].default_value = 0.22
        br.inputs['Scale'].default_value = vals['Scale']
        br.inputs['Color1'].default_value = rgb(vals['c1'], '')
        br.inputs['Color2'].default_value = rgb(vals['c2'], '')
        br.inputs['Mortar'].default_value = rgb(vals['mo'], '')
        br.inputs['Brick Width'].default_value = vals['bw']
        br.inputs['Row Height'].default_value = vals['rh']
        br.inputs['Mortar Size'].default_value = vals['ms']
        nt.links.new(br.outputs['Color'], mix.inputs['Color1'])
        mix.inputs['Fac'].default_value = 0.6
        inv = nt.nodes.new('ShaderNodeInvert')
        nt.links.new(br.outputs['Fac'], inv.inputs['Color'])
        nt.links.new(inv.outputs['Color'], bump.inputs['Height'])
        bump.inputs['Strength'].default_value = 0.25
    else:
        cfg = {'carpet': ('#57262b', 160, 0.95, 0.5, 0.5), 'concrete': ('#8b8984', 3, 0.75, 0.75, 0.12),
               'grass': ('#4f6236', 38, 0.95, 0.95, 1.0), 'stone': ('#77736c', 7, 0.8, 0.9, 0.6)}
        color, scale, rough, fac, bs = cfg.get(kind, cfg['concrete'])
        mix.inputs['Color1'].default_value = rgb(color, '')
        mix.inputs['Fac'].default_value = fac
        n.inputs['Scale'].default_value = scale
        b.inputs['Roughness'].default_value = rough
        bump.inputs['Strength'].default_value = bs
        nt.links.new(n.outputs['Fac'], bump.inputs['Height'])
    return m


# ---------- formas ----------

class Kit:
    """Monta um objeto com origem no centro da área, no chão. x: largura, y: fundo (+y = longe da câmera)."""

    def __init__(self):
        self.root = bpy.data.objects.new('item', None)
        bpy.context.collection.objects.link(self.root)

    def _add(self, material, smooth=False, bevel=0.0):
        o = bpy.context.object
        o.data.materials.append(material)
        if smooth:
            for p in o.data.polygons:
                p.use_smooth = True
        if bevel:
            bv = o.modifiers.new('b', 'BEVEL')
            bv.width, bv.segments, bv.limit_method = bevel, 3, 'ANGLE'
        o.parent = self.root
        return o

    def box(self, x, y, z, w, d, h, material, bevel=0.008, rot=(0, 0, 0)):
        """z é a base do bloco."""
        bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, z + h / 2), rotation=rot)
        o = bpy.context.object
        o.scale = (w, d, h)
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        return self._add(material, bevel=min(bevel, w / 3, d / 3, h / 3))

    def cyl(self, x, y, z, r, h, material, r2=None, rot=(0, 0, 0), bevel=0.0, verts=40):
        bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r, radius2=r if r2 is None else r2, depth=h,
                                        location=(x, y, z + h / 2), rotation=rot)
        o = self._add(material, bevel=bevel)
        for p in o.data.polygons:
            p.use_smooth = len(p.vertices) == 4
        return o

    def ball(self, x, y, z, r, material, scale=(1, 1, 1)):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=20, radius=r, location=(x, y, z))
        bpy.context.object.scale = scale
        return self._add(material, smooth=True)

    def poly(self, points, z, material, thick=0.0):
        me = bpy.data.meshes.new('p')
        me.from_pydata([(x, y, z) for x, y in points], [], [list(range(len(points)))])
        o = bpy.data.objects.new('p', me)
        bpy.context.collection.objects.link(o)
        bpy.context.view_layer.objects.active = o
        o.data.materials.append(material)
        if thick:
            s = o.modifiers.new('s', 'SOLIDIFY')
            s.thickness, s.offset = thick, 1
        o.parent = self.root
        return o

    def text(self, s, x, y, z, size, material, rot):
        cu = bpy.data.curves.new('t', 'FONT')
        cu.body, cu.size, cu.align_x, cu.align_y, cu.extrude = str(s), size, 'CENTER', 'CENTER', 0.0006
        o = bpy.data.objects.new('t', cu)
        bpy.context.collection.objects.link(o)
        cu.materials.append(material)
        o.location, o.rotation_euler, o.parent = (x, y, z), rot, self.root
        return o


def blob(rng, w, d, n=48, rough=0.2):
    ph = [rng.uniform(0, 6.28) for _ in range(6)]
    pts = []
    for i in range(n):
        a = 2 * math.pi * i / n
        r = 1 + sum(rough / (k + 1) * math.sin((k + 2) * a + ph[k]) for k in range(6))
        pts.append((math.cos(a) * w / 2 * r * 0.85, math.sin(a) * d / 2 * r * 0.85))
    return pts


def legs(k, w, d, h, m, t=0.05):
    for sx in (-1, 1):
        for sy in (-1, 1):
            k.box(sx * (w / 2 - t), sy * (d / 2 - t), 0, t, t, h, m)


def it_table(k, w, d, c, r):
    m = wood(c or '#6b452a')
    k.box(0, 0, 0.71, w, d, 0.04, m)
    k.box(0, 0, 0.62, w - 0.12, d - 0.12, 0.09, m)
    legs(k, w - 0.03, d - 0.03, 0.71, m, 0.06)


def it_desk(k, w, d, c, r):
    m = wood(c or '#573722')
    k.box(0, 0, 0.71, w, d, 0.04, m)
    pw = min(0.42, w * 0.32)
    for sx in (-1, 1):
        k.box(sx * (w / 2 - pw / 2 - 0.02), 0, 0, pw, d - 0.06, 0.71, m)
        for i in range(3):
            z = 0.06 + i * 0.215
            k.box(sx * (w / 2 - pw / 2 - 0.02), -d / 2 + 0.025, z, pw - 0.04, 0.02, 0.19, m)
            k.box(sx * (w / 2 - pw / 2 - 0.02), -d / 2 + 0.005, z + 0.09, 0.1, 0.02, 0.012, mat('#b8a06a', 0.3, 1, 0))


def it_chair(k, w, d, c, r):
    s = min(0.46, max(w, 0.4))
    m = wood(c or '#5a3a22')
    k.box(0, 0, 0.43, s, s, 0.035, m)
    legs(k, s, s, 0.43, m, 0.035)
    for sx in (-1, 1):
        k.box(sx * (s / 2 - 0.02), s / 2 - 0.02, 0.45, 0.035, 0.03, 0.48, m)
    for i in range(3):
        k.box(0, s / 2 - 0.02, 0.56 + i * 0.13, s - 0.06, 0.02, 0.06, m)


def it_sofa(k, w, d, c, r):
    m = mat(c or '#5d5246', 0.95, 0, 0.1, 30, bump=0.15)
    d = max(d, 0.8)
    k.box(0, 0, 0.08, w, d, 0.26, m, 0.03)
    k.box(0, d / 2 - 0.12, 0.3, w, 0.24, 0.52, m, 0.08)
    for sx in (-1, 1):
        k.box(sx * (w / 2 - 0.09), 0, 0.2, 0.18, d, 0.42, m, 0.07)
    n = max(1, round((w - 0.36) / 0.65))
    cw = (w - 0.36) / n
    for i in range(n):
        k.box(-w / 2 + 0.18 + cw * (i + 0.5), -0.08, 0.33, cw - 0.015, d - 0.3, 0.15, m, 0.05)


def it_bed(k, w, d, c, r):
    wd = wood('#4e3120')
    sheet = mat(c or '#c9c2b4', 0.95, 0, 0.05, 4, bump=0.25)
    k.box(0, 0, 0.12, w, d, 0.18, wd)
    k.box(0, 0, 0.3, w - 0.04, d - 0.06, 0.24, sheet, 0.06)
    k.box(0, -d * 0.14, 0.52, w, d * 0.7, 0.05, mat('#7b6f62', 0.98, 0, 0.12, 14, bump=0.4), 0.025)
    k.box(0, d / 2 - 0.02, 0.1, w, 0.05, 0.95, wd)
    n = 2 if w > 1.15 else 1
    for i in range(n):
        x = 0 if n == 1 else (-1 if i == 0 else 1) * w / 4
        k.box(x, d / 2 - 0.27, 0.53, w / n - 0.12, 0.36, 0.13, mat('#ddd8cd', 0.95, 0, 0.04, 9, bump=0.2), 0.055, (0.06, 0, r.uniform(-.12, .12)))


def it_shelf(k, w, d, c, r):
    m = wood(c or '#553822')
    if d > w * 1.4:
        w, d, turn = d, w, True
    else:
        turn = False
    d = min(max(d, 0.28), 0.45)
    h = 1.85
    for sx in (-1, 1):
        k.box(sx * (w / 2 - 0.015), 0, 0, 0.03, d, h, m)
    k.box(0, d / 2 - 0.01, 0, w, 0.015, h, m)
    cols = ['#6d2a2a', '#2f4a5d', '#4b5a38', '#8a7548', '#3a3238', '#9a8f7d', '#59422e']
    for i in range(6):
        z = 0.06 + i * 0.355
        k.box(0, 0, z, w - 0.04, d, 0.025, m)
        if i == 5:
            break
        x = -w / 2 + 0.05
        while x < w / 2 - 0.09:
            bw = r.uniform(0.02, 0.05)
            if r.random() < 0.88:
                k.box(x + bw / 2, -0.02, z + 0.025, bw, d * 0.62, r.uniform(0.18, 0.29), mat(r.choice(cols), 0.75, 0, 0.1), 0.003)
            else:
                x += r.uniform(0.05, 0.15)
            x += bw + 0.003
    if turn:
        k.root['turn'] = True


def it_rack(k, w, d, c, r):
    if d > w * 1.4:
        w, d = d, w
        k.root['turn'] = True
    m = wood('#5a4028')
    metal = mat('#777c80', 0.35, 0.9, 0.2)
    k.box(0, d / 2 - 0.03, 0.85, w, 0.03, 0.95, m)
    n = max(4, int(w / 0.24))
    gap = n // 2
    for i in range(n):
        x = -w / 2 + w * (i + 0.5) / n
        k.cyl(x, d / 2 - 0.07, 1.62, 0.006, 0.08, metal, rot=(math.pi / 2, 0, 0))
        if i == gap:
            continue
        L = r.uniform(0.3, 0.55)
        k.cyl(x, d / 2 - 0.08, 1.64 - L, 0.013, L, wood('#8a6a42'))
        k.box(x, d / 2 - 0.08, 1.6 - L, r.choice([0.05, 0.09, 0.13]), 0.03, 0.08, metal)


def it_rug(k, w, d, c, r):
    k.box(0, 0, 0, w, d, 0.012, mat(c or '#6b2f33', 1, 0, 0.3, 90, bump=0.5), 0.004)
    k.box(0, 0, 0.0122, w - 0.18, d - 0.18, 0.001, mat('#a58f6a', 1, 0, 0.3, 90), 0)
    k.box(0, 0, 0.0132, w - 0.24, d - 0.24, 0.001, mat(c or '#6b2f33', 1, 0, 0.3, 70), 0)


def leaves(k, z, spread, n, size, r, color='#3f5a2e'):
    m = mat(color, 0.55, 0, 0.25, 12)
    for _ in range(n):
        a, t = r.uniform(0, 6.28), r.uniform(0.15, 1) ** 0.6
        L = size * r.uniform(0.6, 1.2)
        me = bpy.data.meshes.new('leaf')
        me.from_pydata([(0, 0, 0), (L * .35, L * .14, .02), (L, 0, -.03), (L * .35, -L * .14, .02)], [], [(0, 1, 2, 3)])
        o = bpy.data.objects.new('leaf', me)
        bpy.context.collection.objects.link(o)
        me.materials.append(m)
        el = r.uniform(-0.6, 1.2)
        o.location = (math.cos(a) * spread * t, math.sin(a) * spread * t, z + spread * t * math.sin(el))
        o.rotation_euler = (r.uniform(-.5, .5), -el * 0.7, a)
        o.parent = k.root


def it_plant(k, w, d, c, r):
    s = min(w, d, 0.6)
    k.cyl(0, 0, 0, s * 0.24, s * 0.5, mat('#8a4e32', 0.85), r2=s * 0.33)
    k.cyl(0, 0, s * 0.47, s * 0.3, 0.02, mat('#2a1d14', 1, 0, 0.4, 40))
    leaves(k, s * 0.75, s * 0.55, 90, 0.26, r)


def it_tree(k, w, d, c, r):
    k.cyl(0, 0, 0, 0.15, 2.4, mat('#4a3626', 1, 0, 0.35, 14, bump=0.9), r2=0.09)
    leaves(k, 2.4, max(0.8, min(w, 3) * 0.6), 500, 0.24, r, '#33482a')


def it_lamp(k, w, d, c, r):
    small = min(w, d) < 0.45 or k.root.get('up')
    h = 0.34 if small else 1.35
    k.cyl(0, 0, 0, 0.08 if small else 0.14, 0.02, mat('#6f5a34', 0.35, 1))
    k.cyl(0, 0, 0.02, 0.011, h, mat('#6f5a34', 0.35, 1))
    k.cyl(0, 0, h - 0.04, 0.13 if small else 0.2, 0.2 if small else 0.27, mat('#f3d9a0', 0.9, emit=1.6, noise=0), r2=0.085 if small else 0.13)
    k.root['glow'] = h - 0.1


def it_candle(k, w, d, c, r):
    k.cyl(0, 0, 0, 0.05, 0.012, mat('#8f8263', 0.3, 1))
    k.cyl(0, 0, 0.01, 0.018, 0.14, mat('#e9e1cc', 0.5, noise=0.03))
    k.ball(0, 0, 0.172, 0.009, mat('#ffcf7a', emit=30, noise=0), (1, 1, 2.2))
    k.root['glow'] = 0.2


def it_knife(k, w, d, c, r):
    steel = mat('#c8ccd0', 0.16, 1, 0.05)
    k.poly([(-0.02, -0.013), (0.19, -0.013), (0.215, 0.006), (0.19, 0.017), (-0.02, 0.017)], 0.004, steel, 0.0018)
    k.box(-0.08, 0.002, 0, 0.12, 0.026, 0.018, wood('#2b1a10'), 0.006)
    for x in (-0.11, -0.05):
        k.cyl(x, 0.002, 0.0175, 0.004, 0.0015, steel)
    k.poly([(x * 0.05 + 0.15, y * 0.018 + 0.002) for x, y in blob(r, 1.6, 1.2)], 0.0061, mat('#5a0d0c', 0.18, noise=0.2))


def it_gun(k, w, d, c, r):
    m = mat('#23252a', 0.32, 0.85, 0.1)
    k.box(0.03, 0.03, 0, 0.19, 0.03, 0.026, m, 0.004)
    k.box(-0.035, -0.035, 0.002, 0.042, 0.11, 0.024, mat('#33241a', 0.7), 0.007, (0, 0, -0.22))
    k.cyl(0.13, 0.034, 0.004, 0.007, 0.03, m, rot=(0, math.pi / 2, 0))
    k.box(0.015, -0.005, 0.008, 0.045, 0.006, 0.008, m, 0.002)
    k.box(0.015, 0.047, 0.006, 0.17, 0.006, 0.012, m, 0.002)


def it_glass(k, w, d, c, r):
    g = mat('#e8eef0', glass=True)
    if r.random() < 0.5:
        k.cyl(0, 0, 0.0, 0.034, 0.1, g, r2=0.04)
        k.cyl(0, 0, 0.006, 0.031, 0.03, mat(c or '#7b3b1c', 0.05, noise=0))
    else:
        k.cyl(0, 0, 0, 0.034, 0.004, g)
        k.cyl(0, 0, 0.004, 0.004, 0.08, g)
        k.cyl(0, 0, 0.084, 0.016, 0.08, g, r2=0.036)
        k.cyl(0, 0, 0.088, 0.015, 0.025, mat(c or '#4d0f18', 0.05, noise=0), r2=0.022)


def it_bottle(k, w, d, c, r):
    g = mat(c or '#26402a', 0.08, 0, 0)
    k.cyl(0, 0, 0, 0.038, 0.19, g, bevel=0.004)
    k.cyl(0, 0, 0.19, 0.038, 0.05, g, r2=0.014)
    k.cyl(0, 0, 0.24, 0.014, 0.06, g)
    k.cyl(0, 0, 0.295, 0.016, 0.02, mat('#7a1f22', 0.4))
    k.cyl(0, 0, 0.06, 0.0385, 0.09, mat('#d9cfb4', 0.85, noise=0.1))


def it_clock(k, w, d, c, r):
    k.cyl(0, 0.0, 0, 0.13, 0.035, wood('#4a2d1a'), bevel=0.006)
    k.cyl(0, 0, 0.0352, 0.112, 0.002, mat('#efe7d2', 0.5, noise=0.05))
    dark = mat('#1a1614', 0.5, noise=0)
    for i in range(12):
        a = i * math.pi / 6
        k.box(math.sin(a) * 0.096, math.cos(a) * 0.096, 0.037, 0.005, 0.018, 0.001, dark, 0, (0, 0, -a))
    for L, a, t in ((0.055, 5.35, 0.008), (0.085, 4.2, 0.005)):
        k.box(math.sin(a) * L / 2, math.cos(a) * L / 2, 0.038, t, L, 0.001, dark, 0, (0, 0, -a))


def it_safe(k, w, d, c, r):
    s, dd = min(max(w, 0.45), 0.75), min(max(d, 0.45), 0.6)
    m = mat(c or '#4a5048', 0.5, 0.6, 0.15)
    k.box(0, 0, 0, s, dd, 0.7, m, 0.015)
    k.box(0, -dd / 2 - 0.008, 0.05, s - 0.09, 0.03, 0.6, m, 0.008)
    chrome = mat('#c9c9c4', 0.2, 1)
    k.cyl(-0.05, -dd / 2 - 0.045, 0.36, 0.045, 0.03, chrome, rot=(math.pi / 2, 0, 0))
    k.box(0.1, -dd / 2 - 0.05, 0.36, 0.13, 0.018, 0.022, chrome)


def it_box(k, w, d, c, r):
    w, d = min(w, 0.95), min(d, 0.75)
    h = min(0.45, max(0.2, min(w, d) * 0.75))
    m = mat(c or '#9a7a52', 0.95, 0, 0.12, 5)
    k.box(0, 0, 0, w, d, h, m, 0.004)
    k.box(0, 0, h, 0.06, d, 0.0015, mat('#c6ad7c', 0.35, noise=0.05), 0)
    k.box(0, -d / 2 - 0.001, h - 0.09, 0.06, 0.002, 0.09, mat('#c6ad7c', 0.35, noise=0.05), 0)


def it_bag(k, w, d, c, r):
    m = mat(c or '#4a3020', 0.55, 0, 0.2, 20, bump=0.2)
    o = k.box(0, 0, 0, 0.4, 0.2, 0.26, m, 0.07)
    o.rotation_euler = (0.05, 0, 0)
    for sy in (-0.06, 0.06):
        bpy.ops.mesh.primitive_torus_add(major_radius=0.09, minor_radius=0.008, location=(0, sy, 0.27), rotation=(math.pi / 2 + sy * 3, 0, 0))
        k._add(m, smooth=True)
    k.box(0, -0.103, 0.15, 0.05, 0.01, 0.03, mat('#b59a5a', 0.25, 1), 0.003)


def it_paper(k, w, d, c, r):
    ink = mat('#2c2a33', 0.8, noise=0)
    for i in range(3):
        a, x, y = r.uniform(-.5, .5), r.uniform(-.09, .09), r.uniform(-.06, .06)
        z = 0.001 + i * 0.0014
        k.box(x, y, z, 0.21, 0.297, 0.0008, mat(c or '#e6dfcd', 0.9, noise=0.05), 0, (0, 0, a))
        if i == 2:
            for j in range(11):
                L = r.uniform(0.09, 0.16)
                lx, ly = -0.085 + L / 2, 0.11 - j * 0.021
                k.box(x + lx * math.cos(a) - ly * math.sin(a), y + lx * math.sin(a) + ly * math.cos(a), z + 0.0009, L, 0.004, 0.0003, ink, 0, (0, 0, a))


def it_phone(k, w, d, c, r):
    k.box(0, 0, 0, 0.076, 0.158, 0.009, mat('#17181b', 0.3, 0.4, 0), 0.004)
    k.box(0, 0, 0.0088, 0.07, 0.148, 0.0006, mat('#0a0c12', 0.05, noise=0), 0)
    g = mat('#c9d0d6', 0.2, noise=0)
    for a, L in ((0.5, 0.05), (1.4, 0.06), (2.5, 0.045), (3.6, 0.03), (4.9, 0.05)):
        k.box(0.012 + math.cos(a) * L / 2, 0.03 + math.sin(a) * L / 2, 0.0095, L, 0.0009, 0.0002, g, 0, (0, 0, a))


def it_key(k, w, d, c, r):
    m = mat(c or '#b79a55', 0.28, 1, 0.1)
    bpy.ops.mesh.primitive_torus_add(major_radius=0.014, minor_radius=0.003, location=(-0.03, 0, 0.004))
    k._add(m, smooth=True)
    k.box(0.012, 0, 0.0015, 0.058, 0.006, 0.004, m, 0.001)
    for x in (0.026, 0.035):
        k.box(x, -0.007, 0.0015, 0.005, 0.011, 0.004, m, 0)
    bpy.ops.mesh.primitive_torus_add(major_radius=0.02, minor_radius=0.0012, location=(-0.055, 0.004, 0.003))
    k._add(mat('#bbbbbb', 0.2, 1), smooth=True)


def it_stairs(k, w, d, c, r):
    m = wood(c or '#5e3f28')
    if d > w:
        n = max(4, min(12, int(d / 0.27)))
        for i in range(n):
            k.box(0, -d / 2 + d * (i + 0.5) / n, 0, w, d / n + 0.02, 0.18 * (i + 1), m)
    else:
        n = max(4, min(12, int(w / 0.27)))
        for i in range(n):
            k.box(-w / 2 + w * (i + 0.5) / n, 0, 0, w / n + 0.02, d, 0.18 * (i + 1), m)


def it_bathtub(k, w, d, c, r):
    if d > w:
        w, d = d, w
        k.root['turn'] = True
    e = mat('#dedbd2', 0.12, noise=0.04)
    d = max(d, 0.7)
    for y in (-1, 1):
        k.box(0, y * (d / 2 - 0.05), 0, w, 0.1, 0.56, e, 0.03)
    for x in (-1, 1):
        k.box(x * (w / 2 - 0.05), 0, 0, 0.1, d, 0.56, e, 0.03)
    k.box(0, 0, 0, w - 0.1, d - 0.1, 0.42, mat('#8f9a9c', 0.03, noise=0.1), 0)
    k.cyl(w / 2 - 0.05, 0, 0.56, 0.012, 0.16, mat('#d0d0d0', 0.12, 1))


def it_counter(k, w, d, c, r):
    if d > w * 1.4:
        w, d = d, w
        k.root['turn'] = True
    d = max(d, 0.5)
    m = mat(c or '#8c8172', 0.6, 0, 0.08)
    k.box(0, 0, 0.08, w, d, 0.8, m)
    k.box(0, -0.02, 0.88, w + 0.03, d + 0.05, 0.04, mat('#56524d', 0.18, noise=0.35, scale=30))
    n = max(2, round(w / 0.5))
    for i in range(n):
        x = -w / 2 + w * (i + 0.5) / n
        k.box(x, -d / 2 - 0.008, 0.12, w / n - 0.02, 0.018, 0.72, m)
        k.box(x + w / n / 2 - 0.06, -d / 2 - 0.028, 0.66, 0.012, 0.02, 0.12, mat('#b8b8b4', 0.25, 1))


def it_stove(k, w, d, c, r):
    w, d = min(max(w, .55), .8), max(d, 0.55)
    k.box(0, 0, 0.04, w, d, 0.86, mat(c or '#d6d2c8', 0.3, 0, 0.06), 0.012)
    k.box(0, -d / 2 - 0.006, 0.18, w - 0.1, 0.02, 0.42, mat('#17181a', 0.08, noise=0))
    for sx in (-1, 1):
        for sy in (-1, 1):
            k.cyl(sx * w / 4, sy * d / 4, 0.9, 0.08, 0.018, mat('#222222', 0.7))
    for i in range(4):
        k.cyl(-w / 3 + i * w / 4.5, -d / 2 - 0.015, 0.76, 0.02, 0.03, mat('#2a2a2a', 0.4), rot=(math.pi / 2, 0, 0))


def it_fridge(k, w, d, c, r):
    w, d = min(max(w, .6), .9), min(max(d, 0.6), .75)
    m = mat(c or '#cfccc4', 0.3, 0.1, 0.05)
    k.box(0, 0, 0.03, w, d, 1.72, m, 0.02)
    k.box(0, -d / 2 - 0.015, 0.06, w - 0.01, 0.04, 1.08, m, 0.012)
    k.box(0, -d / 2 - 0.015, 1.16, w - 0.01, 0.04, 0.57, m, 0.012)
    for z, h in ((0.75, 0.3), (1.2, 0.22)):
        k.box(-w / 2 + 0.06, -d / 2 - 0.055, z, 0.02, 0.03, h, mat('#a8a8a6', 0.2, 1))


def it_tv(k, w, d, c, r):
    if not k.root.get('up'):
        it_table_low(k, max(w, 0.9), 0.38)
    z = 0.0 if k.root.get('up') else 0.42
    k.box(0, 0, z, 0.3, 0.16, 0.02, mat('#17181a', 0.4))
    k.box(0, 0.02, z + 0.02, 0.05, 0.03, 0.08, mat('#17181a', 0.4))
    k.box(0, 0, z + 0.08, 0.95, 0.045, 0.55, mat('#17181a', 0.35), 0.01)
    k.box(0, -0.024, z + 0.095, 0.92, 0.002, 0.52, mat('#090b10', 0.06, noise=0), 0)


def it_table_low(k, w, d):
    m = wood('#4a3020')
    k.box(0, 0, 0.1, w, d, 0.32, m)


def it_piano(k, w, d, c, r):
    m = mat(c or '#17120f', 0.12, noise=0.05)
    w = max(w, 1.3)
    k.box(0, 0.14, 0, w, 0.36, 1.18, m, 0.01)
    k.box(0, -0.14, 0.58, w, 0.32, 0.1, m, 0.01)
    legs(k, w, 0.55, 0.6, m, 0.07)
    n = int((w - 0.12) / 0.0235)
    for i in range(n):
        x = -w / 2 + 0.06 + i * 0.0235
        k.box(x + 0.0117, -0.17, 0.68, 0.0222, 0.15, 0.014, mat('#e8e2d2', 0.25, noise=0), 0)
        if i % 7 in (0, 1, 3, 4, 5):
            k.box(x + 0.0235, -0.14, 0.69, 0.012, 0.09, 0.015, mat('#0b0b0b', 0.25, noise=0), 0)


def it_easel(k, w, d, c, r):
    m = wood('#8a6238')
    for sx in (-1, 1):
        k.box(sx * 0.2, -0.02, 0, 0.035, 0.03, 1.75, m, rot=(-0.12, -sx * 0.1, 0))
    k.box(0, 0.38, 0, 0.035, 0.03, 1.65, m, rot=(0.32, 0, 0))
    k.box(0, -0.09, 0.72, 0.62, 0.08, 0.03, m)
    if not k.root.get('has_canvas'):
        it_canvas(k, w, d, c, r)


def it_canvas(k, w, d, c, r):
    tilt = (-0.12, 0, 0)
    k.box(0, 0.0, 0.75, 0.62, 0.025, 0.8, mat('#e4dccb', 0.9, noise=0.05), 0.003, tilt)
    paint = [c or '#2f5fa8', '#1d2f55', '#8fa9c9', '#a8472f']
    for i in range(16):
        x, z = r.uniform(-0.22, 0.22), r.uniform(0.86, 1.44)
        y = -0.0145 - (z - 1.15) * -0.12
        k.box(x, y - 0.001 * i * 0.2, z, r.uniform(0.06, 0.26), 0.002, r.uniform(0.02, 0.09), mat(paint[i % 4], 0.35, 0, 0.25, 25), 0, (-0.12, r.uniform(-.9, .9), 0))


def it_car(k, w, d, c, r):
    if w > d:
        w, d = d, w
        k.root['turn'] = True
    w, L = 1.72, 4.1
    paint = mat(c or '#5c1f24', 0.18, 0.5, 0.04)
    glass = mat('#0d1216', 0.04, noise=0)
    me = bpy.data.meshes.new('car')
    prof = [(-L / 2, .28), (-L / 2, .68), (-L / 2 + .25, .78), (-L / 2 + 1.0, .86), (-L / 2 + 1.6, 1.38), (L / 2 - 1.15, 1.4), (L / 2 - .5, .95), (L / 2 - .05, .9), (L / 2, .3)]
    vs, fs, n = [], [], len(prof)
    for sx in (-1, 1):
        vs += [(sx * (w / 2 - (0.14 if z > 1.2 else 0)), y, z) for y, z in prof]
    fs = [list(range(n))[::-1], list(range(n, 2 * n))] + [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)]
    me.from_pydata(vs, [], fs)
    o = bpy.data.objects.new('car', me)
    bpy.context.collection.objects.link(o)
    me.materials.append(paint)
    b = o.modifiers.new('b', 'BEVEL')
    b.width, b.segments = 0.07, 4
    o.parent = k.root
    k.box(0, -L / 2 + 1.285, 0.82, w - 0.34, 0.012, 0.62, glass, 0.004, (-0.86, 0, 0))
    k.box(0, L / 2 - 0.815, 0.935, w - 0.4, 0.012, 0.5, glass, 0.004, (0.97, 0, 0))
    for sx in (-1, 1):
        k.box(sx * (w / 2 - 0.05), 0.1, 0.92, 0.02, 1.45, 0.34, glass, 0.01, (0, -sx * 0.3, 0))
        for y in (-L / 2 + 0.75, L / 2 - 0.75):
            k.cyl(sx * (w / 2 - 0.1), y, 0.2, 0.31, 0.22, mat('#111111', 0.9), rot=(0, math.pi / 2, 0), bevel=0.03)
            k.cyl(sx * (w / 2 + 0.005), y, 0.31, 0.18, 0.02, mat('#9a9c9e', 0.25, 1), rot=(0, math.pi / 2, 0))
        k.ball(sx * (w / 2 - 0.28), -L / 2 + 0.02, 0.62, 0.1, mat('#e8e6da', 0.05, emit=0.4, noise=0), (1.3, 0.4, 0.8))
    k.box(0, -L / 2 - 0.025, 0.4, 0.42, 0.02, 0.12, mat('#d8d4c4', 0.6, noise=0))


def it_blood(k, w, d, c, r):
    m = mat('#4a0909', 0.12, noise=0.25, scale=3)
    k.poly(blob(r, w * 0.9, d * 0.9), 0.0025, m)
    for _ in range(26):
        a, t, s = r.uniform(0, 6.28), r.uniform(0.5, 0.95), r.uniform(0.008, 0.035)
        cx, cy = math.cos(a) * w * t * 0.6, math.sin(a) * d * t * 0.6
        k.poly([(cx + x, cy + y) for x, y in blob(r, s * 2, s * 1.6, 14)], 0.0032 + _ * 0.00005, m)


def it_spill(k, w, d, c, r):
    m = mat(c or '#5d6a70', 0.04 if not c else 0.14, noise=0.12, scale=3)
    k.poly(blob(r, w, d, rough=0.26), 0.0022, m)
    for _ in range(12):
        a, s = r.uniform(0, 6.28), r.uniform(0.015, 0.06)
        cx, cy = math.cos(a) * w * 0.56, math.sin(a) * d * 0.56
        k.poly([(cx + x, cy + y) for x, y in blob(r, s * 2, s * 2, 16)], 0.0032 + _ * 0.00005, m)


def it_marker(k, w, d, c, r):
    """Objeto recolhido: saco plástico de evidência com etiqueta."""
    k.box(0, 0, 0, 0.24, 0.3, 0.02, mat('#b9bdb6', 0.18, noise=0.15, scale=14, bump=0.5), 0.009)
    k.box(0, -0.08, 0.0202, 0.17, 0.09, 0.001, mat('#e9e4d4', 0.8, noise=0.04), 0)
    k.box(0, 0.12, 0.0202, 0.24, 0.03, 0.001, mat('#8d1b1b', 0.5, noise=0), 0)
    for i in range(3):
        k.box(-0.01, -0.058 - i * 0.02, 0.0213, 0.13, 0.003, 0.0003, mat('#2a2a2a', noise=0), 0)


# ---------- objetos desenhados pelo rótulo ----------

def rod(k, length, r, material, x=0.0, z=None):
    return k.cyl(x, 0, (r if z is None else z) - length / 2, r, length, material, rot=(0, math.pi / 2, 0))


def pr_rod(k, r):
    rod(k, 0.62, 0.013, mat('#5b5d60', 0.45, 0.9, 0.4, 14))


def pr_plank(k, r):
    k.box(0, 0, 0, 0.7, 0.06, 0.03, wood('#8a6238'))


def pr_wrench(k, r):
    m = mat('#8d9195', 0.28, 1, 0.25, 14)
    rod(k, 0.36, 0.011, m)
    for sx in (-1, 1):
        bpy.ops.mesh.primitive_torus_add(major_radius=0.026, minor_radius=0.009, location=(sx * 0.2, 0, 0.011))
        k._add(m, smooth=True)


def pr_hammer(k, r):
    rod(k, 0.36, 0.013, wood('#7a5230'))
    k.box(0.18, 0, 0, 0.045, 0.13, 0.045, mat('#4c4f53', 0.35, 1, 0.3), 0.008)


def pr_axe(k, r):
    rod(k, 0.62, 0.014, wood('#7a5230'))
    k.poly([(0.22, 0.01), (0.31, 0.01), (0.35, 0.15), (0.17, 0.15)], 0.008, mat('#8d9195', 0.25, 1, 0.3), 0.014)


def pr_pick(k, r):
    rod(k, 0.4, 0.014, wood('#7a5230'))
    m = mat('#4c4f53', 0.35, 1, 0.3)
    k.cyl(0.19, 0.09, -0.074, 0.015, 0.18, m, r2=0.003, rot=(-math.pi / 2, 0, 0))
    k.cyl(0.19, -0.06, -0.044, 0.015, 0.12, m, r2=0.006, rot=(math.pi / 2, 0, 0))


def pr_hook(k, r):
    m = mat('#7f8386', 0.3, 1, 0.3)
    k.box(-0.12, 0, 0, 0.13, 0.032, 0.032, wood('#5c3b22'), 0.01)
    pts = [(-0.05, 0), (0.06, 0)] + [(0.06 + 0.055 * math.sin(a), 0.055 - 0.055 * math.cos(a)) for a in [i * 0.3 for i in range(1, 14)]]
    curve(k, [(x, y, 0.014) for x, y in pts], 0.006, m)


def curve(k, points, radius, material):
    cu = bpy.data.curves.new('c', 'CURVE')
    cu.dimensions, cu.bevel_depth, cu.bevel_resolution = '3D', radius, 4
    sp = cu.splines.new('NURBS')
    sp.points.add(len(points) - 1)
    for q, v in zip(sp.points, points):
        q.co = (*v, 1)
    sp.use_endpoint_u = True
    cu.materials.append(material)
    o = bpy.data.objects.new('c', cu)
    bpy.context.collection.objects.link(o)
    o.parent = k.root


def coil(k, r, material, radius):
    pts = []
    for i in range(150):
        a = i * 0.24
        rr = 0.12 + r.uniform(-0.012, 0.012) + 0.02 * math.sin(a * 0.31)
        pts.append((math.cos(a) * rr, math.sin(a) * rr * 0.85, radius * (1 + (i / 150) * 4)))
    pts += [(0.16 + i * 0.03, 0.03 * math.sin(i) - 0.05, radius) for i in range(1, 7)]
    curve(k, pts, radius, material)


def pr_cable(k, r):
    coil(k, r, mat('#3a3c3f', 0.4, 0.7, 0.3, 40), 0.006)


def pr_rope(k, r):
    coil(k, r, mat('#a58a5c', 0.95, 0, 0.4, 120, bump=0.7), 0.009)


def pr_blade(k, r):
    steel = mat('#c8ccd0', 0.18, 1, 0.15)
    k.poly([(-0.08, -0.02), (0.4, -0.02), (0.46, 0.012), (0.38, 0.03), (-0.08, 0.02)], 0.006, steel, 0.003)
    k.box(-0.15, 0, 0, 0.14, 0.032, 0.022, wood('#2b1a10'), 0.007)
    k.poly([(x * 0.09 + 0.33, y * 0.02) for x, y in blob(r, 1.6, 1.2)], 0.0095, mat('#5a0d0c', 0.18, noise=0.2))


def pr_statue(k, r):
    m = mat('#6f5328', 0.35, 1, 0.35, 9)
    k.box(0, 0, 0, 0.13, 0.13, 0.05, mat('#1f1d1c', 0.2, noise=0.3), 0.004)
    k.cyl(0, 0, 0.05, 0.03, 0.06, m, r2=0.02)
    k.ball(0, 0, 0.17, 0.065, m, (1, 0.62, 1.05))
    k.cyl(0, 0, 0.21, 0.022, 0.05, m)
    k.ball(0, 0, 0.29, 0.038, m, (0.85, 1, 1.15))


def pr_weight(k, r):
    m = mat('#33363a', 0.4, 0.9, 0.3)
    k.cyl(0, 0, 0, 0.06, 0.09, m, bevel=0.008)
    k.cyl(0, 0, 0.09, 0.015, 0.03, m)
    k.ball(0, 0, 0.13, 0.022, m)


def pr_dumbbell(k, r):
    m = mat('#2b2d30', 0.4, 0.8, 0.25)
    rod(k, 0.2, 0.014, mat('#a5a8ab', 0.25, 1), z=0.055)
    for sx in (-1, 1):
        k.cyl(sx * 0.1, 0, 0.02, 0.055, 0.07, m, rot=(0, math.pi / 2, 0), bevel=0.01, verts=8)


def pr_tank(k, r):
    m = mat('#7c8a86', 0.35, 0.5, 0.2)
    rod(k, 0.5, 0.07, m, z=0.07)
    k.ball(0.25, 0, 0.07, 0.07, m)
    k.ball(-0.25, 0, 0.07, 0.07, m)
    rod(k, 0.09, 0.02, mat('#a88b45', 0.25, 1), x=0.35, z=0.07)


def pr_cone(k, r):
    o = mat('#c9521c', 0.6, noise=0.1)
    k.box(0, 0, 0, 0.26, 0.26, 0.02, o)
    k.cyl(0, 0, 0.02, 0.1, 0.38, o, r2=0.018)
    k.cyl(0, 0, 0.17, 0.0665, 0.08, mat('#e8e4da', 0.5, noise=0.05), r2=0.049)


def pr_pipette(k, r):
    rod(k, 0.17, 0.0045, mat('#e8eef0', glass=True))
    k.ball(-0.1, 0, 0.014, 0.014, mat('#7a1f22', 0.6), (1.6, 1, 1))


def pr_plate(k, r):
    k.box(0, 0, 0, 0.32, 0.22, 0.018, mat('#55585c', 0.4, 0.9, 0.4, 8), 0.004)


def pr_tripod(k, r):
    m = mat('#1c1d1f', 0.4, 0.5)
    for a in (-0.09, 0, 0.09):
        o = rod(k, 0.62, 0.011, m, z=0.014)
        o.rotation_euler = (0, math.pi / 2, a)
    k.box(0.33, 0, 0, 0.1, 0.09, 0.05, m, 0.01)


def pr_ring(k, r):
    m = mat('#8d9195', 0.3, 1, 0.25)
    bpy.ops.mesh.primitive_torus_add(major_radius=0.06, minor_radius=0.008, location=(0, 0, 0.009), major_segments=40)
    k._add(m, smooth=True)
    k.box(0, -0.06, 0, 0.12, 0.05, 0.014, m, 0.004)


def pr_barrel(k, r):
    m = wood('#7a5230')
    for x, y in ((0, 0), (0.62, 0.1)):
        k.cyl(x, y, 0, 0.24, 0.4, m, r2=0.3)
        k.cyl(x, y, 0.4, 0.3, 0.4, m, r2=0.24)
        for z, rr in ((0.12, 0.262), (0.38, 0.302), (0.66, 0.262)):
            k.cyl(x, y, z, rr, 0.04, mat('#45484b', 0.45, 0.9, 0.3))


def pr_hay(k, r):
    m = mat('#b0955a', 1, 0, 0.45, 70, bump=1.0)
    k.box(0, 0, 0, 0.9, 0.5, 0.42, m, 0.03)
    k.box(0.1, 0.02, 0.42, 0.85, 0.5, 0.4, m, 0.03, (0, 0, 0.12))


def pr_papers(k, r):
    m = mat('#cfc8b6', 0.95, 0, 0.2, 60, bump=0.4)
    for x in (-0.22, 0.2):
        for i in range(7):
            k.box(x + r.uniform(-.01, .01), r.uniform(-.01, .01), i * 0.05, 0.36, 0.28, 0.047, m, 0.003, (0, 0, r.uniform(-.06, .06)))


def pr_truck(k, r, bus=False):
    paint = mat('#c9c2ae' if bus else '#3d5568', 0.25, 0.2, 0.08)
    glass, dark = mat('#0d1216', 0.04, noise=0), mat('#111111', 0.9)
    w, L, h = 2.1, 6.0, 2.35
    if bus:
        k.box(0, 0, 0.35, w, L, h, paint, 0.12)
        k.box(0, 0, 0.95, w + 0.012, L - 0.1, 0.16, mat('#8c1c22', 0.3, 0.1, 0.1), 0.01)
        for sx in (-1, 1):
            for i in range(6):
                k.box(sx * (w / 2 + 0.004), -L / 2 + 0.75 + i * 0.9, 1.45, 0.02, 0.78, 0.75, glass, 0.03)
        k.box(0, -L / 2 - 0.004, 1.35, w - 0.3, 0.02, 0.95, glass, 0.04)
    else:
        k.box(0, 0.9, 0.55, w, L - 1.9, h, mat('#b8b3a6', 0.5, 0.1, 0.12), 0.02)
        k.box(0, -L / 2 + 0.75, 0.4, w - 0.1, 1.5, 1.75, paint, 0.12)
        k.box(0, -L / 2 - 0.004, 1.3, w - 0.4, 0.02, 0.65, glass, 0.04)
        for sx in (-1, 1):
            k.box(sx * (w / 2 - 0.046), -L / 2 + 0.7, 1.3, 0.02, 0.8, 0.6, glass, 0.03)
    for sx in (-1, 1):
        for y in (-L / 2 + 1.1, L / 2 - 1.2):
            k.cyl(sx * (w / 2 - 0.1), y, 0.31, 0.42, 0.26, dark, rot=(0, math.pi / 2, 0), bevel=0.03)
            k.cyl(sx * (w / 2 + 0.03), y, 0.43, 0.22, 0.02, mat('#9a9c9e', 0.25, 1), rot=(0, math.pi / 2, 0))
        k.ball(sx * (w / 2 - 0.3), -L / 2 - 0.01, 0.72, 0.1, mat('#e8e6da', 0.05, emit=0.4, noise=0), (1.2, 0.4, 1))


def pr_bus(k, r):
    pr_truck(k, r, True)


def pr_plane(k, r):
    m = mat('#d5d2c8', 0.25, 0.3, 0.06)
    k.ball(0, 0, 1.05, 0.62, m, (1, 4.2, 1))
    k.box(0, -0.4, 1.4, 6.4, 1.0, 0.09, m, 0.04)
    k.box(0, 2.35, 1.1, 2.0, 0.5, 0.06, m, 0.03)
    k.box(0, 2.4, 1.15, 0.07, 0.55, 0.85, m, 0.03)
    k.box(0, -1.35, 1.35, 0.8, 0.5, 0.35, mat('#0d1216', 0.04, noise=0), 0.12)
    k.box(0, -2.64, 0.4, 0.1, 0.03, 1.3, mat('#1c1d1f', 0.4), 0.01, (0, 0.5, 0))
    for x, y in ((-0.7, -0.3), (0.7, -0.3), (0, -1.9)):
        k.cyl(x, y, 0.13, 0.17, 0.12, mat('#111111', 0.9), rot=(0, math.pi / 2, 0))
        k.cyl(x * 0.8, y, 0.18, 0.025, 0.6, mat('#8d9195', 0.3, 1))


# (tipos em que vale, começo de palavra no rótulo, desenho)
PROPS = [
    (('car',), 'ônibus onibus micro-ônibus', pr_bus), (('car',), 'caminh carreta furg van', pr_truck), (('car',), 'aeronave avi monomotor', pr_plane),
    (('box',), 'barril barrica barris tonel', pr_barrel), (('box',), 'fardo feno', pr_hay), (('box',), 'pilha jorna', pr_papers),
    (('bag', 'marker'), 'corda laço', pr_rope),
    (('marker',), 'fac espada sabre adaga punhal', pr_blade), (('marker',), 'machado', pr_axe), (('marker',), 'picareta', pr_pick),
    (('marker',), 'martelo marreta', pr_hammer), (('marker',), 'gancho âncora', pr_hook), (('marker',), 'chave', pr_wrench),
    (('marker',), 'cabo fio mola mangueira arame', pr_cable), (('marker',), 'estátua troféu busto', pr_statue), (('marker',), 'haltere', pr_dumbbell),
    (('marker',), 'tubo válvula cilindro extintor carretel', pr_tank), (('marker',), 'cone', pr_cone), (('marker',), 'pipeta seringa', pr_pipette),
    (('marker',), 'tripé', pr_tripod), (('marker',), 'ripa taco bastão remo', pr_plank), (('marker',), 'barra cano pé vara', pr_rod),
    (('marker',), 'chapa forma placa', pr_plate), (('marker',), 'estribo argola algema', pr_ring), (('marker',), 'contrapeso pedestal carimbo peso', pr_weight),
]


def prop_for(kind, label):
    # vale a primeira palavra do rótulo que tiver desenho
    for word in (label or '').lower().split():
        for kinds, starts, fn in PROPS:
            if kind in kinds and word.startswith(tuple(starts.split())):
                return fn
    return None


STAINS = {'óleo': '#14110d', 'graxa': '#14110d', 'lubrificante': '#1d1912', 'vinho': '#3a0812', 'terra': '#33241a', 'pó': '#a8a296', 'água': '#50606a'}


ITEMS = {n[3:]: f for n, f in list(globals().items()) if n.startswith('it_')}


# ---------- corpo coberto por lençol ----------

BODY = '/tmp/mysteries-body.blend'


def simulate_body():
    """Simula um lençol caindo sobre um corpo deitado de costas. Feito uma vez e reaproveitado."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    parts = [((0, .74, .12), (.095, .12, .115)), ((0, .42, .12), (.2, .24, .12)), ((0, .1, .11), (.17, .24, .105)),
             ((.3, .3, .07), (.055, .28, .055)), ((-.27, .36, .07), (.055, .24, .055)), ((-.33, .02, .06), (.05, .2, .045)), ((.36, -.02, .06), (.05, .2, .045)),
             ((.11, -.34, .09), (.085, .32, .085)), ((-.12, -.32, .09), (.085, .32, .085)), ((.15, -.72, .07), (.06, .24, .062)), ((-.19, -.7, .07), (.06, .24, .062))]
    for loc, sc in parts:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=14, radius=1, location=loc)
        o = bpy.context.object
        o.scale = sc
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        o.modifiers.new('c', 'COLLISION')
        o.collision.thickness_outer = 0.006
        o.collision.cloth_friction = 30
    bpy.ops.mesh.primitive_plane_add(size=8)
    bpy.context.object.modifiers.new('c', 'COLLISION')
    bpy.context.object.collision.thickness_outer = 0.004
    bpy.context.object.collision.cloth_friction = 40
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=56, y_subdivisions=84, size=1, location=(0.02, 0.09, 0.29), rotation=(0, 0, 0.07))
    s = bpy.context.object
    s.scale = (1.25, 1.85, 1)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    rr = random.Random(4)
    for v in s.data.vertices:
        v.co.z += 0.02 * math.sin(v.co.x * 9 + v.co.y * 4) + rr.uniform(-0.002, 0.002)
    cl = s.modifiers.new('cl', 'CLOTH')
    cl.settings.quality = 5
    cl.settings.mass = 0.25
    cl.settings.bending_stiffness = 0.12
    cl.settings.tension_stiffness = cl.settings.compression_stiffness = 20
    cl.collision_settings.distance_min = 0.004
    sc = bpy.context.scene
    sc.frame_end = 45
    cl.point_cache.frame_end = 45
    for f in range(1, 46):
        sc.frame_set(f)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(s.evaluated_get(dg))
    me.name = 'lencol'
    bpy.data.libraries.write(BODY, {me}, fake_user=True)


def put_body(k, w, d, c, chalk, r):
    if chalk:
        pts = [(-.08, .85), (.08, .85), (.1, .68), (.25, .6), (.55, .8), (.62, .72), (.3, .42), (.2, .1), (.27, -.4), (.3, -.85), (.14, -.86), (.05, -.2), (-.12, -.45), (-.28, -.84), (-.42, -.78), (-.24, -.3), (-.2, .3), (-.52, .1), (-.58, .2), (-.26, .6), (-.1, .68)]
        m = mat('#eeeae0', 1, noise=0.2, scale=40)
        for a, b in zip(pts, pts[1:] + pts[:1]):
            L = math.dist(a, b)
            k.box((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0.001, L + 0.02, 0.025, 0.0015, m, 0, (0, 0, math.atan2(b[1] - a[1], b[0] - a[0])))
        return
    if not os.path.exists(BODY):
        raise RuntimeError('rode simulate_body antes')
    with bpy.data.libraries.load(BODY) as (src, dst):
        dst.meshes = ['lencol']
    me = dst.meshes[0]
    me.materials.clear()
    me.materials.append(mat('#d8d3c6', 0.95, 0, 0.06, 3, bump=0.05))
    for p in me.polygons:
        p.use_smooth = True
    o = bpy.data.objects.new('lencol', me)
    bpy.context.collection.objects.link(o)
    o.parent = k.root
    # a malha vem no espaço do objeto simulado
    o.location, o.rotation_euler = (0.02, 0.09, 0.29), (0, 0, 0.07)
    sub = o.modifiers.new('s', 'SUBSURF')
    sub.render_levels = 2
    trousers, shoe = mat(c or '#2b2d33', 0.9, noise=0.1), mat('#1d1512', 0.3, noise=0.15)
    for sx, ang in ((.16, -.25), (-.2, .35)):
        k.cyl(sx, -0.93, 0.065, 0.05, 0.16, trousers, rot=(math.pi / 2, 0, 0)).location.z = 0.065
        k.box(sx + ang * -0.1, -1.03, 0.0, 0.085, 0.085, 0.24, shoe, 0.035, (0.25, ang, 0))
        k.box(sx + ang * -0.1, -1.075, 0.0, 0.09, 0.02, 0.255, mat('#3b2c20', 0.8), 0.008, (0.25, ang, 0))


def footprints(points, color):
    k = Kit()
    m = mat(color or '#1a1210', 0.35, noise=0.3, scale=20)
    pts = [Vector((x * U, -y * U)) for x, y in points]
    side, step = 1, 0.36
    for a, b in zip(pts, pts[1:]):
        L = (b - a).length
        dr = (b - a).normalized() if L else Vector((0, 1))
        nr = Vector((-dr.y, dr.x))
        for i in range(int(L / step)):
            c = a + dr * (i + 0.5) * step + nr * 0.08 * side
            side *= -1
            for off, ww, ll in ((0.05, 0.085, 0.16), (-0.09, 0.06, 0.07)):
                p = c + dr * off
                k.poly([(p.x + dr.x * math.sin(t) * ll / 2 + nr.x * math.cos(t) * ww / 2, p.y + dr.y * math.sin(t) * ll / 2 + nr.y * math.cos(t) * ww / 2)
                        for t in [2 * math.pi * j / 20 for j in range(20)]], 0.003, m)


# ---------- cômodo ----------

def wall(x1, y1, x2, y2, holes, color):
    """Parede com vãos: holes = [(início, fim, base, topo)] ao longo do comprimento."""
    k = Kit()
    L = math.dist((x1, y1), (x2, y2))
    k.root.location = (x1, y1, 0)
    k.root.rotation_euler = (0, 0, math.atan2(y2 - y1, x2 - x1))
    m = mat(color, 0.92, 0, 0.07, 1.4, bump=0.03)
    x = 0
    for a, b, z0, z1 in sorted(holes) + [(L, L, 0, WALL)]:
        a, b = max(0, min(a, L)), max(0, min(b, L))
        if a > x:
            k.box((x + a) / 2, 0, 0, a - x, 0.1, WALL, m, 0)
            k.box((x + a) / 2, 0, 0, a - x, 0.13, 0.1, mat('#cfc8b8', 0.6, noise=0.05), 0.004)
        if b > a:
            if z0 > 0:
                k.box((a + b) / 2, 0, 0, b - a, 0.1, z0, m, 0)
            k.box((a + b) / 2, 0, z1, b - a, 0.1, WALL - z1, m, 0)
        x = max(x, b)
    return k


def opening(k, a, b, it):
    """Porta ou janela, no sistema da parede."""
    w, cx = b - a, (a + b) / 2
    if it['type'] == 'door':
        m = wood('#5d3d26')
        for x in (a, b):
            k.box(x, 0, 0, 0.07, 0.16, 2.08, m)
        k.box(cx, 0, 2.04, w + 0.07, 0.16, 0.07, m)
        leaf = Kit()
        leaf.root.parent = k.root
        leaf.root.location = (a, 0, 0)
        leaf.root.rotation_euler = (0, 0, 0 if it.get('locked') or not it.get('open') else -1.1)
        leaf.box(w / 2, 0, 0.01, w - 0.06, 0.045, 2.02, m)
        for z in (0.2, 1.12):
            for sy in (-1, 1):
                leaf.box(w / 2, sy * 0.022, z, w - 0.28, 0.012, 0.76, m, 0.005)
        for sy in (-1, 1):
            leaf.ball(w - 0.12, sy * 0.06, 1.0, 0.03, mat('#b79a55', 0.2, 1))
            if it.get('locked'):
                leaf.box(w - 0.09, sy * 0.04, 1.22, 0.16, 0.025, 0.04, mat('#9a9a98', 0.25, 1))
        return
    m = mat('#d5cfc1', 0.5, noise=0.06)
    for x in (a, b):
        k.box(x, 0, 0.9, 0.06, 0.15, 1.2, m)
    for z in (0.88, 2.06):
        k.box(cx, 0, z, w + 0.12, 0.2, 0.05, m)
    pane = mat('#0c1220', 0.03, noise=0)
    shift = w / 2 if it.get('open') else 0
    k.box(cx, 0.05, 0.93, w, 0.004, 1.13, mat('#05070c', 1, noise=0), 0)
    k.box(a + w / 4 + shift * 0.9, -0.01, 0.95, w / 2, 0.012, 1.1, pane, 0)
    if not it.get('open'):
        k.box(b - w / 4, -0.01, 0.95, w / 2, 0.012, 1.1, pane, 0)
    k.box(cx, -0.01, 0.93, 0.045, 0.05, 1.13, m)


def tent(n, x, y, z, cam, s=1.0):
    """Placa amarela de evidência com número, virada para a câmera."""
    k = Kit()
    yellow, black = mat('#f2c21a', 0.45, noise=0.03), mat('#0c0c0c', 0.6, noise=0)
    h, w, dd = 0.17 * s, 0.13 * s, 0.045 * s
    for sy in (-1, 1):
        k.poly([(-w / 2, 0), (w / 2, 0), (w / 2, h), (-w / 2, h)], 0, yellow, 0.002)
        o = bpy.context.view_layer.objects.active
        o.rotation_euler = (math.pi / 2 + sy * math.atan2(dd, h), 0, 0)
        o.location = (0, sy * dd, 0)
    k.text(n, 0, -dd * 0.5 - 0.005, h * 0.5, 0.15 * s, black, (math.pi / 2 - math.atan2(dd, h), 0, 0))
    k.root.location = (x, y, z)
    k.root.rotation_euler = (0, 0, math.atan2(cam.y - y, cam.x - x) + math.pi / 2)


def look(cam, target):
    cam.rotation_euler = (Vector(target) - cam.location).to_track_quat('-Z', 'Y').to_euler()


def clear_view(eye, aim, size, own):
    """Esconde na foto de perto os móveis que ficam entre a câmera e o objeto."""
    s = bpy.context.scene
    up = Vector((0, 0, 1))
    side = (aim - eye).cross(up).normalized()
    half = min(size, 1.0) * 0.45
    for dx, dz in [(0, 0), (1, 0), (-1, 0), (0.6, -0.6), (-0.6, -0.6), (0, 1)]:
        goal = aim + side * dx * half + up * (0.03 + max(0, dz) * half * 0.4) + (eye - aim).normalized() * max(0, -dz) * half * 0.5
        for _ in range(12):
            bpy.context.view_layer.update()
            way = goal - eye
            hit, _p, _n, _i, ob, _m = s.ray_cast(bpy.context.evaluated_depsgraph_get(), eye, way.normalized(), distance=way.length - 0.02)
            root = ob.parent if hit else None
            if not root or root == own:
                break
            for o in [root, *root.children_recursive]:
                o.hide_render = o.hide_viewport = True


ALIASES = {'cadaver': 'body', 'corpo': 'body', 'mesa': 'table', 'cadeira': 'chair', 'faca': 'knife', 'arma': 'gun', 'sangue': 'blood'}


def build(scene, focus, seed, path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _mats.clear()
    r = random.Random(seed)
    cols, rows = scene.get('w', 10), scene.get('h', 8)
    W, D = cols * U, rows * U
    outdoor = scene.get('floor') in ('grass',) or scene.get('outdoor')
    items = [dict(it, type=ALIASES.get(it['type'], it['type'])) for it in scene.get('items', []) if it.get('type')]

    # números na ordem da lista, iguais aos da legenda do app
    n = 0
    for it in items:
        it['n'] = 0
        if it.get('label'):
            n += 1
            it['n'] = n

    bpy.ops.mesh.primitive_plane_add(size=1, location=(W / 2, -D / 2, 0))
    fl = bpy.context.object
    fl.scale = (W + (30 if outdoor else 3), D + (30 if outdoor else 6), 1)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    fl.data.materials.append(floor_mat(scene.get('floor')))

    sides = {'top': ((0, 0), (W, 0)), 'left': ((0, -D), (0, 0)), 'right': ((W, 0), (W, -D))}
    paper = r.choice(['#b9b09c', '#a3a99b', '#a98f72', '#8f9a9e'])
    if not outdoor:
        for side, (p, q) in sides.items():
            holes = []
            for it in items:
                if it['type'] in ('door', 'window') and it.get('side', 'top') == side:
                    ww = max(it.get('w', 1) * U, 0.85)
                    a = {'top': it.get('x', 0) * U, 'left': D - (it.get('y', 0) + it.get('w', 1)) * U, 'right': it.get('y', 0) * U}[side]
                    holes.append((a, a + ww, 0 if it['type'] == 'door' else 0.93, 2.06 if it['type'] == 'window' else 2.06, it))
            k = wall(*p, *q, [h[:4] for h in holes], paper)
            for a, b, _, _, it in holes:
                opening(k, a, b, it)
        for x1, y1, x2, y2 in scene.get('walls', []) or []:
            kk = Kit()
            L = math.dist((x1, y1), (x2, y2)) * U
            if L > 0:
                # paredes internas baixas, para não tapar a foto
                kk.box(0, 0, 0, L, 0.1, 1.1, mat(paper, 0.92, 0, 0.07, 1.4), 0.004)
                kk.root.location = ((x1 + x2) / 2 * U, -(y1 + y2) / 2 * U, 0)
                kk.root.rotation_euler = (0, 0, -math.atan2(y2 - y1, x2 - x1))

    # câmera
    cam_d = bpy.data.cameras.new('c')
    cam = bpy.data.objects.new('c', cam_d)
    bpy.context.collection.objects.link(cam)
    bpy.context.scene.camera = cam
    side = r.choice([-1, 1])
    span = max(W, D * 1.35)
    cam.location = (W / 2 + side * W * 0.2, -D - span * 0.27, min(3.5, 1.8 + span * 0.2))
    cam_d.lens = 25

    supports = []
    for it in items:
        if it['type'] == 'box' and prop_for('box', it.get('label')) is None or it['type'] in TOPS and it['type'] not in SMALL | {'rug'}:
            supports.append(it)
    placed = {}
    roots = {}
    anchors = []
    order = sorted(items, key=lambda it: 0 if it['type'] in FLAT else 1)
    canv = [it for it in items if it['type'] == 'canvas']
    for it in order:
        t = it['type']
        x, y, w, h = it.get('x', 0), it.get('y', 0), it.get('w', 1), it.get('h', 1)
        if t == 'footprints':
            pts = it.get('points') or []
            if len(pts) < 2:
                continue
            footprints(pts, it.get('color'))
            mid = pts[len(pts) // 2]
            pos = Vector((mid[0] * U + 0.28, -mid[1] * U, 0))
            placed[id(it)] = (Vector((mid[0] * U, -mid[1] * U, 0)), 1.1, 0)
            anchors.append((it, pos))
            continue
        if t in ('door', 'window'):
            s = it.get('side', 'top')
            c = (it.get('x', 0) + it.get('w', 1) / 2) * U if s in ('top', 'bottom') else (it.get('y', 0) + it.get('w', 1) / 2) * U
            pos = {'top': Vector((c, -0.4, 0)), 'bottom': Vector((c, -D + 0.15, 0)), 'left': Vector((0.4, -c, 0)), 'right': Vector((W - 0.4, -c, 0))}[s]
            wallp = {'top': Vector((c, 0, 1.2)), 'bottom': pos, 'left': Vector((0, -c, 1.2)), 'right': Vector((W, -c, 1.2))}[s]
            placed[id(it)] = (wallp, 0.9, 1.2)
            anchors.append((it, pos))
            continue
        cx, cy = (x + w / 2) * U, -(y + h / 2) * U
        k = Kit()
        z = 0.0
        if t in SMALL:
            for s in supports:
                if s is not it and s.get('x', 0) <= x + w / 2 <= s.get('x', 0) + s.get('w', 1) and s.get('y', 0) <= y + h / 2 <= s.get('y', 0) + s.get('h', 1):
                    z = TOPS[s['type']] + 0.002
                    k.root['up'] = True
        if t == 'body':
            # corpo em mesa de cirurgia, cama ou sofá fica em cima do móvel
            for q in supports:
                if q['type'] in ('table', 'bed', 'counter') and q['x'] < x + w / 2 < q['x'] + q.get('w', 1) and q['y'] < y + h / 2 < q['y'] + q.get('h', 1):
                    z = TOPS[q['type']]
        rot = -math.radians(it.get('rot', 0))
        if t == 'body':
            put_body(k, w * U, h * U, it.get('color'), it.get('chalk'), r)
            if w > h:
                rot += math.pi / 2
        else:
            if t == 'easel' and any(abs(q.get('x', 0) - x) < 2 and abs(q.get('y', 0) - y) < 2 for q in canv):
                k.root['has_canvas'] = True
            if t == 'canvas':
                near = [q for q in items if q['type'] == 'easel' and abs(q.get('x', 0) - x) < 2 and abs(q.get('y', 0) - y) < 2]
                if near:
                    cx = (near[0]['x'] + near[0].get('w', 1) / 2) * U
                    cy = -(near[0]['y'] + near[0].get('h', 1) / 2) * U - 0.06
            prop = prop_for(t, it.get('label'))
            color = it.get('color')
            if t == 'spill':
                color = next((v for a, v in STAINS.items() if a in (it.get('label') or '').lower()), color)
            if prop:
                prop(k, r)
                if t == 'car' and w > h:
                    k.root['turn'] = True
            else:
                ITEMS.get(t, ITEMS['marker'])(k, w * U, h * U, color, r)
            if k.root.get('turn'):
                rot += math.pi / 2 if x > cols / 2 else -math.pi / 2
            elif t in ('chair', 'sofa') and 'rot' not in it:
                # encosto virado para a parede mais próxima
                edges = {0: y, -math.pi / 2: cols - x - w, math.pi / 2: x}
                if t == 'sofa' and w >= h:
                    edges = {0: y, math.pi: rows - y - h}
                rot += min(edges, key=edges.get)
            elif t in ('knife', 'gun', 'phone', 'key', 'marker') and 'rot' not in it:
                rot += r.uniform(-0.8, 0.8)
            if t == 'clock' and z == 0 and y < 1:
                # relógio de parede
                k.root.location = (cx, -0.052, 1.75)
                k.root.rotation_euler = (math.pi / 2, 0, 0)
                placed[id(it)] = (Vector((cx, -0.06, 1.75)), 0.3, 1.75)
                anchors.append((it, Vector((cx, -0.3, 0))))
                continue
        if t == 'car':
            small = 0.65 if prop is pr_truck else 1
            k.root.scale = (small,) * 3
            long, wide = (6.2 * small, 2.3 * small) if prop else (4.2, 1.9)
            dx, dy = (long, wide) if w > h else (wide, long)
            cx, cy = min(max(cx, dx / 2 + 0.1), max(W - dx / 2 - 0.1, dx / 2 + 0.1)), max(min(cy, -dy / 2 - 0.1), -D + dy / 2 - 1.2)
        if t == 'rack' and y < 2 and w > h:
            cy = -h * U / 2 - 0.06  # encostado na parede do fundo
        k.root.location = (cx, cy, z)
        k.root.rotation_euler = (0, 0, rot)
        if k.root.get('glow'):
            li = bpy.data.lights.new('g', 'POINT')
            li.energy, li.color, li.shadow_soft_size = 9 if t == 'lamp' else 2.5, (1, 0.72, 0.4), 0.06
            lo = bpy.data.objects.new('g', li)
            lo.location = (cx, cy - 0.02, z + k.root['glow'] + 0.32)
            bpy.context.collection.objects.link(lo)
        size = {'body': 1.9, 'car': 4.5}.get(t, 0.42 if t in SMALL and t not in ('box', 'plant', 'tv') else max(w, h) * U)
        placed[id(it)] = (Vector((cx, cy, z)), size, z)
        if t == 'rack':
            placed[id(it)] = (Vector((cx, cy, 1.35)), size, 1.35)
        roots[id(it)] = k.root
        if z:
            anchors.append((it, Vector((cx + 0.17, cy - 0.05, z))))
        elif t in FLAT:
            anchors.append((it, Vector((cx + w * U * 0.32, cy - h * U * 0.36, 0))))
        elif t in SMALL and t not in ('box', 'plant', 'tv'):
            anchors.append((it, Vector((cx + 0.26, cy - 0.06, 0))))
        elif t == 'body':
            anchors.append((it, Vector((cx + 0.62, cy - 0.35, 0))))
        else:
            anchors.append((it, Vector((cx + min(w * U * 0.3, 0.5), cy - h * U / 2 - 0.22, 0))))

    target = None
    if focus:
        target = next((it for it in items if it.get('id') == focus), None)
    if target and id(target) in placed:
        p, size, z = placed[id(target)]
        dist = max(0.75, size * 1.55)
        wallish = z > 0.9
        to = Vector((W / 2 - p.x, -D / 2 - p.y, 0))
        to = to.normalized() if to.length > 0.2 else Vector((0.3, -1, 0))
        front = (to + Vector((r.uniform(-.25, .25), -1.1, 0))).normalized()
        up = 0.15 if wallish else 0.85
        cam.location = p + front * dist * (1 if wallish else 0.75) + Vector((0, 0, dist * up + (0 if wallish else size * 0.1)))
        cam_d.lens = 42
        aim = p + Vector((0, 0, 0 if wallish or size < 0.5 else size * 0.12))
        look(cam, aim)
        clear_view(cam.location, aim, size, roots.get(id(target)))
        cam_d.dof.use_dof = True
        cam_d.dof.focus_distance = (cam.location - aim).length
        cam_d.dof.aperture_fstop = 4.5
        if size < 0.6 and not wallish:
            # régua de perícia ao lado do objeto
            kk = Kit()
            kk.box(0, 0, 0, 0.2, 0.025, 0.0015, mat('#f4f1e8', 0.6, noise=0.02), 0)
            for i in range(0, 20, 2):
                kk.box(-0.095 + i * 0.01, 0, 0.0016, 0.01, 0.025, 0.0004, mat('#101010', 0.6, noise=0), 0)
            kk.root.location = p + Vector((0, -0.2, 0.0005))
            kk.root.rotation_euler = (0, 0, r.uniform(-.06, .06))
        if target['n']:
            pos = p + Vector((0.2 if size < 0.6 else size * 0.45, 0.17 if size < 0.6 else -0.2, 0))
            if not wallish:
                tent(target['n'], pos.x, pos.y, p.z, cam.location, 0.6 if size < 0.6 else 1)
    else:
        look(cam, (W / 2 - side * W * 0.03, -D * 0.46, 0.25))
        used = []
        for it, pos in anchors:
            if not it['n']:
                continue
            pos = pos.copy()
            pos.x, pos.y = min(max(pos.x, 0.15), W - 0.15), min(max(pos.y, -D + 0.1), -0.12)
            for _ in range(8):
                if all((pos - q).length > 0.26 for q in used):
                    break
                pos.x += 0.24 if pos.x < W - 0.4 else -0.24
            used.append(pos)
            tent(it['n'], pos.x, pos.y, pos.z, cam.location, 1.5)

    # luz: flash da câmera, ambiente fraco
    fd = bpy.data.lights.new('flash', 'AREA')
    dist = (cam.location - (placed[id(target)][0] if target and id(target) in placed else Vector((W / 2, -D / 2, 0)))).length
    fd.energy, fd.size = 11.5 * dist ** 2 * (1.5 if not target else 1), 0.12
    fo = bpy.data.objects.new('flash', fd)
    fo.location = cam.location + cam.rotation_euler.to_matrix() @ Vector((0.22, 0.2, 0))
    fo.rotation_euler = cam.rotation_euler
    bpy.context.collection.objects.link(fo)
    world = bpy.data.worlds.new('w')
    bpy.context.scene.world = world
    world.use_nodes = True
    amb = {'night': 0.05, 'dim': 0.16, 'day': 0.55}.get(scene.get('light'), 0.12)
    world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.75, 0.85, 1, 1)
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = amb

    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.cycles.samples = SAMPLES
    s.cycles.use_denoising = True
    s.cycles.max_bounces = 5
    s.render.resolution_x, s.render.resolution_y = SIZE
    s.render.image_settings.file_format = 'PNG'
    s.view_settings.view_transform = 'AgX'
    s.view_settings.look = 'AgX - Medium High Contrast'
    s.render.filepath = path
    bpy.ops.render.render(write_still=True)


# ---------- acabamento de fotografia ----------

def finish(png, jpg, stamp, seed):
    im = Image.open(png).convert('RGB')
    im = ImageEnhance.Color(im).enhance(0.38)
    r, g, b = im.split()
    im = Image.merge('RGB', (r.point(lambda v: min(255, int(v * 1.03 + 5))), g.point(lambda v: int(v * 0.99 + 3)), b.point(lambda v: int(v * 0.9 + 4))))
    im = ImageEnhance.Contrast(im).enhance(1.12)
    W, H = im.size
    # vinheta
    vig = Image.new('L', (W // 8, H // 8), 0)
    ImageDraw.Draw(vig).ellipse((-W // 40, -H // 40, W // 8 + W // 40, H // 8 + H // 40), fill=255)
    vig = vig.filter(ImageFilter.GaussianBlur(W // 60)).resize((W, H)).point(lambda v: 120 + v * 135 // 255)
    im = ImageChops.multiply(im, Image.merge('RGB', (vig,) * 3))
    # grão de filme
    grain = Image.effect_noise((W, H), 17).filter(ImageFilter.GaussianBlur(0.6))
    im = Image.blend(im, ImageChops.overlay(im, Image.merge('RGB', (grain,) * 3)), 0.5)
    d = ImageDraw.Draw(im)
    font = ImageFont.load_default(size=18)
    tw = d.textlength(stamp, font=font)
    for dx, dy, col in ((1, 1, (30, 12, 0)), (0, 0, (255, 158, 64))):
        d.text((W - tw - 22 + dx, H - 38 + dy), stamp, font=font, fill=col)
    im.save(jpg, quality=80, optimize=False, progressive=True)


# ---------- casos ----------

def jobs_of(case):
    intro = (case.get('intro') or {}).get('scene')
    if intro:
        yield 'cena', intro, None
    for d in case.get('dossier', []):
        ph = d.get('photo') or ({'scene': d['scene']} if d.get('scene') else None)
        if ph and (ph.get('scene') or intro):
            yield d['id'], ph.get('scene') or intro, ph.get('focus')


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    force = '--force' in sys.argv
    index_path = os.path.join(OUT, 'index.json')
    os.makedirs(OUT, exist_ok=True)
    index = json.load(open(index_path)) if os.path.exists(index_path) else {}
    files = [os.path.join(ROOT, 'cases', f'{a}.json') for a in args] or sorted(glob.glob(os.path.join(ROOT, 'cases', '*.json')))
    ready = os.path.exists(BODY)
    done = 0
    for f in files:
        if f.endswith('index.json'):
            continue
        case = json.load(open(f))
        seen = index.setdefault(case['id'], {})
        wanted = set()
        for i, (name, scene, focus) in enumerate(jobs_of(case)):
            wanted.add(name)
            # ids não mudam a imagem: ficam fora da comparação
            items = scene.get('items', [])
            plain = {**scene, 'items': [{k: v for k, v in it.items() if k != 'id'} for it in items]}
            target = next((n for n, it in enumerate(items) if focus and it.get('id') == focus), None)
            h = hashlib.sha1(json.dumps([VERSION, SIZE, plain, target], sort_keys=True).encode()).hexdigest()[:10]
            jpg = os.path.join(OUT, case['id'], f'{name}.jpg')
            if not force and seen.get(name) == h and os.path.exists(jpg):
                continue
            if not ready:
                simulate_body()
                ready = True
            os.makedirs(os.path.dirname(jpg), exist_ok=True)
            tmp = f'/tmp/mysteries-{os.getpid()}.png'
            build(scene, focus, f"{case['id']}{name}", tmp)
            finish(tmp, jpg, f'REGISTRO PERICIAL  {i + 1:02d}', name)
            os.remove(tmp)
            seen[name] = h
            done += 1
            print(f"[foto] {case['id']}/{name}", flush=True)
            json.dump(index, open(index_path, 'w'), indent=1, sort_keys=True)
        for old in [k for k in seen if k not in wanted]:
            del seen[old]
    json.dump(index, open(index_path, 'w'), indent=1, sort_keys=True)
    print(f'[fim] {done} fotos novas')


if __name__ == '__main__':
    main()
