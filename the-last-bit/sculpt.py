"""Sculpts every character in code: distance fields -> mesh -> occlusion + skin weights -> models.js"""
import numpy as np, base64, json, sys
from skimage.measure import marching_cubes
from scipy.ndimage import map_coordinates, zoom
import fast_simplification as fs
A = lambda *v: np.array(v, np.float32)
rng = np.random.default_rng(4)
NG = rng.random((64, 64, 64), np.float32)
def noise(P, s):
    q = (P * s) % 64
    return map_coordinates(NG, [q[..., 0].ravel(), q[..., 1].ravel(), q[..., 2].ravel()], order=1, mode='grid-wrap').reshape(q.shape[:-1])
def fbm(P, s, o=3): return sum(noise(P + i * 7.3, s * 2.03 ** i) * .5 ** i for i in range(o)) / sum(.5 ** i for i in range(o)) - .5

class Clay:
    def __init__(s, lo, hi, h):
        s.lo, s.h = A(*lo), h; s.n = np.ceil((A(*hi) - s.lo) / h).astype(int) + 1
        s.d = np.full(s.n, 9., np.float32); s.m = np.zeros(s.n, np.uint8)
    def sub(s, lo, hi):
        a = np.clip(np.floor((lo - s.lo) / s.h).astype(int), 0, s.n - 1); b = np.clip(np.ceil((hi - s.lo) / s.h).astype(int) + 1, a + 1, s.n)
        sl = tuple(slice(i, j) for i, j in zip(a, b)); g = np.stack(np.meshgrid(*[s.lo[i] + s.h * np.arange(a[i], b[i], dtype=np.float32) for i in range(3)], indexing='ij'), -1)
        return sl, g
    def put(s, f, lo, hi, k=.02, mat=0, cut=False):
        pad = k + 3 * s.h; sl, P = s.sub(lo - pad, hi + pad); d = f(P).astype(np.float32); o = s.d[sl]
        if cut:
            hh = np.clip(.5 - .5 * (o + d) / k, 0, 1); r = o * (1 - hh) - d * hh + k * hh * (1 - hh); s.m[sl] = np.where((-d > o - .3 * k) & (mat > 0), mat, s.m[sl])
        else:
            hh = np.clip(.5 + .5 * (o - d) / k, 0, 1); r = o * (1 - hh) + d * hh - k * hh * (1 - hh); s.m[sl] = np.where(d < o, mat, s.m[sl])
        s.d[sl] = r; return s
    def cone(s, a, b, r1, r2, k=.02, mat=0, cut=False):
        a, b = A(*a), A(*b); ba = b - a; L = max(float(ba @ ba), 1e-9)
        def f(P): t = np.clip(((P - a) @ ba) / L, 0, 1); return np.linalg.norm(P - a - t[..., None] * ba, axis=-1) - (r1 + (r2 - r1) * t)
        R = max(r1, r2); return s.put(f, np.minimum(a, b) - R, np.maximum(a, b) + R, k, mat, cut)
    def tube(s, pts, rs, k=.02, mat=0, n=6, cut=False):
        P = np.array(pts, np.float32); t = np.linspace(0, len(P) - 1, (len(P) - 1) * n + 1); Q = catmull(P, t); R = np.interp(t, np.arange(len(P)), rs)
        for i in range(len(Q) - 1): s.cone(Q[i], Q[i + 1], R[i], R[i + 1], k if i == 0 or cut else min(k, .4 * R[i] + 1e-4), mat, cut)
        return s
    def ell(s, c, r, k=.02, mat=0, rot=None, cut=False, shell=0, clip=None):
        c, r = A(*c), A(*r); M = np.eye(3, dtype=np.float32) if rot is None else euler(*rot)
        def f(P):
            q = (P - c) @ M; k0 = np.linalg.norm(q / r, axis=-1); k1 = np.linalg.norm(q / (r * r), axis=-1); d = k0 * (k0 - 1) / np.maximum(k1, 1e-6)
            d = np.where(k0 < .05, -r.min(), d)
            if shell: d = np.abs(d) - shell
            if clip is not None: d = smax(d, clip(P, q), .4 * (shell or .01))
            return d
        R = r.max() + shell; return s.put(f, c - R, c + R, k, mat, cut)
    def box(s, c, b, rd=.01, k=.02, mat=0, rot=None, cut=False, taper=0):
        c, b = A(*c), A(*b); M = np.eye(3, dtype=np.float32) if rot is None else euler(*rot)
        def f(P):
            q = (P - c) @ M; w = 1 + taper * q[..., 1] / b[1]; q = np.stack([q[..., 0] / w, q[..., 1], q[..., 2]], -1)
            e = np.abs(q) - b + rd; return np.linalg.norm(np.maximum(e, 0), axis=-1) + np.minimum(e.max(-1), 0) - rd
        R = np.linalg.norm(b) * (1 + abs(taper)); return s.put(f, c - R, c + R, k, mat, cut)
    def rough(s, amp, sc, mask=None):
        sl, P = s.sub(s.lo, s.lo + s.h * s.n); near = np.abs(s.d) < amp * 2 + 3 * s.h
        if mask is not None: near &= np.isin(s.m, mask)
        s.d[near] += fbm(P[near], sc) * amp * 2; return s
    def at(s, P, a=None): return map_coordinates(s.d if a is None else a, ((P - s.lo) / s.h).T, order=1 if a is None else 0, mode='nearest')
    def mesh(s, tris):
        s.d[0], s.d[-1], s.d[:, 0], s.d[:, -1], s.d[:, :, 0], s.d[:, :, -1] = [np.maximum(x, s.h) for x in (s.d[0], s.d[-1], s.d[:, 0], s.d[:, -1], s.d[:, :, 0], s.d[:, :, -1])]
        v, f, _, _ = marching_cubes(s.d, 0.); v = v.astype(np.float32); f = f.astype(np.int32)
        if len(f) > tris: v, f = fs.simplify(v, f, 1 - tris / len(f), agg=5)
        v = v * s.h + s.lo; e = s.h * 1.2; n = np.stack([s.at(v + e * u) - s.at(v - e * u) for u in np.eye(3, dtype=np.float32)], -1); n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-9
        fn = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
        if (np.einsum('ij,ij->i', fn, n[f[:, 0]]) > 0).mean() < .5: f = f[:, ::-1]
        ao = np.ones(len(v)); S = max(s.h * 26, 1e-3); dirs = rng.normal(size=(14, 3)).astype(np.float32)
        occ = np.zeros(len(v))
        for u in dirs:
            u = n * 1.1 + u / np.linalg.norm(u); u /= np.linalg.norm(u, axis=1, keepdims=True); o = np.ones(len(v))
            for t in (.12, .3, .6, 1.): o = np.minimum(o, np.clip(.5 + s.at(v + n * s.h * 1.5 + u * t * S) / (t * S * .45), 0, 1))
            occ += o
        return dict(v=v, f=f, n=n, ao=np.clip(occ / len(dirs), 0, 1), m=s.at(v, s.m).astype(np.uint8))
def catmull(P, t):
    i = np.clip(t.astype(int), 0, len(P) - 2); u = (t - i)[:, None]; g = lambda j: P[np.clip(j, 0, len(P) - 1)]
    a, b, c, d = g(i - 1), g(i), g(i + 1), g(i + 2); return (.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u ** 2 + (3 * b - a - 3 * c + d) * u ** 3)).astype(np.float32)
def smax(a, b, k): h = np.clip(.5 - .5 * (b - a) / k, 0, 1); return b * (1 - h) + a * h + k * h * (1 - h)
def euler(x, y, z):
    cx, sx, cy, sy, cz, sz = np.cos(x), np.sin(x), np.cos(y), np.sin(y), np.cos(z), np.sin(z)
    return (np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]]) @ np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]) @ np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]])).astype(np.float32)
def skin(v, segs, p=5.):
    D = []
    for a, b, r in segs.values(): a, b = A(*a), A(*b); ba = b - a; t = np.clip(((v - a) @ ba) / max(float(ba @ ba), 1e-9), 0, 1); D.append(np.maximum(np.linalg.norm(v - a - t[:, None] * ba, axis=1) - r * .55, .02))
    W = (1 / np.array(D).T) ** p; ix = np.argsort(-W, 1)[:, :4]
    if ix.shape[1] < 4: ix = np.pad(ix, ((0, 0), (0, 4 - ix.shape[1])), mode='edge')
    w = np.take_along_axis(W, ix, 1); 
    if len(segs) < 4: w[:, len(segs):] = 0
    return ix, w / w.sum(1, keepdims=True)
OUT, BLOB = {}, []
def emit(name, M, bones, segs=None, fur=None):
    v, f, n = M['v'], M['f'], M['n']; lo, hi = v.min(0), v.max(0); off = sum(map(len, BLOB)); N = len(v)
    if segs: ix, w = skin(v, segs); names = [bones.index(b) for b in segs]; ix = np.array(names)[ix]
    else: ix = np.tile([bones[0], 0, 0, 0], (N, 1)); w = np.tile([1., 0, 0, 0], (N, 1))
    wq = np.round(w * 255).astype(int); wq[:, 0] += 255 - wq.sum(1); fr = np.zeros(N) if fur is None else np.clip(fur(v, n, M), 0, 1)
    parts = [np.round((v - lo) / (hi - lo) * 65535).astype('<u2').tobytes(), np.c_[np.round(n * 127).astype('i1').view('u1'), np.round(M['ao'] * 255).astype('u1')].tobytes(), np.c_[M['m'], np.round(fr * 255).astype('u1')].astype('u1').tobytes(), ix.astype('u1').tobytes(), np.clip(wq, 0, 255).astype('u1').tobytes(), f.astype('<u4').tobytes()]
    b = b''.join(p + b'\0' * (-len(p) % 4) for p in parts); BLOB.append(b); OUT[name] = dict(o=off, n=N, t=len(f), lo=lo.tolist(), hi=hi.tolist()); print(f'{name:10s} {N:6d} verts {len(f):6d} tris', flush=True)

# ------------------------------------------------------------------ Zero, the stag beast (metres, faces +z)
J = dict(hips=(0, 4.3, -.5), spine=(0, 5.2, -.45), chest=(0, 6.2, -.1), neck=(0, 7.35, .75), head=(0, 7.75, 1.75), jaw=(0, 7.62, 1.85))
for s, x in (('L', 1), ('R', -1)):
    J.update({'arm' + s: (x * 1.45, 7.0, .15), 'fore' + s: (x * 2.55, 4.95, -.45), 'hand' + s: (x * 3.0, 2.75, .35), 'leg' + s: (x * .72, 4.2, -.4), 'shin' + s: (x * 1.15, 2.55, .55), 'foot' + s: (x * 1.1, 1.05, -.65), 'toe' + s: (x * 1.15, .22, .0)})
    for i in range(4): bx = x * (2.62 + i * .24); J[f'f{i}{s}'] = (bx, 1.98 - abs(i - 1.6) * -.03, .72 + .0 * i); J[f'g{i}{s}'] = (bx + x * (i - 1.4) * .07, 1.28, .86)
    J['t0' + s] = (x * 2.62, 2.42, .62); J['t1' + s] = (x * 2.36, 1.95, 1.0)
BB = list(J)
def body():
    c = Clay((-3.7, -.1, -2.1), (3.7, 8.6, 2.4), .042)
    c.cone((0, 4.2, -.5), (0, 5.3, -.5), .62, .42, .2).ell((0, 4.25, -.45), (.85, .5, .55), .2)
    # rib cage: a shell, open at the front, with bare ribs across the hole
    c.ell((0, 6.35, -.1), (1.32, 1.4, 1.12), .25).ell((0, 7.05, -.25), (1.5, .75, .85), .3)
    c.ell((0, 6.02, .58), (.90, 1.16, 1.02), .10, cut=True)
    for i in range(7):
        y = 6.95 - i * .285; w = 1.04 - .035 * (i - 2) ** 2 * .6; zf = 1.02 - .055 * (i - 1.5) ** 2
        for x in (-1, 1):
            e = [.07, .09, .13, .24, .38, .52, .66][i]; j = rng.uniform(-.035, .035)
            c.tube([(x * w * .94, y + .42, -.2), (x * w * 1.06, y + .22 + j, .40), (x * w * .80, y - .10, zf * .90), (x * e, y - .40 + j, zf + .07)], [.095, .075, .066, .040 if i < 3 else .012], .04, 1, 6)
    c.tube([(0, 7.0, .95), (0, 6.6, 1.13), (0, 6.12, 1.12), (.02, 5.86, 1.05)], [.12, .085, .075, .02], .05, 1)
    # neck and hump
    c.tube([(0, 6.9, -.1), (0, 7.45, .6), (0, 7.72, 1.45)], [.85, .62, .40], .3); c.ell((0, 7.3, -.45), (1.05, .7, .7), .35)
    for i in range(9): t = i / 8; c.cone((0, 7.95 - 3.6 * t, -.75 - .55 * np.sin(t * 2.6)), (0, 8.25 - 3.75 * t, -1.15 - .55 * np.sin(t * 2.6)), .10, .02, .08, 1)
    for x in (-1, 1):
        s = 'L' if x > 0 else 'R'; a, e, h = [np.array(J[k + s]) for k in ('arm', 'fore', 'hand')]; l, k_, f, t = [np.array(J[k + s]) for k in ('leg', 'shin', 'foot', 'toe')]
        c.cone((x * .6, 7.05, .2), a, .5, .55, .3).ell(a + [x * .12, -.1, 0], (.62, .74, .62), .25)
        c.cone(a, e, .40, .27, .2).ell((a + e) / 2 + [0, .1, .2], (.30, .72, .30), .15, rot=(.25, 0, x * .5)).ell((a + e) / 2 + [0, .2, -.22], (.28, .8, .28), .15, rot=(.25, 0, x * .5))
        c.cone(e, h, .27, .17, .12).ell(e * .72 + h * .28 + [x * .06, 0, .02], (.32, .72, .33), .15, rot=(-.33, 0, x * .2)).cone(e, e + [x * .12, .16, -.42], .16, .04, .1, 1)
        for u in (-1, 1): c.cone(e * .6 + h * .4 + [u * .09, 0, .1], h + [u * .1, .1, .02], .05, .045, .05)
        c.cone(l, k_, .52, .27, .25).ell((l + k_) / 2 + [x * .08, .15, .12], (.42, .85, .46), .2, rot=(-.55, 0, x * .2))
        c.cone(k_, f, .25, .13, .12).ell(k_ * .7 + f * .3 + [0, 0, -.12], (.23, .55, .28), .12, rot=(.65, 0, 0)).ell(k_ + [0, 0, .08], (.25, .27, .2), .1)
        c.cone(f, t, .14, .19, .1).cone(f, f + [0, .1, -.3], .1, .03, .08)
        for u in (-1, 1): c.tube([t + [u * .1, .06, .05], t + [u * .2, .1, .45], t + [u * .23, -.12, .92]], [.17, .16, .03], .06, 2)
        # palm
        c.ell(h + [x * -.02, -.38, .2], (.40, .5, .17), .12, rot=(-.4, 0, 0))
        for i in range(4):
            p, q = np.array(J[f'f{i}{s}']), np.array(J[f'g{i}{s}']); z = q + [x * (i - 1.4) * .02, -.5, .02]; w = 1.05 - .1 * abs(i - 1.3)
            c.cone(h + [(p - h)[0] * .4, -.15, .1], p, .09, .115 * w, .06).cone(p, q, .10 * w, .085 * w, .05).ell(p, (.13 * w, .13 * w, .13 * w), .05).ell(q, (.108 * w, .108 * w, .108 * w), .04).cone(q, z, .085 * w, .07 * w, .04)
            c.tube([z + [0, .06, .01], z + [0, -.26, .09], z + [0, -.62, -.04]], [.088 * w, .062 * w, .006], .03, 2)
        p, q = np.array(J['t0' + s]), np.array(J['t1' + s]); z = q + [-x * .04, -.32, .14]
        c.cone(p, q, .13, .10, .08).cone(q, z, .10, .075, .04).tube([z + [0, .05, 0], z + [0, -.25, .08], z + [0, -.5, -.02]], [.085, .055, .006], .03, 2)
    c.rough(.035, 2.2, [0]).rough(.018, 7, [0]).rough(.008, 9, [1, 2])
    return c.mesh(74000)
def furmap(v, n, M):
    x, y, z = np.abs(v[:, 0]), v[:, 1], v[:, 2]; g = lambda e0, e1, t: np.clip((t - e0) / (e1 - e0), 0, 1)
    f = np.zeros(len(v)); f = np.maximum(f, g(5.4, 6.8, y) * (.75 + .25 * g(.2, -.6, z))); f = np.maximum(f, .75 * g(3.0, 4.6, y) * g(.3, -.5, z) * (x < 1.9))
    f = np.maximum(f, .8 * g(2.3, 3.6, y) * (x < 1.75) * g(5.4, 4.6, y)); f = np.maximum(f, .62 * g(2.9, 3.5, y) * (x > 1.8)); f = np.maximum(f, .45 * g(1.2, 1.7, y) * (x < 1.75) * g(.4, -.4, n[:, 2]))
    front = (x < 1.12) & (z > .1) & (y < 7.15) & (y > 4.75); f[front] *= g(.95, 1.12, x[front]) * .5; f[(M['m'] > 0)] = 0
    hole = np.linalg.norm((v - A(0, 6.05, .62)) / A(1.0, 1.2, 1.1), axis=1); f *= g(.95, 1.25, hole); return f * (.7 + .6 * noise(v, 1.3))
def head():
    c = Clay((-.75, -.75, -.75), (.75, .85, 2.05), .0125)
    c.ell((0, .14, .02), (.36, .33, .46), .1, 1).cone((0, .06, .35), (0, -.13, 1.58), .235, .085, .12, 1).tube([(0, .30, .35), (0, .20, .85), (0, .03, 1.35), (0, -.12, 1.66)], [.12, .085, .06, .035], .07, 1)
    for x in (-1, 1):
        c.tube([(x * .20, -.04, .55), (x * .205, -.13, .95), (x * .12, -.18, 1.5)], [.10, .085, .06], .06, 1)                          # upper jaw
        c.tube([(x * .20, -.02, .85), (x * .37, .0, .60), (x * .43, .04, .30), (x * .37, .10, .0)], [.045, .062, .055, .05], .045, 1)   # cheekbone
        c.ell((x * .245, .115, .52), (.135, .095, .20), .035, 3, cut=True, rot=(.12, x * .42, x * .42)).ell((x * .22, .09, .40), (.10, .08, .16), .02, 3, cut=True)
        c.tube([(x * .055, .175, .80), (x * .19, .235, .66), (x * .35, .36, .46), (x * .42, .40, .22)], [.045, .078, .075, .03], .04, 1)  # angry brow
        c.cone((x * .38, .38, .34), (x * .52, .50, .20), .05, .008, .04, 1)
        c.ell((x * .05, .035, 1.38), (.038, .055, .20), .02, 3, cut=True, rot=(.32, x * .12, 0)).ell((x * .30, -.035, .70), (.06, .035, .16), .03, 3, cut=True)
        for i in range(10):
            z = .55 + i * .105; w = np.interp(z, [.55, .95, 1.5], [.215, .205, .11]); L = [.10, .13, .11, .15, .12, .17, .13, .19, .34, .22][i]; y = np.interp(z, [.55, .95, 1.5], [-.10, -.19, -.215])
            c.tube([(x * w, y, z), (x * w * 1.04, y - L * .55, z + .012), (x * w * .92, y - L, z - .03)], [.040 if i != 8 else .05, .026 if i != 8 else .036, .003], .012, 1, 4)
        c.cone((x * .34, .2, -.12), (x * .60, .24, -.34), .09, .02, .06, 0)
        c.tube([(x * .1, .47, .0), (x * .15, .34, .62), (x * .05, .2, .95)], [.009] * 3, .012, 3, cut=True)
    c.tube([(0, .50, -.2), (.014, .44, .3), (-.012, .30, .75), (.0, .17, 1.15)], [.009] * 4, .01, 3, n=10, cut=True)
    c.rough(.014, 5, [1]).rough(.007, 16, [1]); return c.mesh(30000)
def jaw():
    c = Clay((-.5, -.55, -.3), (.5, .4, 1.75), .0125)
    for x in (-1, 1):
        c.tube([(x * .33, .18, -.02), (x * .33, -.12, .08), (x * .20, -.24, .70), (x * .06, -.26, 1.42)], [.05, .085, .066, .05], .05, 1)
        for i in range(8):
            z = .50 + i * .125; w = np.interp(z, [.5, 1.42], [.225, .07]); L = [.09, .12, .10, .14, .11, .15, .28, .15][i]
            c.tube([(x * w, -.22, z), (x * w * 1.05, -.20 + L * .5, z + .01), (x * w * .95, -.20 + L, z - .02)], [.036, .022, .003], .012, 1, 4)
    c.ell((0, -.27, 1.42), (.085, .05, .11), .05, 1).rough(.010, 6, [1]).rough(.006, 16, [1]); return c.mesh(12000)
def antlers():
    c = Clay((-3.1, -.1, -1.9), (3.1, 3.7, 1.5), .028)
    for x in (-1, 1):
        b = [(x * .22, .28, -.02), (x * .62, .62, -.45), (x * 1.28, 1.02, -.85), (x * 1.95, 1.75, -.80), (x * 2.15, 2.62, -.42), (x * 1.85, 3.35, .02)]; c.tube(b, [.135, .115, .105, .09, .065, .012], .05, 1, 7); c.ell((x * .22, .28, -.02), (.18, .11, .18), .05, 1)
        T = [((x * .42, .45, -.25), (x * .62, .62, .42), (x * .55, 1.18, .95), .075), ((x * .95, .82, -.68), (x * 1.18, 1.35, -.25), (x * 1.0, 2.05, .15), .075), ((x * 1.62, 1.35, -.86), (x * 1.42, 2.1, -.72), (x * 1.18, 2.85, -.35), .07),
             ((x * 1.98, 1.85, -.76), (x * 2.5, 2.2, -.82), (x * 2.85, 2.85, -.6), .062), ((x * 2.15, 2.45, -.5), (x * 1.8, 2.8, -.75), (x * 1.55, 3.4, -.7), .05), ((x * 1.35, 1.08, -.88), (x * 1.75, 1.05, -1.3), (x * 2.2, 1.35, -1.6), .05)]
        for i, (p, q, r, w) in enumerate(T):
            if x > 0 and i == 3: r = tuple(np.array(q) + [.04, .1, .0]); c.tube([p, q, r], [w, w * .75, w * .55], .05, 1); continue
            c.tube([p, q, r], [w, w * .8, .008], .05, 1, 7)
    c.rough(.016, 5).rough(.010, 15); return c.mesh(20000)

# ------------------------------------------------------------------ the knight (each piece rides one bone; origin = that joint)
H = 'hips chest head armL foreL handL armR foreR handR legL shinL footL legR shinR footR'.split()
STEEL, LEATHER, GOLD, CLOTH, DARK = 4, 5, 6, 7, 3
def k_chest():
    c = Clay((-.34, -.36, -.26), (.34, .30, .26), .0062)
    c.ell((0, .0, 0), (.175, .25, .135), .02, LEATHER)
    def cl(P, q): return np.maximum(-(P[..., 1] + .2 + .5 * P[..., 0] ** 2), P[..., 1] - .19)
    c.ell((0, 0, .005), (.205, .27, .160), .01, STEEL, shell=.007, clip=cl).ell((0, .02, .155), (.012, .16, .02), .02, STEEL)
    c.tube([(-.17, .10, .115), (0, .16, .165), (.17, .10, .115)], [.006] * 3, .004, GOLD).tube([(-.19, -.155, .075), (0, -.2, .165), (.19, -.155, .075)], [.007] * 3, .004, GOLD).tube([(-.19, -.155, -.07), (0, -.2, -.155), (.19, -.155, -.07)], [.007] * 3, .004, GOLD)
    for i in range(3): r = .155 - .008 * i; y = -.205 - i * .045; c.ell((0, y, 0), (r + .02 * i, .034, r * .80 + .014 * i), .004, STEEL if i % 2 == 0 else LEATHER)
    c.ell((0, .2, 0), (.105, .06, .1), .015, STEEL).ell((0, .245, 0), (.088, .03, .085), .01, GOLD)
    for x in (-1, 1): c.ell((x * .1, .06, .13), (.075, .085, .04), .02, STEEL); c.cone((x * .1, .2, .1), (x * .12, .12, .15), .02, .02, .005, LEATHER)
    return c.mesh(15000)
def k_collar():
    c = Clay((-.36, .02, -.28), (.36, .36, .28), .009)
    for i in range(22): a = i / 22 * 6.283; w = 1 + .1 * np.sin(i * 2.4); c.ell((.215 * np.sin(a), .20 - .035 * np.cos(a) - .05 * abs(np.sin(a)), .150 * np.cos(a) - .02), (.062 * w, .045, .06 * w), .03, CLOTH)
    return c.mesh(2600)
def k_head():
    c = Clay((-.2, -.12, -.26), (.2, .42, .24), .005)
    c.ell((0, .12, 0), (.108, .145, .128), .02, STEEL).ell((0, .05, .02), (.098, .11, .118), .02, STEEL)
    c.cone((0, .16, .10), (0, .02, .150), .045, .025, .04, STEEL)              # pointed visor
    for x in (-1, 1):
        c.box((x * .052, .125, .125), (.040, .0065, .05), .003, .003, DARK, rot=(0, x * .55, x * -.18), cut=True)
        for i in range(5): c.ell((x * (.035 + .012 * i), .06 - i * .012 + (i % 2) * .01, .135 - .008 * i), (.0045, .009, .03), .002, DARK, cut=True)
        c.tube([(x * .098, .155, .07), (x * .112, .14, .0), (x * .10, .13, -.08)], [.006] * 3, .004, GOLD); c.ell((x * .112, .11, .01), (.014, .026, .026), .006, GOLD)
        c.tube([(x * .105, .15, .0), (x * .145, .22, -.05), (x * .150, .31, -.13), (x * .12, .385, -.205)], [.020, .021, .014, .002], .012, GOLD, 8)   # swept horns
    c.tube([(0, .235, .10), (0, .28, .0), (0, .235, -.11), (0, .1, -.135)], [.006, .014, .012, .006], .008, GOLD, 8); c.tube([(0, .19, .135), (0, .12, .148), (0, .02, .172)], [.005] * 3, .003, GOLD)
    c.ell((0, -.02, -.02), (.112, .05, .118), .008, STEEL, shell=.005).ell((0, -.05, -.02), (.12, .045, .124), .006, STEEL, shell=.005); return c.mesh(13000)
def k_arm(x):
    c = Clay((-.16, -.32, -.16), (.16, .14, .16), .0052); c.cone((0, 0, 0), (0, -.27, 0), .055, .045, .02, LEATHER)
    for i in range(4):
        y = .045 - i * .045; r = .118 - i * .010
        c.ell((x * .022, y - .035, 0), (r, .085, r * .98), .003, STEEL, shell=.0055, clip=lambda P, q, y=y: np.maximum(y - .035 - P[..., 1], -(P[..., 0] * x + .055)))
        c.tube([(x * .022 + r * np.sin(a) * x, y - .034, r * .98 * np.cos(a)) for a in np.linspace(-.3, 3.45, 7)], [.0052] * 7, .003, GOLD, 4)
    c.cone((0, -.17, 0), (0, -.25, 0), .060, .055, .006, STEEL); return c.mesh(9000)
def k_fore(x):
    c = Clay((-.12, -.30, -.13), (.12, .1, .13), .005); c.cone((0, 0, 0), (0, -.24, 0), .046, .036, .02, LEATHER).ell((x * .012, 0, -.012), (.062, .056, .062), .008, STEEL).cone((0, 0, -.05), (x * .02, .03, -.105), .022, .004, .012, GOLD)
    c.cone((0, -.07, 0), (0, -.22, 0), .060, .046, .006, STEEL)
    for y, r in ((-.065, .063), (-.215, .050)): c.tube([(r * np.sin(a), y, r * np.cos(a)) for a in np.linspace(0, 6.283, 9)], [.006] * 9, .003, GOLD, 3)
    c.tube([(x * .058, -.08, 0), (x * .062, -.14, 0), (x * .048, -.2, 0)], [.006, .013, .004], .006, STEEL); return c.mesh(6000)
def k_hand(x):
    c = Clay((-.09, -.15, -.09), (.09, .06, .1), .0045); c.ell((0, -.045, 0), (.034, .05, .046), .01, LEATHER).cone((0, .02, 0), (0, -.03, 0), .052, .044, .006, STEEL)
    for i in range(4): z = -.032 + i * .021; c.tube([(x * .03, -.06, z), (x * .032, -.098, z), (-x * .012, -.108, z), (-x * .026, -.075, z)], [.0125, .0128, .012, .010], .004, STEEL, 4)
    c.tube([(-x * .01, -.03, .045), (-x * .03, -.06, .052), (-x * .034, -.088, .03)], [.014, .013, .010], .006, STEEL); return c.mesh(5000)
def k_hips():
    c = Clay((-.3, -.34, -.24), (.3, .16, .24), .0062); c.ell((0, .0, 0), (.165, .13, .125), .02, LEATHER)
    c.tube([(.172 * np.sin(a), .065, .135 * np.cos(a)) for a in np.linspace(0, 6.283, 13)], [.019] * 13, .004, LEATHER, 3).ell((0, .065, .15), (.035, .032, .014), .004, GOLD)
    for a in (-2.55, -1.95, -1.3, -.62, .62, 1.3, 1.95, 2.55):
        for i in range(3):
            r = 1 + .1 * i; p = (.178 * r * np.sin(a), .02 - i * .075, .145 * r * np.cos(a)); c.box(p, (.054, .047, .0065), .004, .003, STEEL, rot=(-.2, a, 0)); c.box((p[0] * 1.02, p[1] - .042, p[2] * 1.02), (.054, .0055, .0085), .003, .002, GOLD, rot=(-.2, a, 0))
    return c.mesh(13000)
def k_leg(x):
    c = Clay((-.13, -.5, -.14), (.13, .06, .14), .0058); c.cone((0, 0, 0), (0, -.44, 0), .085, .056, .02, LEATHER)
    c.cone((0, -.10, .008), (0, -.36, .008), .090, .068, .006, STEEL).tube([(0, -.1, .098), (0, -.24, .092), (0, -.36, .076)], [.006] * 3, .012, STEEL)
    c.tube([(.071 * np.sin(a), -.365, .008 + .071 * np.cos(a)) for a in np.linspace(0, 6.283, 9)], [.0065] * 9, .003, GOLD, 3); return c.mesh(6000)
def k_shin(x):
    c = Clay((-.13, -.46, -.14), (.13, .1, .16), .0055); c.cone((0, 0, 0), (0, -.4, 0), .052, .042, .02, LEATHER).ell((0, 0, .022), (.066, .070, .062), .008, STEEL).ell((0, 0, .078), (.02, .05, .022), .01, GOLD).ell((x * .06, 0, .02), (.016, .04, .036), .006, STEEL)
    c.cone((0, -.07, 0), (0, -.2, -.004), .062, .070, .01, STEEL).cone((0, -.2, -.004), (0, -.37, 0), .070, .052, .01, STEEL).tube([(0, -.06, .064), (0, -.2, .072), (0, -.36, .054)], [.007] * 3, .01, STEEL)
    c.tube([(.055 * np.sin(a), -.365, .055 * np.cos(a)) for a in np.linspace(0, 6.283, 9)], [.0065] * 9, .003, GOLD, 3); return c.mesh(6500)
def k_foot(x):
    c = Clay((-.1, -.13, -.12), (.1, .07, .26), .0052); c.ell((0, -.015, 0), (.052, .06, .06), .01, STEEL).ell((0, -.075, -.02), (.048, .035, .065), .01, STEEL)
    for i in range(5): z = .02 + i * .038; c.ell((0, -.072 - i * .004, z), (.055 - .005 * abs(i - 2), .045 - i * .004, .038), .002, STEEL)
    c.cone((0, -.088, .17), (0, -.09, .235), .032, .006, .015, STEEL); return c.mesh(5000)
def sword():
    c = Clay((-.19, -.30, -.045), (.19, 1.36, .045), .0052)
    def blade(P):
        y = P[..., 1]; w = np.interp(y, [.0, .06, .12, .9, 1.16, 1.33], [.040, .043, .036, .031, .024, .0]); t = .0105 * np.clip(1 - np.abs(P[..., 0]) / np.maximum(w, 1e-4), 0, 1) ** .8 - .0035 * (np.abs(P[..., 0]) < .009) * (y < .85)
        return np.maximum(np.maximum(np.abs(P[..., 0]) - w, (np.abs(P[..., 2]) - np.maximum(t, .0022)) * .7), np.maximum(-y, y - 1.33))
    c.put(blade, A(-.05, 0, -.03), A(.05, 1.34, .03), .002, 8)
    c.tube([(-.155, .035, 0), (-.08, .0, 0), (0, -.005, 0), (.08, .0, 0), (.155, .035, 0)], [.013, .012, .019, .012, .013], .006, GOLD).ell((0, 0, 0), (.028, .032, .026), .006, GOLD)
    c.cone((0, -.01, 0), (0, -.24, 0), .0145, .0145, .004, LEATHER).ell((0, -.262, 0), (.027, .027, .022), .006, GOLD); return c.mesh(9000)

if __name__ == '__main__':
    seg = {}
    ch = dict(hips='spine', spine='chest', chest='neck', neck='head'); rad = dict(hips=.6, spine=.5, chest=1.2, neck=.55)
    for a, b in ch.items(): seg[a] = (J[a], J[b], rad[a])
    for s in 'LR':
        for a, b, r in (('arm', 'fore', .45), ('fore', 'hand', .25), ('leg', 'shin', .42), ('shin', 'foot', .22), ('foot', 'toe', .16)): seg[a + s] = (J[a + s], J[b + s], r)
        h = np.array(J['hand' + s]); seg['hand' + s] = (h, h + [0, -.62, .25], .2); t = np.array(J['toe' + s]); seg['toe' + s] = (t + [0, 0, .1], t + [0, -.05, .8], .16)
        for i in range(4): seg[f'f{i}{s}'] = (J[f'f{i}{s}'], J[f'g{i}{s}'], .1); g = np.array(J[f'g{i}{s}']); seg[f'g{i}{s}'] = (g, g + [0, -1.05, 0], .08)
        seg['t0' + s] = (J['t0' + s], J['t1' + s], .1); g = np.array(J['t1' + s]); seg['t1' + s] = (g, g + [0, -.8, .1], .08)
    emit('body', body(), BB, seg, furmap)
    for n, f in (('head', head), ('jaw', jaw), ('antlers', antlers)): emit(n, f(), [0])
    for n, f in (('kchest', k_chest), ('khead', k_head), ('khips', k_hips), ('sword', sword)): emit(n, f(), [0])
    emit('kcollar', k_collar(), [0], None, lambda v, n, M: np.clip(.45 + n[:, 1] * .5 + .3, .3, 1))
    for s, x in (('L', 1), ('R', -1)):
        for n, f in (('karm', k_arm), ('kfore', k_fore), ('khand', k_hand), ('kleg', k_leg), ('kshin', k_shin), ('kfoot', k_foot)): emit(n + s, f(x), [0])
    b = b''.join(BLOB); open('models.js', 'w').write('window.MODELS=' + json.dumps(dict(parts=OUT, bones={k: [round(float(q), 4) for q in v] for k, v in J.items()}, data=base64.b64encode(b).decode()), separators=(',', ':')) + ';'); print(len(b) / 1e6, 'MB')
