import datetime
import decimal
import json
import math
import sys


def dec(v):
    if isinstance(v, list):
        return [dec(x) for x in v]
    if isinstance(v, dict):
        return datetime.date.fromisoformat(v['d'])
    return v


def enc(v):
    if isinstance(v, datetime.date):
        return {'d': v.strftime('%Y-%m-%d'), 't': (v.hour * 60 + v.minute) / 1440 if isinstance(v, datetime.datetime) else 0}
    if isinstance(v, float) and not math.isfinite(v):
        return {'error': str(v)}
    if isinstance(v, (complex, decimal.Decimal, tuple, datetime.timedelta)):
        return {'error': 'unexpected type ' + type(v).__name__}
    return v


out = []
for job in json.load(sys.stdin):
    ns, res = {}, []
    try:
        exec(compile(job['code'], '<generated>', 'exec'), ns)
    except Exception as e:
        out.append([{'error': 'SYNTAX %r' % e}] * len(job['calls']))
        continue
    for args in job['calls']:
        try:
            res.append(enc(ns['calculate'](*[dec(a) for a in args])))
        except Exception as e:
            res.append({'error': '%s: %s' % (type(e).__name__, e)})
    out.append(res)
print(json.dumps(out))
