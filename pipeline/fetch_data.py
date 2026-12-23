import json, os, time, urllib.request

D = "/workspace/rootzone/data"
os.makedirs(D, exist_ok=True)

SITES = [
    ("Ludhiana, Punjab", 30.90, 75.85),
    ("Karnal, Haryana", 29.69, 76.99),
    ("Meerut, Uttar Pradesh", 28.98, 77.71),
    ("Patna, Bihar", 25.59, 85.14),
    ("Kota, Rajasthan", 25.18, 75.84),
    ("Indore, Madhya Pradesh", 22.72, 75.86),
    ("Nagpur, Maharashtra", 21.15, 79.09),
    ("Pune, Maharashtra", 18.52, 73.85),
    ("Nashik, Maharashtra", 20.00, 73.79),
    ("Ahmedabad, Gujarat", 23.03, 72.58),
    ("Rajkot, Gujarat", 22.30, 70.80),
    ("Hyderabad, Telangana", 17.39, 78.49),
    ("Guntur, Andhra Pradesh", 16.31, 80.44),
    ("Bengaluru Rural, Karnataka", 13.00, 77.60),
    ("Belgaum, Karnataka", 15.85, 74.50),
    ("Coimbatore, Tamil Nadu", 11.02, 76.96),
    ("Thanjavur, Tamil Nadu", 10.79, 79.14),
    ("Kolkata, West Bengal", 22.57, 88.36),
    ("Guwahati, Assam", 26.14, 91.74),
    ("Bhopal, Madhya Pradesh", 23.26, 77.41),
    ("Raipur, Chhattisgarh", 21.25, 81.63),
    ("Bhubaneswar, Odisha", 20.30, 85.82),
    ("Hisar, Haryana", 29.15, 75.72),
    ("Varanasi, Uttar Pradesh", 25.32, 82.97),
]

FIELDS = "precipitation_sum,et0_fao_evapotranspiration,soil_moisture_0_to_7cm_mean,soil_moisture_7_to_28cm_mean,temperature_2m_mean"
out = {}
for name, lat, lon in SITES:
    path = D + "/" + name.split(",")[0].lower().replace(" ", "_") + ".json"
    if os.path.exists(path):
        out[name] = json.load(open(path))
        continue
    url = ("https://archive-api.open-meteo.com/v1/archive?latitude=%.4f&longitude=%.4f"
           "&start_date=2019-01-01&end_date=2026-12-20&daily=%s&timezone=auto" % (lat, lon, FIELDS))
    try:
        with urllib.request.urlopen(url, timeout=90) as r:
            d = json.loads(r.read())
        d["name"] = name
        d["lat"] = lat
        d["lon"] = lon
        json.dump(d, open(path, "w"))
        out[name] = d
        print(name, len(d["daily"]["time"]), "days")
    except Exception as e:
        print(name, "FAILED", type(e).__name__, str(e)[:80])
    time.sleep(0.4)

json.dump({"sites": [{"name": n, "lat": la, "lon": lo} for n, la, lo in SITES]}, open(D + "/sites.json", "w"))
print("saved", len(out), "sites")
