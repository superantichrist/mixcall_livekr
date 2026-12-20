#!/usr/bin/env python3
"""Package only public assets and version the offline cache by content."""
import hashlib
import json
from pathlib import Path
import shutil

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "_site"
FILES = ["index.html", "styles.css", "app.js", "search.mjs", "data.json", "icon.svg", "manifest.webmanifest"]
FILES.extend(["research.mjs", "research.json"])
if (ROOT / "voice.mjs").exists():
    FILES.append("voice.mjs")
data = json.loads((ROOT / "data.json").read_text())
assert data["records"] and all(r["text"] and r["sourceUrl"].startswith("https://docs.google.com/") for r in data["records"])
version = hashlib.sha256(b"".join((ROOT / f).read_bytes() for f in FILES)).hexdigest()[:16]
OUT.mkdir(exist_ok=True)
for name in FILES:
    shutil.copyfile(ROOT / name, OUT / name)
(OUT / ".nojekyll").write_text("")
assets = ["./" + name for name in FILES]
worker = f'''const CACHE = "mixcall-fresh-{version}";
const ASSETS = {json.dumps(assets)};
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS.map(path=>new Request(path+'?build={version}',{{cache:'reload'}}))))));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('mixcall-')&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim())));
self.addEventListener('message',event=>{{if(event.data==='SKIP_WAITING')self.skipWaiting();}});
self.addEventListener('fetch',event=>{{
  const url=new URL(event.request.url);
  if(event.request.method!=='GET'||url.origin!==self.location.origin||!url.pathname.startsWith(new URL(self.registration.scope).pathname))return;
  event.respondWith(caches.open(CACHE).then(async cache=>{{
    if(event.request.mode==='navigate')return (await cache.match('./index.html',{{ignoreSearch:true}}))||fetch(event.request);
    return (await cache.match(event.request,{{ignoreSearch:true}}))||fetch(event.request);
  }}));
}});
'''
(OUT / "sw.js").write_text(worker)
# GitHub's existing branch deployment also runs in this repository.
# Keep the same worker at the root so either deployment has offline assets.
(ROOT / "sw.js").write_text(worker)
print(json.dumps({"assets": len(FILES), "source_records": len(data["records"]), "version": version, "output": str(OUT)}))
