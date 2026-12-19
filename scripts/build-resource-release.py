#!/usr/bin/env python3
"""Build, configure, or check one external SkyArcade resource release (Python 3.11+)."""
from __future__ import annotations
import argparse
import hashlib
import ipaddress
import json
from pathlib import Path
import re
from runpy import run_path
import shutil
import tempfile
from urllib.parse import urlsplit
from zipfile import BadZipFile, ZipFile, ZIP_DEFLATED

SCRIPT=Path(__file__).resolve().parent
ROOT=SCRIPT.parent
HISTORY=ROOT/'deploy/resource-history'
VERSION=re.compile(r'[a-f0-9]{16}')
DEPLOY={'catalog.js','parts.js','resource-release.json'}
MAX_TEXT=2_000_000
PACK=run_path(str(SCRIPT/'build-browser-pack.py'))
SPLIT=run_path(str(SCRIPT/'split-browser-pack.py'))
DELTA=run_path(str(SCRIPT/'build-client-delta.py'))

def need(check,message):
    if not check:raise ValueError(message)

def read_json(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))

def write_json(path,data):
    path.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n',encoding='utf8')

def read_catalog(path,version=None):
    value=DELTA['catalog'](path)
    need(bool(value['files']),f'Empty asset catalog: {path}')
    # The pack ID is the SHA-256 prefix of the exact ordered asset rows.
    digest=hashlib.sha256(json.dumps(value['files'],ensure_ascii=False,separators=(',',':')).encode()).hexdigest()[:16]
    need(digest==value['version'] and (version is None or version==digest),f'Catalog hash/version mismatch: {path}')
    return value

def load_history(folder):
    info=read_json(folder/'versions.json')
    need(isinstance(info,dict) and set(info)=={'current','supported'},'History needs current and supported fields')
    versions=info['supported']
    need(isinstance(versions,list) and all(isinstance(v,str) and VERSION.fullmatch(v) for v in versions) and
         len(set(versions))==len(versions),'Invalid or duplicate supported resource versions')
    active=info['current']
    need((active in versions) if versions else active is None,'The current history version must be in supported')
    selected={v:folder/(v+'.js') for v in versions}
    available={f.name for f in folder.glob('*.js')}
    expected={f.name for f in selected.values()}
    need(available==expected,'History coverage mismatch. Missing: '+', '.join(sorted(expected-available))+
         '; unregistered: '+', '.join(sorted(available-expected)))
    return info,{v:read_catalog(p,v) for v,p in selected.items()},selected

def parse_js(path,tag):
    text=path.read_text(encoding='utf-8-sig').strip()
    need(text.startswith(tag) and text.endswith(';'),f'Invalid JS data file: {path}')
    return json.loads(text[len(tag):-1])

def verify_zip(path,member,rows):
    with ZipFile(path) as archive:
        need(archive.namelist()==[member],f'Unexpected ZIP member: {path.name}')
        info=archive.getinfo(member)
        need(info.compress_type==ZIP_DEFLATED,f'Invalid ZIP compression: {path.name}')
        with archive.open(info) as body:
            for url,_,length,_,digest in rows:
                expected=hashlib.sha256()
                while length:
                    chunk=body.read(min(length,1024*1024))
                    need(bool(chunk),f'Incomplete {url} in {path.name}')
                    expected.update(chunk)
                    length-=len(chunk)
                need(expected.hexdigest()==digest,f'Wrong resource bytes for {url} in {path.name}')
            need(body.read(1)==b'',f'Unexpected extra bytes: {path.name}')
        return SPLIT['archive_metadata'](path,info)

def load_package(path):
    deploy=path/'deploy'
    need({p.name for p in deploy.iterdir()}==DEPLOY,'deploy must contain exactly the three generated text files')
    need(all(f.is_file() and not f.is_symlink() and f.stat().st_size<=MAX_TEXT for f in deploy.iterdir()),
         'The server staging files must be ordinary text files under 2,000,000 bytes each')
    target=read_catalog(deploy/'catalog.js')
    history,previous,_=load_history(path/'provenance')
    need(target['version'] not in previous,'A new resource target must not reuse an older version ID')
    rows=target['files']
    zip_dir=path/'zip'
    parts=parse_js(deploy/'parts.js','self.SKY_PARTS=')
    need(isinstance(parts,list) and bool(parts),'No full ZIP manifests')
    expected={}
    for i,part in enumerate(parts,1):
        name=f'SkyArcade-{i:02}.zip'
        need(part.get('name')==name and isinstance(part.get('start'),int) and isinstance(part.get('length'),int),
             f'Invalid full ZIP descriptor: {name}')
        expected[name]=part
    cursor=0
    index=0
    for i,(name,part) in enumerate(expected.items(),1):
        start=index
        length=0
        while length<part['length'] and index<len(rows):
            length+=rows[index][2]
            index+=1
        need(start<index and length==part['length'] and part['start']==cursor,
             f'Full ZIP does not cover complete consecutive assets: {name}')
        actual=verify_zip(zip_dir/name,f'SkyArcade.pak.{i:03}',rows[start:index])
        need(dict(actual,start=cursor)==part and actual['size']<99_000_000,f'Full ZIP metadata mismatch: {name}')
        cursor+=length
    need(index==len(rows) and cursor==target['size'],'Full ZIPs do not cover the entire target')
    links=read_json(deploy/'resource-release.json')
    need(isinstance(links,dict) and set(links)=={'target','full','deltas'} and
         links['target']==target['version'] and isinstance(links.get('deltas'),dict),
         'External ZIP index does not target this release')
    changed={}
    for version,source in previous.items():
        earlier={r[0]:r[4] for r in source['files']}
        difference=[r for r in rows if earlier.get(r[0])!=r[4]]
        if difference:changed[version]=difference
    need(set(links['deltas'])==set(changed),
         'Missing or extra direct upgrade entries: expected '+', '.join(changed))
    for version,difference in changed.items():
        name=f'SkyArcade-{version}-to-{target["version"]}.zip'
        desc=links['deltas'][version]
        need(set(desc)=={'url','code','paths','archive'} and desc['paths']==[r[0] for r in difference],
             f'Direct upgrade does not cover exactly the missing target assets: {version}')
        need(desc['archive']==verify_zip(zip_dir/name,'delta.pak',difference),f'Delta ZIP metadata mismatch: {name}')
        expected[name]=desc
    need({f.name for f in zip_dir.iterdir()}==set(expected),'Unexpected files or missing ZIPs in zip/')
    return target,links

def valid_download(row):
    need(isinstance(row,dict) and set(row)=={'url','code'},'Each link needs url and code fields')
    url=row['url']
    code=row['code']
    need(isinstance(url,str) and 0<len(url)<=4096 and not any(c.isspace() for c in url) and '\\' not in url and
         isinstance(code,str) and len(code)<=80 and not any(ord(c)<32 for c in code),
         'Enter a real external HTTPS download address, and an optional code of at most 80 characters')
    p=urlsplit(url)
    need(p.scheme=='https' and p.hostname and p.port in (None,443) and not p.username and not p.password and
         p.hostname not in {'34.92.37.187','localhost','skyarcade-hk','example.com','example.net','example.org'} and
         not p.hostname.endswith(('.localhost','.local','.example','.invalid')),
         'Download links must point to the external file host, not the game server, localhost or an example')
    try:ip=ipaddress.ip_address(p.hostname)
    except ValueError:ip=None
    need(ip is None or ip.is_global,'Download addresses cannot use a private or loopback IP')
    return p._replace(netloc=p.hostname.casefold(),path=p.path or '/').geturl()

def validate_links(links,target,sources):
    need(isinstance(links,dict) and set(links)=={'target','full','deltas'} and links['target']==target and
         isinstance(links['deltas'],dict) and set(links['deltas'])==set(sources),
         'links.json must include exactly the current target and all generated direct upgrades')
    seen={valid_download(links['full'])}
    for version,row in links['deltas'].items():
        url=valid_download(row)
        need(url not in seen,f'Use a separate item-specific link for {version}')
        seen.add(url)

def link_view(index):
    fields=lambda row:{k:row[k] for k in ('url','code')}
    return {'target':index['target'],'full':fields(index['full']),
            'deltas':{v:fields(row) for v,row in index['deltas'].items()}}

def build(args):
    project=args.project.resolve()
    public=args.asset_root.resolve() if args.asset_root else project/'public'
    out=args.out.resolve()
    need((project/'public').is_dir() and (public/'assets').is_dir(),'Point to the local SkyArcade project and complete public assets')
    need(not out.is_relative_to(project) and not out.is_relative_to(public) and not out.is_relative_to(ROOT),
         'The release directory must be outside both the checkout and the asset source')
    need(not args.out.is_symlink() and not out.exists(),'Use a new output directory; existing releases will never be overwritten')
    folder=args.history.resolve()
    if args.first_release:
        info,previous,original={'current':None,'supported':[]},{},{}
    else:
        info,previous,original=load_history(folder)
        need(bool(previous),'Empty history; use --first-release only for a genuinely new installation')
    out.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='.skyarcade-build-',dir=out.parent) as scratch:
        stage=Path(scratch)/'release'
        deploy=stage/'deploy'
        zips=stage/'zip'
        catalog=deploy/'catalog.js'
        provenance=stage/'provenance'
        for p in (deploy,zips,provenance):p.mkdir(parents=True)
        pack=Path(scratch)/'SkyArcade.pak'
        target=PACK['build'](project,public,pack,catalog)
        version=target['version']
        if version==info['current']:
            print(f'Resources unchanged ({version}). No release directory, ZIPs, or metadata generated.')
            return
        need(version not in previous,'This content is a historical version; use existing release rollback instead of making a new upgrade')
        current=previous.get(info['current'])
        old={row[0] for row in current['files']} if current else set()
        removed=old-{row[0] for row in target['files']}
        allowed=set(args.allow_remove)
        need(removed==allowed,
             'Missing published assets: '+', '.join(sorted(removed-allowed))+
             '; unneeded --allow-remove arguments: '+', '.join(sorted(allowed-removed))+
             '. Use the full local asset tree; pass --allow-remove only for intentionally removed paths.')
        write_json(provenance/'versions.json',info)
        for v,p in original.items():shutil.copyfile(p,provenance/(v+'.js'))
        SPLIT['split'](pack,target,zips,deploy/'parts.js')
        index={'target':version,'full':{'url':'','code':''},'deltas':{}}
        for v,old_catalog in previous.items():
            item=DELTA['generate'](zips,pack,target,old_catalog)
            if item:index['deltas'][v]=item
        write_json(deploy/'resource-release.json',index)
        write_json(stage/'links.json',link_view(index))
        load_package(stage)
        need(not out.exists(),'Output was created by another build; no overwrite')
        stage.rename(out)
    print(f'Built {version}: {len(previous)} supported source version(s), {len(index["deltas"])} direct ZIP(s)')
    print(out)
    print('Upload zip/ to your external host, fill links.json, then run configure. Do not stage the blank deploy index.')

def configure(path,links_path):
    target,index=load_package(path)
    selection=read_json(links_path)
    validate_links(selection,target['version'],index['deltas'])
    index['full']=selection['full']
    for v,row in selection['deltas'].items():index['deltas'][v].update(row)
    with tempfile.TemporaryDirectory(prefix='.skyarcade-links-',dir=path) as scratch:
        pending=Path(scratch)/'resource-release.json'
        write_json(pending,index)
        need(pending.stat().st_size<=MAX_TEXT,'The resource index exceeds the server staging size limit')
        pending.replace(path/'deploy/resource-release.json')
    print('Ready to stage: deploy/catalog.js, deploy/parts.js, deploy/resource-release.json')

def main():
    p=argparse.ArgumentParser(description=__doc__)
    commands=p.add_subparsers(dest='action',required=True)
    b=commands.add_parser('build',help='Generate full ZIPs, supported direct upgrades and the three deployment files')
    b.add_argument('--project',type=Path,default=ROOT)
    b.add_argument('--asset-root',type=Path,help='Complete local public/ folder containing assets/ and fdm/')
    b.add_argument('--out',type=Path,required=True)
    source=b.add_mutually_exclusive_group()
    source.add_argument('--history',type=Path,default=HISTORY)
    source.add_argument('--first-release',action='store_true')
    b.add_argument('--allow-remove',action='append',default=[],help='Intentionally removed asset URL; repeat for each')
    c=commands.add_parser('configure',help='Apply the external URLs and verify the generated archives')
    c.add_argument('release',type=Path)
    c.add_argument('--links',type=Path,help='Default: RELEASE/links.json')
    check=commands.add_parser('check',help='Verify local archive content, per-version coverage and external link metadata')
    check.add_argument('release',type=Path)
    a=p.parse_args()
    try:
        if a.action=='build':
            build(a)
        elif a.action=='configure':
            configure(a.release,a.links or a.release/'links.json')
        else:
            target,index=load_package(a.release)
            validate_links(link_view(index),target['version'],index['deltas'])
            print(f'Verified {target["version"]}: all ZIPs, supported direct upgrades, and three ready-to-stage files.')
    except (BadZipFile,KeyError,OSError,RuntimeError,TypeError,ValueError) as e:
        p.exit(1,f'Release blocked: {e}\n')

if __name__=='__main__':
    main()
