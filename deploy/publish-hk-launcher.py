#!/usr/bin/env python3
"""Deploy the pinned SkyArcade Hong Kong app/launcher update. No game assets, environment or DB changes."""
from __future__ import annotations
import argparse
import concurrent.futures as cf
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request as web
from urllib.error import HTTPError

TARGET='ded51df28d1ec4ed1c34927769c0e74033c3636b'
BASES=('cb7adc6b85c79091e1986e1e4095de3f0bf264f3',
       '1cf785a6eb4b980f62d0e8878f81e127d38136b3',
       'f3007ab9c48a6e29b38ae57a6fc9912b27950e33',
       '96ebc177e3d9688e9fa166a779a051484d8b2fb1',
       '980b42926462dfc007b0d5c69b0c2ee3a161eef9',
       'ed845f201e66034e036dd4927cdc0daa61ddc152',
       '259f4f26563c36426c6068c382025dda9ae82f70',
       '774e7e3666265e5240448e45f95f92b3941e5c8d',
       'e81c691f040a1b0988fcf8b7ebc2d4d4f156788e',
       'ebe7fd4dd0c6ef18a4c53ae6899a43f77254686f',
       'f44cd33b856f6f6a348c74f974862dd2d7704239',
       '43f5bdfcfa493e6c6f92f193f53541db1a24e5ec',
       'e4d810c973217235eb341df8d87a3b5c7d4cde82',
       'fb93700f89ef6118e551c534446cb8709f9b13a8',
       '3ceccd5e50b2d23704694691a18c19c5ff324290',
       '5812e9cba061a20a21e1bdbdcbd86345f96889b9',
       '00dc7dea81bbc14b8c251980f6593180f5a94943')
ROOT=Path.home()/'skyarcade-test'
UNIT='skyarcade-test.service'
FILES='''server.mjs crash-events.mjs ground-station.mjs client-update.mjs world-missions.mjs flight-replay.mjs maintenance-window.mjs
 public/index.html public/style.css public/main.mjs public/mission-ui.mjs public/world-light.mjs
 public/fdm/link.mjs public/countryside-props.mjs public/crash-fx.mjs public/scenery.mjs
 public/thermal-output.mjs public/thermal.mjs public/visual-lighting.mjs
 public/ground-station-client.mjs public/ground-station.css public/ground-station.html
 public/ground-map-worker.mjs public/sky-assets.js public/favicon.svg
 public/preload/welcome.js public/preload/update-store.js public/menu-media.mjs
 public/preload/background.webp public/preload/background-small.webp'''.split()
BUILD_EXTRAS='weather.mjs game-end.mjs flight-contact.mjs scenery-contact.mjs contact-assets.mjs'.split()
LOCAL=web.build_opener(web.ProxyHandler({}))

def run(*cmd,**kw):
    return subprocess.run(cmd,check=True,**kw)

def guard():
    pid=int(subprocess.check_output(['systemctl','show',UNIT,'-p','MainPID','--value'],text=True))
    proc=Path(f'/proc/{pid}')
    if (os.getuid()==0 or socket.gethostname().split('.')[0]!='skyarcade-hk'
        or not pid or ROOT.resolve()!=ROOT or (proc/'cwd').resolve()!=ROOT
        or f'/system.slice/{UNIT}' not in (proc/'cgroup').read_text()
        or proc.stat().st_uid!=os.getuid()):
        raise RuntimeError('目标主机、服务、目录或当前账号不匹配，未改动线上。')
    return pid

def raw(ref,name,optional=False):
    req=web.Request('https://raw.githubusercontent.com/CSFS64/SkyArcade/'+ref+'/'+name,
                    headers={'User-Agent':'SkyArcade guarded release'})
    try:
        with web.urlopen(req,timeout=25) as res:
            data=res.read(1024*1024+1)
            if len(data)>1024*1024:
                raise RuntimeError('更新文件超出预期大小：'+name)
            return data
    except HTTPError as err:
        if optional and err.code==404:
            return None
        raise

def get(port,route):
    with LOCAL.open(f'http://127.0.0.1:{port}'+route,timeout=3) as res:
        return res.read(),res.headers

def require(ok, reason):
    if not ok: raise RuntimeError(reason)

def js_metadata(raw,prefix):
    source=raw.decode('utf-8-sig').strip()
    if not source.startswith(prefix) or not source.endswith(';'):
        raise RuntimeError('启动资源清单格式不正确。')
    return json.loads(source[len(prefix):-1])

def asset_files(folder):
    spec={'public/preload/catalog.js':'catalog.js','public/preload/parts.js':'parts.js','resource-release.json':'resource-release.json'}
    data={}
    for path,name in spec.items():
        entry=folder/name
        if entry.is_symlink() or not entry.is_file() or entry.stat().st_size>2_000_000:
            raise RuntimeError('请在资源暂存目录提供普通文本文件：'+name)
        data[path]=entry.read_bytes()
    catalog=js_metadata(data['public/preload/catalog.js'],'self.SKY_PACK=')
    parts=js_metadata(data['public/preload/parts.js'],'self.SKY_PARTS=')
    links=json.loads(data['resource-release.json'])
    require(re.fullmatch(r'[a-f0-9]{16}',catalog['version']) and links.get('target')==catalog['version'],
            '外部 ZIP 索引未指向本次资源清单。')
    require(isinstance(parts,list) and len(parts)>0,'未提供本次完整 ZIP 校验清单。')
    cursor=0
    for part in parts:
        require(isinstance(part['length'],int) and part['length']>0 and part['start']==cursor and
                re.fullmatch(r'[a-f0-9]{64}',part['digest']) and part['offset']+part['compressed']<=part['size'],
                '当前完整 ZIP 校验清单不一致。')
        cursor+=part['length']
    require(cursor==catalog['size'],'当前完整 ZIP 和资源大小不一致。')
    return data

def verify(stage):
    require(json.loads(get(5180,'/api/health')[0]).get('ok') is True,'健康检查失败')
    html,_=get(5180,'/')
    require(b'name="sky-client-release"' in html and b'id="launcherDevice"' in html,'首页未提供新版启动器')
    require('暂不支持手机或平板游玩'.encode() in get(5180,'/preload/welcome.js')[0],'线上前端没有新版移动提示')
    require(b'id="flightMenuGround"' in html and b'id="packServerStatus"' in html and b'/favicon.svg' in html,'首页缺少新地面站入口、状态或图标')
    require(all(key in html for key in (b'id="launchWorldTime"',b'id="launchWeather"',b'id="clientVersion"')),
            '首页缺少起飞环境面板或版本标签')
    status,status_headers=get(5180,'/api/server-status')
    require(json.loads(status).get('status') in ('online','maintenance') and status_headers.get('Cache-Control')=='no-store',
            '服务器状态接口检查失败')
    catalog=js_metadata((stage/'public/preload/catalog.js').read_bytes(),'self.SKY_PACK=')
    index,index_headers=get(5180,'/preload/release.json')
    index=json.loads(index)
    require(index.get('configured') is True and index.get('target')==catalog['version'] and
            index_headers.get('Cache-Control')=='no-store','资源版本或外部 ZIP 索引未正确生效。')
    icon,_=get(5180,'/favicon.svg')
    require(icon==(stage/'public/favicon.svg').read_bytes(),'标签页图标检查失败')
    for name in ['background.webp','background-small.webp']:
        route='/preload/'+name
        body,headers=get(5180,route)
        require(body==(stage/'public'/route[1:]).read_bytes() and headers.get('Content-Type')=='image/webp',
                '线上海报不是本次发布文件：'+name)
    for port,route in [(5180,'/team-map/'),(5181,'/')]:
        raw_clock,clock_headers=get(port,'/api/clock')
        world_clock=json.loads(raw_clock)
        require(clock_headers.get('Cache-Control')=='no-store' and world_clock.get('mode') in ('real','running','frozen') and
                isinstance(world_clock.get('epochMs'),(int,float)) and isinstance(world_clock.get('rate'),(int,float)) and
                isinstance(world_clock.get('visualWeather'),str), '游戏/地面站世界时钟验证失败')
        html,_=get(port,route)
        require(b'id="groundClock"' in html,'地面站缺少世界时钟')
        uri=re.search(rb'/_ground/[a-f0-9]{24}/[a-zA-Z0-9./_-]+\.mjs',html)
        require(uri and 'immutable' in get(port,uri[0].decode())[1].get('Cache-Control','') and b'id="missionEntries"' in html
                and b'id="missionHint"' not in html,'地面站任务面板或资源检查失败')
        mission=json.loads(get(port,'/api/missions')[0])
        require(isinstance(mission.get('presentation',{}).get('board'),dict),'任务接口检查失败')

def filedata(path):
    if path.is_symlink() or path.parent.resolve()!=path.parent:
        raise RuntimeError('遇到链接文件，未覆盖：'+str(path))
    if not path.exists(): return None,0o644
    info=path.stat()
    if not path.is_file() or info.st_uid!=os.getuid():
        raise RuntimeError('文件不是当前账号拥有的普通文件，未覆盖：'+str(path))
    return path.read_bytes(),info.st_mode&0o777

def norm(data,name):
    return data.replace(b'\r\n',b'\n') if data is not None and not name.endswith('.webp') else data

def put(path,data,mode):
    if data is None:
        path.unlink(missing_ok=True)
        return
    fd,tmp=tempfile.mkstemp(prefix='.skyarcade-new-',dir=path.parent)
    try:
        with os.fdopen(fd,'wb') as out: out.write(data)
        os.chmod(tmp,mode)
        os.replace(tmp,path)
    finally:
        Path(tmp).unlink(missing_ok=True)

def fail_signal(sig,frame):
    raise InterruptedError('发布收到中断信号，开始安全回滚。')

def main():
    cli=argparse.ArgumentParser(description=__doc__)
    mode=cli.add_mutually_exclusive_group()
    mode.add_argument('--apply',action='store_true')
    mode.add_argument('--check',action='store_true',help='默认只进行预检，不停服')
    cli.add_argument('--resources',type=Path,help='仅含新版 catalog.js、parts.js、resource-release.json 的暂存目录')
    args=cli.parse_args()
    pid=guard()
    node=Path(os.readlink(f'/proc/{pid}/exe'))
    npm_path=node.with_name('npm')
    npm=str(npm_path) if npm_path.is_file() else shutil.which('npm')
    if not npm: raise RuntimeError('未找到 npm；未改动线上。')
    backup_root=Path.home()/'.skyarcade-release-backups'
    backup_root.mkdir(mode=0o700,exist_ok=True)
    if backup_root.is_symlink(): raise RuntimeError('备份路径不应是链接')
    with (backup_root/'deploy.lock').open('a') as lock,tempfile.TemporaryDirectory(prefix='skyarcade-stage-') as tmp:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        stage=Path(tmp)
        def prepare(name):
            value,mode=filedata(ROOT/name)
            new=raw(TARGET,name)
            if norm(value,name)!=norm(new,name) and not any(
                norm(value,name)==norm(raw(base,name,optional=True),name) for base in BASES):
                raise RuntimeError('线上文件有未识别的修改，未覆盖：'+name)
            return name,new,(value,mode)
        with cf.ThreadPoolExecutor(max_workers=7) as pool:
            patches=list(pool.map(prepare,FILES))
        if args.resources:
            for path,data in asset_files(args.resources).items():
                patches.append((path,data,filedata(ROOT/path)))
        preserved={p:hashlib.sha256((ROOT/p).read_bytes()).digest()
                   for p in ['public/preload/catalog.js','public/preload/parts.js']}
        for folder in ['public','public/preload','public/fdm']:
            (stage/folder).mkdir(parents=True,exist_ok=True)
            for src in (ROOT/folder).iterdir():
                if src.is_file() and src.suffix in ('.js','.mjs') and src.name!='jsbsim.mjs':
                    if src.is_symlink(): raise RuntimeError('前端源文件不能是链接：'+str(src))
                    shutil.copyfile(src,stage/folder/src.name)
        for n in BUILD_EXTRAS: shutil.copyfile(ROOT/n,stage/n)
        for n,new,_ in patches:
            (stage/n).write_bytes(new)
            if n.endswith(('.mjs','.js')): run(str(node),'--check',str(stage/n))
        (stage/'scripts').mkdir()
        (stage/'scripts/build-client.cjs').write_bytes(raw(TARGET,'scripts/build-client.cjs'))
        env={**os.environ,'PATH':str(node.parent)+':'+os.environ.get('PATH','')}
        run(npm,'install','--prefix',str(stage/'tools'),'--ignore-scripts','--no-audit','--no-fund',
            'esbuild@0.27.0',env=env,timeout=120)
        env['NODE_PATH']=str(stage/'tools/node_modules')
        run(str(node),str(stage/'scripts/build-client.cjs'),env=env,timeout=90)
        if args.resources:
            program='''import {pathToFileURL} from "node:url";
const root=process.argv[1],mod=await import(pathToFileURL(root+"/client-update.mjs"));
const update=mod.clientUpdate(root,{},null);
update.serve({method:"GET",headers:{host:"skyarcade-check.local"}},{
 writeHead(code){if(code!==200)throw Error("external ZIP metadata is incomplete");},end(){}
},"/preload/release.json");'''
            run(str(node),'--input-type=module','-e',program,str(stage),
                env={**env,'SKY_RESOURCE_RELEASE':str(stage/'resource-release.json')},timeout=15)
        patches.append(('client-dist.json',(stage/'client-dist.json').read_bytes(),filedata(ROOT/'client-dist.json')))
        if guard()!=pid or any(filedata(ROOT/n)!=old for n,_,old in patches):
            raise RuntimeError('构建期间线上文件或进程改变，请重新运行；未动服务。')
        if any(hashlib.sha256((ROOT/p).read_bytes()).digest()!=digest for p,digest in preserved.items()):
            raise RuntimeError('构建期间资源清单改变，请重新运行；未动服务。')
        if not args.apply:
            print('预检通过：源码基线、原资源清单和前端构建已验证；未停服。')
            return
        run('sudo','-v')
        backup=Path(tempfile.mkdtemp(prefix=TARGET[:7]+'-',dir=backup_root))
        for n,_,(data,mode) in patches:
            if data is not None:
                (backup/n).parent.mkdir(parents=True,exist_ok=True)
                put(backup/n,data,mode)
        (backup/'absent.json').write_text(json.dumps([n for n,_,(data,_) in patches if data is None]))
        print('旧版已备份：'+str(backup),flush=True)
        for s in (signal.SIGHUP,signal.SIGTERM): signal.signal(s,fail_signal)
        try:
            run('sudo','-n','systemctl','stop',UNIT,timeout=45)
            for n,data,(_,mode) in patches: put(ROOT/n,data,mode)
            run('sudo','-n','systemctl','start',UNIT,timeout=45)
            end=time.monotonic()+28
            while True:
                try:
                    verify(stage)
                    break
                except Exception:
                    if time.monotonic()>=end: raise
                    time.sleep(1)
        except BaseException:
            print('上线验证失败，恢复旧代码，旧资源和数据库不回滚。',flush=True)
            run('sudo','-n','systemctl','stop',UNIT,timeout=45)
            for n,_,(data,mode) in patches: put(ROOT/n,data,mode)
            run('sudo','-n','systemctl','start',UNIT,timeout=45)
            print('旧版服务已重新启动。',flush=True)
            raise
        print('发布成功：'+TARGET[:7]+'；首页、手机提示、维护状态、世界时间、图标、海报、任务 API 及地面站已检查。')

if __name__=='__main__':
    main()
