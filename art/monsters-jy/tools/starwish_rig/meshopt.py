"""Pure-Python decoder for EXT_meshopt_compression (vertex codec v0, index codec v1,
EXPONENTIAL filter) + loader that returns the original fox mesh as numpy arrays.
Written because the workspace has no Blender / gltfpack / meshoptimizer package."""
import json, struct
import numpy as np

def _unzigzag8(v):
    return ((-(v & 1)) ^ (v >> 1)) & 0xFF

def _decode_bytes_group(data, pos, bits):
    out = [0] * 16
    if bits == 0:
        return out, pos
    if bits == 3:
        return list(data[pos:pos + 16]), pos + 16
    if bits == 1:  # 2-bit
        sel = data[pos:pos + 4]; ext = pos + 4
        for i in range(16):
            enc = (sel[i // 4] >> (6 - (i % 4) * 2)) & 3
            if enc == 3:
                enc = data[ext]; ext += 1
            out[i] = enc
        return out, ext
    # 4-bit
    sel = data[pos:pos + 8]; ext = pos + 8
    for i in range(16):
        enc = (sel[i // 2] >> (4 - (i % 2) * 4)) & 15
        if enc == 15:
            enc = data[ext]; ext += 1
        out[i] = enc
    return out, ext

def _decode_bytes(data, pos, size):
    header_size = (size // 16 + 3) // 4
    header = data[pos:pos + header_size]; pos += header_size
    buf = []
    for i in range(0, size, 16):
        ho = i // 16
        bits = (header[ho // 4] >> ((ho % 4) * 2)) & 3
        g, pos = _decode_bytes_group(data, pos, bits)
        buf.extend(g)
    return buf, pos

def decode_vertex_buffer(data, count, stride):
    assert data[0] & 0xF0 == 0xA0 and data[0] & 0x0F == 0, "only vertex codec v0"
    tail_size = stride
    tail_pad = max(tail_size, 32)
    last = list(data[len(data) - tail_size:])
    block = min((8192 // stride) & ~15, 256)
    out = bytearray(count * stride)
    pos = 1; off = 0
    while off < count:
        n = min(block, count - off)
        aligned = (n + 15) & ~15
        for k in range(stride):
            buf, pos = _decode_bytes(data, pos, aligned)
            p = last[k]
            for i in range(n):
                v = (_unzigzag8(buf[i]) + p) & 0xFF
                out[(off + i) * stride + k] = v
                p = v
        last = list(out[(off + n - 1) * stride:(off + n) * stride])
        off += n
    assert len(data) - pos == tail_pad, ("vertex stream size mismatch", len(data) - pos, tail_pad)
    return bytes(out)

def _vbyte(data, pos):
    r = 0; sh = 0
    while True:
        g = data[pos]; pos += 1
        r |= (g & 0x7F) << sh
        if g < 0x80:
            return r, pos
        sh += 7

def decode_index_buffer(data, count):
    assert data[0] == 0xE1
    code = 1; pos = 1 + count // 3
    aux = data[len(data) - 16:]
    ef = [[0, 0] for _ in range(16)]; vf = [0] * 16
    eo = 0; vo = 0; nxt = 0; last = 0
    out = []
    def di(pos, last):
        v, pos = _vbyte(data, pos)
        d = (v >> 1) ^ (-(v & 1))
        return (last + d) & 0xFFFFFFFF, pos
    for _ in range(0, count, 3):
        ct = data[code]; code += 1
        if ct < 0xF0:
            fe = ct >> 4
            a, b = ef[(eo - 1 - fe) & 15]
            fec = ct & 15
            if fec < 13:
                if fec == 0:
                    c = nxt; nxt += 1
                    vf[vo] = c; vo = (vo + 1) & 15
                else:
                    c = vf[(vo - 1 - fec) & 15]
            else:
                if fec != 15:
                    c = last + (fec - (fec ^ 3))
                else:
                    c, pos = di(pos, last)
                last = c
                vf[vo] = c; vo = (vo + 1) & 15
            out += [a, b, c]
            ef[eo] = [c, b]; eo = (eo + 1) & 15
            ef[eo] = [a, c]; eo = (eo + 1) & 15
        else:
            if ct < 0xFE:
                ca = aux[ct & 15]; feb = ca >> 4; fec = ca & 15
                a = nxt; nxt += 1
                if feb == 0: b = nxt; nxt += 1
                else: b = vf[(vo - feb) & 15]
                if fec == 0: c = nxt; nxt += 1
                else: c = vf[(vo - fec) & 15]
                pa, pb, pc = True, feb == 0, fec == 0
            else:
                ca = data[pos]; pos += 1
                if ca == 0: nxt = 0
                fea = 0 if ct == 0xFE else 15
                feb = ca >> 4; fec = ca & 15
                a = 0
                if fea == 0: a = nxt; nxt += 1
                if feb == 0: b = nxt; nxt += 1
                else: b = vf[(vo - feb) & 15]
                if fec == 0: c = nxt; nxt += 1
                else: c = vf[(vo - fec) & 15]
                if fea == 15: a, pos = di(pos, last); last = a
                if feb == 15: b, pos = di(pos, last); last = b
                if fec == 15: c, pos = di(pos, last); last = c
                pa, pb, pc = True, feb in (0, 15), fec in (0, 15)
            out += [a, b, c]
            # push vertex fifo (a always, b/c conditionally) in order
            vf[vo] = a; vo = (vo + 1) & 15
            vf[vo] = b; vo = (vo + (1 if pb else 0)) & 15
            vf[vo] = c; vo = (vo + (1 if pc else 0)) & 15
            ef[eo] = [b, a]; eo = (eo + 1) & 15
            ef[eo] = [c, b]; eo = (eo + 1) & 15
            ef[eo] = [a, c]; eo = (eo + 1) & 15
    assert pos == len(data) - 16, ("index stream size mismatch", pos, len(data) - 16)
    return np.array(out, dtype=np.uint32)

def exp_filter(raw, comps):
    v = np.frombuffer(raw, dtype=np.int32).reshape(-1, comps)
    e = v >> 24
    m = (v << 8) >> 8
    return np.ldexp(m.astype(np.float64), e).astype(np.float32)

def read_glb(path):
    b = open(path, 'rb').read()
    jl = struct.unpack('<I', b[12:16])[0]
    j = json.loads(b[20:20 + jl])
    o = 20 + jl
    bl = struct.unpack('<I', b[o:o + 4])[0]
    bin0 = b[o + 8:o + 8 + bl]
    return j, bin0

def load_fox(path):
    j, bin0 = read_glb(path)
    def view(i):
        v = j['bufferViews'][i]
        e = v['extensions']['EXT_meshopt_compression']
        src = bin0[e['byteOffset']:e['byteOffset'] + e['byteLength']]
        if e['mode'] == 'ATTRIBUTES':
            return decode_vertex_buffer(src, e['count'], e['byteStride']), e
        return decode_index_buffer(src, e['count']), e
    praw, _ = view(3)
    pos = exp_filter(praw, 3)
    nraw, _ = view(4)
    nrm = np.frombuffer(nraw, dtype=np.int8).reshape(-1, 4)[:, :3].astype(np.float32) / 127.0
    uraw, _ = view(5)
    uv = exp_filter(uraw, 2)
    idx, _ = view(6)
    images = []
    for im in j['images']:
        bv = j['bufferViews'][im['bufferView']]
        images.append((im['name'], im['mimeType'], bin0[bv['byteOffset']:bv['byteOffset'] + bv['byteLength']]))
    return dict(pos=pos, nrm=nrm, uv=uv, idx=idx, images=images, json=j)

if __name__ == '__main__':
    import sys
    f = load_fox(sys.argv[1])
    p, i = f['pos'], f['idx']
    print('verts', len(p), 'tris', len(i) // 3, 'max idx', i.max())
    print('pos min', p.min(0), 'max', p.max(0))
    print('uv min', f['uv'].min(0), 'max', f['uv'].max(0))
    n = f['nrm']; print('normal len mean', np.linalg.norm(n, axis=1).mean())
    t = p[i.reshape(-1, 3)]
    fn = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
    vn = n[i.reshape(-1, 3)].mean(1)
    print('face/vertex normal agreement', (np.sum(fn * vn, 1) > 0).mean())
    print('mean edge', np.linalg.norm(t[:, 1] - t[:, 0], axis=1).mean())
