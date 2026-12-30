"""Independent deterministic RIR benchmark. Run with Python 3.12."""
import json
import numpy as np
import pyroomacoustics as pra

if pra.__version__ != "0.11.1":
    raise RuntimeError("Expected pyroomacoustics 0.11.1")

fs = 16000
pra.constants.set("c", 343.0)
dimensions = [8., 6., 3.]
order = 45
guard = ((order + 1) * min(dimensions) - min(dimensions)) / 343
room = pra.ShoeBox(dimensions, fs=fs, max_order=order,
                   materials=pra.Material(0.2), air_absorption=False,
                   use_rand_ism=False, ray_tracing=False)
room.set_sound_speed(343.)
room.add_source([2., 2., 1.3])
room.add_microphone([5., 3.5, 1.5])
room.compute_rir()
h = np.asarray(room.rir[0][0], dtype=float)
energy = np.cumsum(h[::-1] ** 2)[::-1]
db = 10 * np.log10(np.maximum(energy / energy[0], 1e-30))
indices = np.flatnonzero((db <= -5) & (db >= -20))
if len(indices) < 160 or indices[-1] >= fs * guard:
    raise ValueError("Insufficient complete decay interval")
slope = np.polyfit(indices / fs, db[indices], 1)[0]
print(json.dumps(dict(method="pra-0.11.1-box45-E5-20", rt60=-60 / slope,
                      endSeconds=indices[-1] / fs, guardSeconds=guard,
                      samples=len(indices)), allow_nan=False))
