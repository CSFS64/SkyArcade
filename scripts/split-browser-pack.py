"""Build standard ZIPs for direct browser import. Never change the source pack."""
from pathlib import Path
import hashlib,json,sys,zipfile
base=Path(__file__).resolve().parents[1]/'public/preload'
pack=json.loads((base/'catalog.js').read_text(encoding='utf-8-sig').split('=',1)[1].strip().rstrip(';'))
src=Path(sys.argv[1])
assert src.stat().st_size==pack['size']
groups=[[]]
for row in pack['files']:
    if groups[-1] and row[1]+row[2]-groups[-1][0][1]>94_000_000:
        groups.append([])
    groups[-1].append(row)
assert groups and all(groups), "The pack catalog is empty"
parts=[]
with src.open('rb') as data:
    for i,rows in enumerate(groups,1):
        out=src.with_name(f'SkyArcade-{i:02}.zip')
        name=f'SkyArcade.pak.{i:03}'
        with zipfile.ZipFile(out,'w') as z:
            entry=zipfile.ZipInfo(name)
            entry.compress_type=zipfile.ZIP_DEFLATED
            with z.open(entry,'w') as dest:
                for row in rows:
                    buf=data.read(row[2])
                    assert hashlib.sha256(buf).hexdigest()==row[4]
                    dest.write(buf)
        with zipfile.ZipFile(out) as z:
            assert z.testzip() is None
            info=z.getinfo(name)
            assert info.compress_type==8 and out.stat().st_size<99_000_000
            parts.append(dict(name=out.name,size=out.stat().st_size,start=rows[0][1],length=info.file_size,
                              offset=30+len(name),compressed=info.compress_size,digest=hashlib.sha256(out.read_bytes()).hexdigest()))
        print(out.name,out.stat().st_size)
(base/'parts.js').write_text('self.SKY_PARTS='+json.dumps(parts,separators=(',',':'))+';\n',encoding='utf8')
