"""Generate a verified, origin-local asset catalog and optional offline import file."""
from pathlib import Path
import sys,hashlib,json,re

root=Path(__file__).resolve().parents[1]
out=Path(sys.argv[1]).resolve()
if root in out.parents: raise SystemExit("Keep large release files outside the source tree")
pub=root/'public'
three=root/'node_modules/three'
files={}
for path in (pub/'assets').rglob('*'):
    url='/'+path.relative_to(pub).as_posix()
    if not path.is_file() or path.is_symlink() or url.startswith(('/assets/models/tree_small_02/','/assets/models/pine_tree_01/')):continue
    if path.name in ('landscape-art.js','landscape-worker.js') or path.suffix.lower() in {'.png','.jpg','.jpeg','.bin','.webp','.gltf','.glb'}:files[url]=path
for alias,name in [('background.mp4','MenuPage_Background.mp4'),('takeoff.mp4','Takeoff.mp4'),('music.mp3','Closer [LvUsP58IkWU].mp3')]:
    files['/menu-media/'+alias]=pub/'assets/menu'/name
for name in ['three.module.js','three.core.js']:
    files['/vendor/'+name]=three/'build'/name
files['/vendor/Sky.js']=three/'examples/jsm/objects/Sky.js'
files['/vendor/rapier.mjs']=root/'node_modules/@dimforge/rapier3d-compat/dist/rapier.mjs'
for name in ['jsbsim.mjs','jsbsim.wasm']:
    files['/fdm/'+name]=pub/'fdm'/name
addons=(three/'examples/jsm').resolve()
def add(p):
    url='/vendor/addons/'+p.relative_to(addons).as_posix()
    if url in files:return
    files[url]=p
    for name in re.findall(r"""['"](\.\.?/[^'"]+\.js)['"]""",p.read_text(encoding='utf8')):
        add((p.parent/name).resolve())
for src in pub.glob('*.mjs'):
    for name in re.findall(r"""/vendor/addons/([^'"]+\.js)""",src.read_text(encoding='utf8')):
        add((addons/name).resolve())
types=dict(js='text/javascript',mjs='text/javascript',png='image/png',jpg='image/jpeg',jpeg='image/jpeg',webp='image/webp',mp4='video/mp4',mp3='audio/mpeg',wasm='application/wasm',glb='model/gltf-binary',gltf='model/gltf+json',bin='application/octet-stream')
items=[]
with out.open('wb') as dest:
    for url,path in sorted(files.items()):
        data=path.read_bytes()
        items.append([url,dest.tell(),len(data),types[path.suffix.lower()[1:]],hashlib.sha256(data).hexdigest()])
        dest.write(data)
raw=json.dumps(items,ensure_ascii=False,separators=(',',':'))
version=hashlib.sha256(raw.encode()).hexdigest()[:16]
(pub/'preload/catalog.js').write_text("self.SKY_PACK="+json.dumps(dict(version=version,size=out.stat().st_size,files=items),ensure_ascii=False,separators=(',',':'))+";\n",encoding='utf8')
print(version,len(items),out.stat().st_size)
