import json, glob, math
import numpy as np
from sklearn.ensemble import GradientBoostingRegressor
from sklearn.linear_model import Ridge
from sklearn.preprocessing import StandardScaler
from sklearn.metrics import mean_squared_error, mean_absolute_error

D = "/workspace/rootzone/data"
files = sorted([f for f in glob.glob(D + "/*.json") if "sites" not in f and "model" not in f and "metrics" not in f])
sites = [json.load(open(f)) for f in files]
print("sites", len(sites))

NAMES = ["sm0", "sm1", "p_today", "et0_today", "temp_today", "p_cum", "et0_cum", "temp_mean",
         "sm_grad", "days_since_rain", "doy_sin", "doy_cos", "lat30", "horizon"]
H = 7


def series(site):
    d = site["daily"]
    return (d["time"], d["soil_moisture_0_to_7cm_mean"], d["soil_moisture_7_to_28cm_mean"],
            d["precipitation_sum"], d["et0_fao_evapotranspiration"], d["temperature_2m_mean"])


def make_rows(site):
    t, sm0, sm1, p, et, tp = series(site)
    lat = site["lat"] / 30.0
    rows = []
    for i in range(30, len(t) - H):
        if None in (sm0[i], sm1[i], p[i], et[i], tp[i]):
            continue
        dsr = 30
        for k in range(i, i - 30, -1):
            if p[k] is not None and p[k] >= 2.0:
                dsr = i - k
                break
        doy = int(t[i][5:7]) * 30 + int(t[i][8:10])
        ang = 2 * math.pi * doy / 365.0
        for h in range(1, H + 1):
            win_p = p[i + 1:i + h + 1]
            win_e = et[i + 1:i + h + 1]
            win_t = tp[i + 1:i + h + 1]
            if any(v is None for v in win_p + win_e + win_t):
                continue
            if sm0[i + h] is None:
                continue
            x = [sm0[i], sm1[i], p[i], et[i], tp[i], sum(win_p), sum(win_e),
                 sum(win_t) / h, sm0[i] - sm1[i], dsr, math.sin(ang), math.cos(ang), lat, h]
            rows.append((x, sm0[i + h], sm1[i + h]))
    return rows


import time
t0=time.time()
allrows = [(s["name"], make_rows(s)) for s in sites]
print("rows built in", round(time.time()-t0,1), "s")
print("rows per site", [len(r) for _, r in allrows][:4])

tr_rows = [r for n, rows in allrows[:10] for r in rows][::2]
Xtr = np.array([r[0] for r in tr_rows], dtype=float)
y0tr = np.array([r[1] for r in tr_rows])
y1tr = np.array([r[2] for r in tr_rows])
Xte = np.array([r[0] for n, rows in allrows[10:] for r in rows], dtype=float)
y0te = np.array([r[1] for n, rows in allrows[10:] for r in rows])
y1te = np.array([r[2] for n, rows in allrows[10:] for r in rows])
print("train rows", len(Xtr), "test rows", len(Xte))

models = {}
for tag, ytr in (("sm0", y0tr), ("sm1", y1tr)):
    t1=time.time()
    gb = GradientBoostingRegressor(n_estimators=120, max_depth=3, learning_rate=0.12, random_state=5)
    gb.fit(Xtr, ytr)
    print(tag, "fit in", round(time.time()-t1,1), "s")
    models[tag] = gb


def export(gb):
    trees = []
    for est in gb.estimators_[:, 0]:
        t = est.tree_
        trees.append({"f": t.feature.tolist(), "th": [round(float(v), 6) for v in t.threshold.tolist()],
                      "l": t.children_left.tolist(), "r": t.children_right.tolist(),
                      "v": [round(float(v), 8) for v in t.value.ravel().tolist()]})
    return {"trees": trees, "init": float(gb.init_.constant_[0]), "lr": float(gb.learning_rate)}


def predict_exported(ex, X):
    out = np.full(len(X), ex["init"])
    for t in ex["trees"]:
        for i in range(len(X)):
            node = 0
            while t["l"][node] != -1:
                node = t["l"][node] if X[i, t["f"][node]] <= t["th"][node] else t["r"][node]
            out[i] += ex["lr"] * t["v"][node]
    return out


exported = {tag: export(gb) for tag, gb in models.items()}
rng = np.random.default_rng(0)
samp = rng.choice(len(Xte), size=250, replace=False)
print("parity sm0", float(np.max(np.abs(predict_exported(exported["sm0"], Xte[samp]) - models["sm0"].predict(Xte[samp])))))
print("parity sm1", float(np.max(np.abs(predict_exported(exported["sm1"], Xte[samp]) - models["sm1"].predict(Xte[samp])))))
p0 = models["sm0"].predict(Xte)
p1 = models["sm1"].predict(Xte)

sc = StandardScaler().fit(Xtr)
ridge = Ridge(alpha=1.0).fit(sc.transform(Xtr), y0tr)
p_ridge = ridge.predict(sc.transform(Xte))
bucket = np.clip(Xte[:, 0] + (Xte[:, 5] - 0.9 * Xte[:, 6]) / 200.0, 0.03, 0.50)


def m(y, p):
    return {"rmse": round(float(np.sqrt(mean_squared_error(y, p))), 5),
            "mae": round(float(mean_absolute_error(y, p)), 5)}


per_h = {}
for h in range(1, H + 1):
    sel = Xte[:, 13] == h
    per_h[h] = {"model": m(y0te[sel], p0[sel]), "persistence": m(y0te[sel], Xte[sel, 0]),
                "fao56": m(y0te[sel], bucket[sel]), "ridge": m(y0te[sel], p_ridge[sel]),
                "n": int(sel.sum())}
    print("h", h, per_h[h]["model"], "persist", per_h[h]["persistence"]["rmse"], "ridge", per_h[h]["ridge"]["rmse"])

metrics = {
    "one_day": {"model": per_h[1]["model"], "persistence": per_h[1]["persistence"],
                "fao56": per_h[1]["fao56"], "ridge": per_h[1]["ridge"]},
    "by_horizon": {str(h): per_h[h] for h in per_h},
    "deep_one_day": {"model": m(y1te[Xte[:, 13] == 1], p1[Xte[:, 13] == 1]),
                     "persistence": m(y1te[Xte[:, 13] == 1], Xte[Xte[:, 13] == 1, 1])},
    "n_train": int(len(Xtr)), "n_test": int(len(Xte)),
    "train_sites": [n for n, _ in allrows[:10]], "test_sites": [n for n, _ in allrows[10:]],
}
json.dump(metrics, open(D + "/metrics.json", "w"), indent=1)

out = {"features": NAMES, "horizon_max": H, "sm0": exported["sm0"], "sm1": exported["sm1"],
       "metrics": metrics,
       "sites": [{"name": s["name"], "lat": s["lat"], "lon": s["lon"],
                  "last30": {"time": s["daily"]["time"][-30:],
                             "p": s["daily"]["precipitation_sum"][-30:],
                             "et0": s["daily"]["et0_fao_evapotranspiration"][-30:],
                             "temp": s["daily"]["temperature_2m_mean"][-30:],
                             "sm0": s["daily"]["soil_moisture_0_to_7cm_mean"][-30:],
                             "sm1": s["daily"]["soil_moisture_7_to_28cm_mean"][-30:]}}
                 for s in sites]}
json.dump(out, open(D + "/model.json", "w"))
print("model.json bytes", len(json.dumps(out)))
