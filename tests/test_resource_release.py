"""Exercise the release CLI without user assets, network or a real server."""
import hashlib
import json
from pathlib import Path
from runpy import run_path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from zipfile import ZipFile

ROOT=Path(__file__).resolve().parents[1]
ENTRY=ROOT/'scripts/build-resource-release.py'

class ReleaseTests(unittest.TestCase):
    def setUp(self):
        self.scratch=TemporaryDirectory()
        self.addCleanup(self.scratch.cleanup)
        self.home=Path(self.scratch.name)
        self.project=self.home/'模拟 项目'
        self.public=self.home/'本地 资源'
        (self.project/'public').mkdir(parents=True)
        self.write(self.project/'public/main.mjs',b"import '/vendor/addons/loaders/X.js';\n")
        for name in ('three.module.js','three.core.js'):
            self.write(self.project/'node_modules/three/build'/name,b'// Three fixture')
        for name in ('examples/jsm/objects/Sky.js','examples/jsm/shared/Y.js'):
            self.write(self.project/'node_modules/three'/name,b'// Three addon fixture')
        self.write(self.project/'node_modules/three/examples/jsm/loaders/X.js',b"import '../shared/Y.js';\n")
        self.write(self.project/'node_modules/@dimforge/rapier3d-compat/dist/rapier.mjs',b'// Rapier fixture')
        for fname in ('MenuPage_Background.mp4','Takeoff.mp4','Closer [LvUsP58IkWU].mp3'):
            self.write(self.public/'assets/menu'/fname,b'fixture media')
        for fname in ('jsbsim.mjs','jsbsim.wasm'):
            self.write(self.public/'fdm'/fname,b'fixture fdm')
        self.asset=self.public/'assets/game.bin'
        self.write(self.asset,b'original A')
        self.retired=self.public/'assets/retired.bin'
        self.write(self.retired,b'retired file')
        self.write(self.public/'assets/models/pine_tree_01/pine_tree_01.bin',b'excluded old pine')
        self.write(self.public/'assets/models/village-kit/pine.glb',b'compact pine')

    def write(self,path,data):
        path.parent.mkdir(parents=True,exist_ok=True)
        path.write_bytes(data)

    def invoke(self,*args,ok=True):
        p=subprocess.run([sys.executable,str(ENTRY),*map(str,args)],capture_output=True,text=True,encoding='utf8',
                         env={**__import__('os').environ,'PYTHONUTF8':'1'})
        self.assertEqual(p.returncode==0,ok,p.stdout+p.stderr)
        return p.stdout+p.stderr

    def version(self,path):
        return json.loads((path/'links.json').read_text())['target']

    def build(self,name,*options,ok=True):
        out=self.home/name
        msg=self.invoke('build','--project',self.project,'--asset-root',self.public,'--out',out,*options,ok=ok)
        return out,msg

    def history(self,*paths):
        folder=self.home/'history'
        folder.mkdir(exist_ok=True)
        versions=[self.version(p) for p in paths]
        (folder/'versions.json').write_text(json.dumps({'current':versions[-1],'supported':versions}))
        for ver,p in zip(versions,paths):
            shutil.copyfile(p/'deploy/catalog.js',folder/(ver+'.js'))
        return folder

    def finalize(self,out):
        file=out/'links.json'
        values=json.loads(file.read_text())
        values['full']['url']='https://cdn-fixture.test/full/'+values['target']
        for version,item in values['deltas'].items():
            item['url']='https://cdn-fixture.test/delta/'+version+'/'+values['target']
        file.write_text(json.dumps(values))
        self.invoke('configure',out)

    def test_first_install_empty_history_and_missing_mirror_links(self):
        a,_=self.build('A','--first-release')
        self.assertEqual(len(list((a/'zip').glob('*.zip'))),1)
        self.assertEqual({p.name for p in (a/'deploy').iterdir()},{'catalog.js','parts.js','resource-release.json'})
        raw=(a/'deploy/catalog.js').read_text()
        self.assertNotIn('pine_tree_01',raw)
        self.assertIn('/assets/models/village-kit/pine.glb',raw)
        self.assertIn('/vendor/addons/shared/Y.js',raw)
        self.assertIn('Enter a real external HTTPS',self.invoke('check',a,ok=False))
        self.finalize(a)
        self.invoke('check',a)
        self.assertFalse((self.project/'public/preload').exists())
        self.assertFalse((a/'SkyArcade.pak').exists())

    def test_skipped_versions_zip_content_and_server_preflight(self):
        a,_=self.build('A','--first-release')
        self.write(self.asset,b'content added in B')
        self.write(self.public/'assets/a2b.bin',b'new in B')
        b,_=self.build('B','--history',self.history(a))
        self.write(self.public/'assets/b2c.bin',b'new in C')
        self.retired.unlink()
        history=self.history(a,b)
        _,msg=self.build('C-bad','--history',history,ok=False)
        self.assertIn('Missing published assets: /assets/retired.bin',msg)
        c,_=self.build('C','--history',history,'--allow-remove','/assets/retired.bin')
        sources=[self.version(a),self.version(b)]
        manifest=c/'deploy/resource-release.json'
        index=json.loads(manifest.read_text())
        self.assertEqual(set(index['deltas']),set(sources))
        self.assertEqual(index['deltas'][sources[0]]['paths'],['/assets/a2b.bin','/assets/b2c.bin','/assets/game.bin'])
        self.assertEqual(index['deltas'][sources[1]]['paths'],['/assets/b2c.bin'])
        for v,expected in zip(sources,[b'new in Bnew in Ccontent added in B',b'new in C']):
            with ZipFile(c/'zip'/index['deltas'][v]['archive']['name']) as z:
                self.assertEqual(z.read('delta.pak'),expected)
        self.finalize(c)
        self.invoke('check',c)
        pkg=run_path(str(ROOT/'deploy/publish-hk-launcher.py'))
        self.assertEqual(set(pkg['asset_files'](c/'deploy')),
                         {'public/preload/catalog.js','public/preload/parts.js','resource-release.json'})
        if shutil.which('node'):
            (c/'public/preload').mkdir(parents=True)
            (c/'public/index.html').write_text('<meta charset="utf-8">')
            shutil.copyfile(c/'deploy/catalog.js',c/'public/preload/catalog.js')
            loader=(ROOT/'client-update.mjs').as_uri()
            program=(
                'const {clientUpdate}=await import(process.argv[1]);'
                'const update=clientUpdate(process.argv[2],{},null);'
                'let status;update.serve({method:"GET",headers:{host:"34.92.37.187"}},'
                '{writeHead(c){status=c;return this;},end(body){console.log(JSON.stringify({status,body:body&&JSON.parse(body)}));}},'
                '"/preload/release.json");'
            )
            def serve():
                raw=subprocess.check_output(['node','--input-type=module','-e',program,loader,str(c)],
                    env={**__import__('os').environ,'SKY_RESOURCE_RELEASE':str(manifest)},encoding='utf8')
                return json.loads(raw)
            response=serve()
            self.assertEqual(response['status'],200)
            self.assertNotEqual(response['body']['deltas'][sources[0]]['url'],response['body']['deltas'][sources[1]]['url'])
            finalized=manifest.read_text()
            broken=json.loads(finalized)
            broken['full']['url']=''
            manifest.write_text(json.dumps(broken))
            self.assertEqual(serve()['status'],503)
            manifest.write_text(finalized)
        index=json.loads(manifest.read_text())
        del index['deltas'][sources[0]]
        manifest.write_text(json.dumps(index))
        self.assertIn('Missing or extra direct upgrade entries',self.invoke('check',c,ok=False))

    def test_history_coverage_unchanged_and_archive_tamper(self):
        a,_=self.build('A','--first-release')
        h=self.history(a)
        same,msg=self.build('unchanged','--history',h)
        self.assertIn('Resources unchanged',msg)
        self.assertFalse(same.exists())
        (h/(self.version(a)+'.js')).unlink()
        out,msg=self.build('invalid','--history',h,ok=False)
        self.assertIn('History coverage mismatch',msg)
        self.assertFalse(out.exists())
        self.finalize(a)
        z=next((a/'zip').glob('*.zip'))
        with z.open('ab') as out:out.write(b'injected')
        self.assertIn('Full ZIP metadata mismatch',self.invoke('check',a,ok=False))

    def test_removal_only_needs_no_direct_zip(self):
        a,_=self.build('A','--first-release')
        self.retired.unlink()
        b,_=self.build('B','--history',self.history(a),'--allow-remove','/assets/retired.bin')
        index=json.loads((b/'deploy/resource-release.json').read_text())
        self.assertEqual(index['deltas'],{})
        self.finalize(b)
        self.invoke('check',b)

if __name__=='__main__':
    unittest.main()
