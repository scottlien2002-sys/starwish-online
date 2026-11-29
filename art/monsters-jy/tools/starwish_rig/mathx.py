"""Quaternion / frame helpers. Quaternions are (x, y, z, w) like glTF."""
import numpy as np

def qmul(a, b):
    ax, ay, az, aw = a; bx, by, bz, bw = b
    return np.array([aw*bx + ax*bw + ay*bz - az*by, aw*by - ax*bz + ay*bw + az*bx,
                     aw*bz + ax*by - ay*bx + az*bw, aw*bw - ax*bx - ay*by - az*bz])

def qaxis(axis, ang):
    axis = np.asarray(axis, float); axis = axis / np.linalg.norm(axis); s = np.sin(ang / 2)
    return np.array([axis[0]*s, axis[1]*s, axis[2]*s, np.cos(ang / 2)])

def q2m(q):
    x, y, z, w = q / np.linalg.norm(q)
    return np.array([[1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)],
                     [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)],
                     [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]])

def m2q(m):
    t = np.trace(m)
    if t > 0:
        s = np.sqrt(t + 1.0) * 2; q = [(m[2,1]-m[1,2])/s, (m[0,2]-m[2,0])/s, (m[1,0]-m[0,1])/s, 0.25*s]
    elif m[0,0] > m[1,1] and m[0,0] > m[2,2]:
        s = np.sqrt(1.0 + m[0,0] - m[1,1] - m[2,2]) * 2; q = [0.25*s, (m[0,1]+m[1,0])/s, (m[0,2]+m[2,0])/s, (m[2,1]-m[1,2])/s]
    elif m[1,1] > m[2,2]:
        s = np.sqrt(1.0 + m[1,1] - m[0,0] - m[2,2]) * 2; q = [(m[0,1]+m[1,0])/s, 0.25*s, (m[1,2]+m[2,1])/s, (m[0,2]-m[2,0])/s]
    else:
        s = np.sqrt(1.0 + m[2,2] - m[0,0] - m[1,1]) * 2; q = [(m[0,2]+m[2,0])/s, (m[1,2]+m[2,1])/s, 0.25*s, (m[1,0]-m[0,1])/s]
    q = np.array(q); q /= np.linalg.norm(q)
    return q if q[3] >= 0 else -q

def rot(axis, ang):
    return q2m(qaxis(axis, ang))

def frame_from_y(y, xref=(1, 0, 0)):
    """3x3 frame whose +Y is `y` and +X is as close as possible to xref (Blender-style bone axes)."""
    y = np.asarray(y, float); y = y / np.linalg.norm(y)
    x = np.asarray(xref, float) - np.dot(xref, y) * y
    if np.linalg.norm(x) < 1e-6: x = np.array([0, 0, 1.0]) - y[2] * y
    x /= np.linalg.norm(x)
    return np.c_[x, y, np.cross(x, y)]

def ss(x):
    """smoothstep on [0,1]"""
    x = np.clip(x, 0, 1); return x * x * (3 - 2 * x)

def seg(t, a, b):
    return ss((t - a) / (b - a))

def damp(t, a, freq=9.0, decay=7.0):
    if t < a: return 1.0
    u = t - a; return np.exp(-decay * u) * np.cos(freq * u)
