import json

m = json.load(open("data/model.json"))
open("site/data/model.js", "w").write("window.ROOTZONE_MODEL=" + json.dumps(m, separators=(",", ":")) + ";\n")
print("wrote site/data/model.js")
