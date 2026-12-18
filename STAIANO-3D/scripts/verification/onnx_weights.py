"""Pesi di un modello ONNX senza il pacchetto `onnx`: {nome: array} e nodi (op, ingressi)."""
import numpy as np


def varint(b, i):
    n = s = 0
    while True:
        n |= (b[i] & 127) << s
        s += 7
        i += 1
        if b[i - 1] < 128:
            return n, i


def fields(b):
    i = 0
    while i < len(b):
        key, i = varint(b, i)
        kind = key & 7
        if kind == 0:
            value, i = varint(b, i)
        elif kind == 2:
            size, i = varint(b, i)
            value, i = b[i : i + size], i + size
        else:
            size = 8 if kind == 1 else 4
            value, i = b[i : i + size], i + size
        yield key >> 3, value


def read(path):
    graph = next(v for k, v in fields(open(path, "rb").read()) if k == 7)
    weights, nodes = {}, []
    for k, v in fields(graph):
        if k == 5:
            dims, name, raw, kind = [], "", b"", 1
            for f, x in fields(v):
                if f == 1:
                    if isinstance(x, int):
                        dims.append(x)
                    else:
                        at = 0
                        while at < len(x):
                            d, at = varint(x, at)
                            dims.append(d)
                elif f == 2:
                    kind = x
                elif f == 8:
                    name = x.decode()
                elif f in (4, 9):
                    raw = x
            if kind == 1:
                weights[name] = np.frombuffer(raw, "<f4").reshape(dims).copy()
        elif k == 1:
            node = list(fields(v))
            nodes.append((next(x for f, x in node if f == 4).decode(), [x.decode() for f, x in node if f == 1]))
    return weights, nodes
