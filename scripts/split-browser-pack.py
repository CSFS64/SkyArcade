"""Build standard ZIPs for direct browser import. Never change the source pack."""
import argparse
import hashlib
import json
from pathlib import Path
import struct
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

def archive_metadata(path,zip_info):
    with path.open('rb') as z:
        z.seek(zip_info.header_offset+26)
        name_len,extra_len=struct.unpack('<HH',z.read(4))
        offset=zip_info.header_offset+30+name_len+extra_len
        z.seek(0)
        digest=hashlib.file_digest(z,'sha256').hexdigest()
    return dict(name=path.name,size=path.stat().st_size,offset=offset,
                compressed=zip_info.compress_size,length=zip_info.file_size,digest=digest)

def split(src,pack,out_dir,parts_path):
    if src.stat().st_size!=pack['size']:raise ValueError('Pack/catalog size mismatch')
    groups=[[]]
    for row in pack['files']:
        if groups[-1] and row[1]+row[2]-groups[-1][0][1]>94_000_000:
            groups.append([])
        groups[-1].append(row)
    if not all(groups):raise ValueError('The pack catalog is empty')
    parts=[]
    with src.open('rb') as data:
        for i,rows in enumerate(groups,1):
            out=out_dir/f'SkyArcade-{i:02}.zip'
            name=f'SkyArcade.pak.{i:03}'
            with ZipFile(out,'x') as z:
                entry=ZipInfo(name)
                entry.compress_type=ZIP_DEFLATED
                with z.open(entry,'w') as dest:
                    for row in rows:
                        digest=hashlib.sha256()
                        remaining=row[2]
                        while remaining:
                            buf=data.read(min(remaining,1024*1024))
                            if not buf:raise ValueError('Pack truncated: '+row[0])
                            digest.update(buf)
                            dest.write(buf)
                            remaining-=len(buf)
                        if digest.hexdigest()!=row[4]:raise ValueError('Pack/hash mismatch: '+row[0])
            with ZipFile(out) as z:
                info=z.getinfo(name)
                if info.compress_type!=ZIP_DEFLATED or out.stat().st_size>=99_000_000:
                    raise ValueError(f'{out.name} exceeds the full ZIP size limit (99,000,000 bytes).')
                parts.append(dict(archive_metadata(out,info),start=rows[0][1]))
            print(out.name,out.stat().st_size)
    parts_path.write_text('self.SKY_PARTS='+json.dumps(parts,separators=(',',':'))+';\n',encoding='utf8')
    return parts

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('pack',type=Path)
    a=p.parse_args()
    base=Path(__file__).resolve().parents[1]/'public/preload'
    pack=json.loads((base/'catalog.js').read_text(encoding='utf-8-sig').split('=',1)[1].strip().rstrip(';'))
    split(a.pack,pack,a.pack.parent,base/'parts.js')

if __name__=='__main__':
    main()
