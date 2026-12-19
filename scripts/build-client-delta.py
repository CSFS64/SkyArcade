"""Generate cumulative manual ZIP deltas. Upload only the archives to your external host."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import struct
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
VERSION = re.compile(r'[0-9a-f]{16}')
DIGEST = re.compile(r'[0-9a-f]{64}')

def catalog(path):
    raw = path.read_text(encoding='utf8').strip()
    if not raw.startswith('self.SKY_PACK=') or not raw.endswith(';'):
        raise ValueError(f'Not a SkyArcade catalog: {path}')
    value = json.loads(raw[len('self.SKY_PACK='):-1])
    if not VERSION.fullmatch(value['version']):
        raise ValueError(f'Invalid catalog version: {path}')
    last, names = 0, set()
    for name, offset, size, _, digest in value['files']:
        if (not isinstance(name,str) or not name.startswith('/') or name in names or
            not isinstance(size,int) or size<=0 or last!=offset or not DIGEST.fullmatch(digest)):
            raise ValueError(f'Invalid asset row in {path}: {name}')
        names.add(name)
        last+=size
    if last!=value['size']:
        raise ValueError(f'Invalid asset size: {path}')
    return value

def validate_pack(pack,c):
    if pack.stat().st_size!=c['size']:
        raise ValueError('The target pack does not match its catalog size')
    with pack.open('rb') as body:
        for name, _, size, _, expect in c['files']:
            digest=hashlib.sha256()
            while size:
                chunk=body.read(min(size,1024*1024))
                if not chunk: raise ValueError(f'Incomplete target pack: {name}')
                digest.update(chunk)
                size-=len(chunk)
            if digest.hexdigest()!=expect:
                raise ValueError(f'Target pack hash mismatch: {name}')

def generate(out,pack,target,source):
    before={r[0]:r[4] for r in source['files']}
    changed=[r for r in target['files'] if before.get(r[0])!=r[4]]
    if not changed:return None
    archive=out/f"SkyArcade-{source['version']}-to-{target['version']}.zip"
    with ZipFile(archive,'x',compression=ZIP_DEFLATED,compresslevel=6) as z, pack.open('rb') as body:
        with z.open('delta.pak','w') as dest:
            for _,pos,remaining,_,_ in changed:
                body.seek(pos)
                while remaining:
                    chunk=body.read(min(remaining,1024*1024))
                    if not chunk: raise ValueError('Target pack was truncated during generation')
                    dest.write(chunk)
                    remaining-=len(chunk)
        info=z.getinfo('delta.pak')
    with archive.open('rb') as file:
        file.seek(info.header_offset+26)
        name_len,extra_len=struct.unpack('<HH',file.read(4))
        offset=info.header_offset+30+name_len+extra_len
        file.seek(0)
        digest=hashlib.file_digest(file,'sha256').hexdigest()
    return {'url':'','code':'','paths':[r[0] for r in changed],
            'archive':{'name':archive.name,'size':archive.stat().st_size,'offset':offset,
                       'compressed':info.compress_size,'length':info.file_size,'digest':digest}}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('previous_catalog',type=Path,nargs='+')
    p.add_argument('--pack',type=Path,required=True)
    p.add_argument('--target-catalog',type=Path,default=ROOT/'public/preload/catalog.js')
    p.add_argument('--output',type=Path,required=True,help='New directory OUTSIDE the source tree')
    a=p.parse_args()
    target=catalog(a.target_catalog)
    sources=[catalog(path) for path in a.previous_catalog]
    versions=[s['version'] for s in sources]
    if len(versions)!=len(set(versions)) or target['version'] in versions:
        p.error('pass each distinct older supported catalog once; do not pass the target catalog')
    out=a.output.resolve()
    if out==ROOT or ROOT in out.parents:
        p.error('do not generate downloadable ZIPs inside the application checkout')
    validate_pack(a.pack,target)
    out.mkdir(parents=True)
    release={'target':target['version'],'full':{'url':'','code':''},'deltas':{}}
    for prev in sources:
        item=generate(out,a.pack,target,prev)
        if item:release['deltas'][prev['version']]=item
    (out/'resource-release.json').write_text(json.dumps(release,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print('Upload the ZIPs externally, fill the URLs in resource-release.json, and deploy only the target catalog/parts and JSON to the game server.')

if __name__=='__main__':
    main()
