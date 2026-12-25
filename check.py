"""Smoke check for every Tebex Headless call app.js makes: `python check.py`. Creates a throwaway basket, buys nothing."""
import json, pathlib, re, urllib.request

TOKEN = re.search(r'const TOKEN = "([^"]+)"', (pathlib.Path(__file__).parent / "app.js").read_text()).group(1)
API = "https://headless.tebex.io/api"

def call(path, method="GET", body=None):
    req = urllib.request.Request(API + path, method=method, data=body and json.dumps(body).encode(),
                                 headers={"Content-Type": "application/json", "User-Agent": "store-check"})
    with urllib.request.urlopen(req) as r:
        return json.load(r)["data"]

cats = [c for c in call(f"/accounts/{TOKEN}/categories?includePackages=1") if c["packages"]]
assert cats, "no category with packages"
pkg = next(p for c in cats for p in c["packages"] if p["type"] == "subscription")  # ranks are monthly only
assert all(k in pkg for k in ("id", "name", "total_price", "currency", "type")), pkg.keys()

b = call(f"/accounts/{TOKEN}/baskets", "POST", {"username": "Notch", "complete_url": "https://store.hawksmp.com/?done=1",
                                                 "cancel_url": "https://store.hawksmp.com/", "complete_auto_redirect": True})
b = call(f"/baskets/{b['ident']}/packages", "POST", {"package_id": pkg["id"], "quantity": 1, "type": "subscription"})
assert len(b["packages"]) == 1 and b["links"]["checkout"].startswith("https://"), b
b = call(f"/accounts/{TOKEN}/baskets/{b['ident']}")
assert b["packages"][0]["id"] == pkg["id"]
b = call(f"/baskets/{b['ident']}/packages/remove", "POST", {"package_id": pkg["id"]})
assert b["packages"] == [], b
print(f'ok: {len(cats)} categories, basket flow works with "{pkg["name"]}"')
