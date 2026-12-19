"""Generate a verified, origin-local asset catalog and optional offline import file."""
import argparse
import hashlib
import json
from pathlib import Path
import re

ROOT=Path(__file__).resolve().parents[1]
MIME=dict(js='text/javascript',mjs='text/javascript',png='image/png',jpg='image/jpeg',jpeg='image/jpeg',webp='image/webp',mp4='video/mp4',mp3='audio/mpeg',wasm='application/wasm',glb='model/gltf-binary',gltf='model/gltf+json',bin='application/octet-stream')

def build(project, public, out, catalog_path):
    files={}
    three=project/'node_modules/three'
    for path in (public/'assets').rglob('*'):
        url='/'+path.relative_to(public).as_posix()
        if not path.is_file() or path.is_symlink() or url.startswith(('/assets/models/tree_small_02/','/assets/models/pine_tree_01/')):continue
        if path.name in ('landscape-art.js','landscape-worker.js') or path.suffix.lower() in {'.png','.jpg','.jpeg','.bin','.webp','.gltf','.glb'}:files[url]=path
    if not files: raise ValueError(f'No game assets found in {public / "assets"}')
    for alias,name in [('background.mp4','MenuPage_Background.mp4'),('takeoff.mp4','Takeoff.mp4'),('music.mp3','Closer [LvUsP58IkWU].mp3')]:
        files['/menu-media/'+alias]=public/'assets/menu'/name
    for name in ['three.module.js','three.core.js']:
        files['/vendor/'+name]=three/'build'/name
    files['/vendor/Sky.js']=three/'examples/jsm/objects/Sky.js'
    files['/vendor/rapier.mjs']=project/'node_modules/@dimforge/rapier3d-compat/dist/rapier.mjs'
    for name in ['jsbsim.mjs','jsbsim.wasm']:
        files['/fdm/'+name]=public/'fdm'/name
    addons=(three/'examples/jsm').resolve()
    def add(p):
        url='/vendor/addons/'+p.relative_to(addons).as_posix()
        if url in files:return
        files[url]=p
        for name in re.findall(r"""['"](\.\.?/[^'"]+\.js)['"]""",p.read_text(encoding='utf8')):
            add((p.parent/name).resolve())
    for src in (project/'public').glob('*.mjs'):
        for name in re.findall(r"""/vendor/addons/([^'"]+\.js)""",src.read_text(encoding='utf8')):
            add((addons/name).resolve())
    missing=[str(p) for p in files.values() if not p.is_file() or p.is_symlink()]
    if missing: raise ValueError('Missing local assets or installed npm dependencies:\n'+'\n'.join(missing))
    items=[]
    with out.open('xb') as dest:
        for url,path in sorted(files.items()):
            pos=dest.tell()
            digest=hashlib.sha256()
            with path.open('rb') as source:
                for data in iter(lambda:source.read(1024*1024),b''):
                    digest.update(data)
                    dest.write(data)
            size=dest.tell()-pos
            if not size:raise ValueError(f'Empty resource: {path}')
            items.append([url,pos,size,MIME[path.suffix.lower()[1:]],digest.hexdigest()])
    raw=json.dumps(items,ensure_ascii=False,separators=(',',':'))
    version=hashlib.sha256(raw.encode()).hexdigest()[:16]
    value=dict(version=version,size=out.stat().st_size,files=items)
    catalog_path.write_text('self.SKY_PACK='+json.dumps(value,ensure_ascii=False,separators=(',',':'))+';\n',encoding='utf8')
    return value

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('output',type=Path)
    args=p.parse_args()
    out=args.output.resolve()
    if out.is_relative_to(ROOT): p.error('Keep large release files outside the source tree')
    value=build(ROOT,ROOT/'public',out,ROOT/'public/preload/catalog.js')
    print(value['version'],len(value['files']),value['size'])

if __name__=='__main__':
    main()
