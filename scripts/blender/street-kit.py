"""Street-level extensions for the village kit. Blender 4.3, metres, origin at the
street wall. Positive depth comes TOWARD the street (model -Z). See SCENERY_ASSETS.md.
"""
import sys
import math
import random
import runpy
from pathlib import Path
import bpy

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
from street_atlas import PRINTS
kit = runpy.run_path(str(ROOT / 'village-kit.py'))
Mesh = kit['Mesh']
sheet, output = sys.argv[-2:]
rng = random.Random(126)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 16
scene.world = bpy.data.worlds.new('Ambient')
scene.world.light_settings.distance = .7
material = bpy.data.materials.new('Street')
material.use_nodes = True
nodes = material.node_tree.nodes
bsdf = nodes.get('Principled BSDF')
bsdf.inputs['Roughness'].default_value = .76
im = nodes.new('ShaderNodeTexImage')
im.image = bpy.data.images.load(str(Path(sheet).resolve()))
material.node_tree.links.new(im.outputs['Color'], bsdf.inputs['Base Color'])
M = Mesh()
iron, mint, ochre, rust, chalk = '333b39','47776b','d3a04c','983f30','ede3ce'


def box(k,x,y,d,w,h,t):
    M.box(k,(x,y,-d),(w,h,t))


def pipe(k,a,b,r,n=7):
    M.cyl(k,(*a[:2],-a[2]),(*b[:2],-b[2]),r,seg=n,caps=k)


def print_face(k,x,y,d,w,h):
    # Clockwise in model XY. +X reads to the left when facing the wall.
    M.face(k,[(x+w/2,y-h/2,-d),(x+w/2,y+h/2,-d),(x-w/2,y+h/2,-d),(x-w/2,y-h/2,-d)],
           [(0,0),(0,1),(1,1),(1,0)])


def plaque(k,x,y,d,w,h):
    box(iron,x,y,d+.021,w+.035,h+.035,.056)
    print_face(k,x,y,d+.052,w,h)


def emit(name):
    """Collapse the material palette to vertex colour and one shared print atlas."""
    global M
    me = bpy.data.meshes.new(name)
    me.from_pydata([(x,-z,y) for x,y,z in M.verts],[],[q[0] for q in M.faces])
    layer = me.uv_layers.new(name='UVMap')
    me.materials.append(material)
    ob = bpy.data.objects.new(name,me)
    scene.collection.objects.link(ob)
    kit['bake'](ob,None)
    col = me.color_attributes['Col']
    for poly,(_,uv,mi,smooth) in zip(me.polygons,M.faces):
        k = M.mats[mi]
        printed = k in PRINTS
        x,y,w,h = PRINTS[k if printed else 'paint']
        rgb = [1]*3 if printed else [(int(k[i:i+2],16)/255)**2.2 for i in (0,2,4)]
        poly.use_smooth = smooth
        for li,(u,v) in zip(poly.loop_indices,uv):
            if not printed:
                u,v = .5+.45*math.sin(u*4),.5+.4*math.sin(v*12)
            layer.data[li].uv = ((x+3+u*(w-6))/2048, 1-(y+3+(1-v)*(h-6))/1024)
        for vi in poly.vertices:
            shade = .47+.53*col.data[vi].color[0]
            col.data[vi].color = (*[c*shade for c in rgb],1)
    print(name,len(me.vertices),'vertices',flush=True)
    M = Mesh()


def fruit(x,y,d,r,k):
    # Rings with a small depression at the stem.
    circles = [[(x+r*a*math.cos(i*math.pi/3),y+r*b,-d+r*a*math.sin(i*math.pi/3))
                for i in range(6)] for a,b in ((.66,-.6),(1,.1),(.69,.74))]
    for i in range(6):
        j=(i+1)%6
        for l,h in zip(circles,circles[1:]):
            M.face(k,[l[i],h[i],h[j],l[j]],[(0,0)]*4,True)
        M.tri(k,circles[2][i],(x,y+r*.59,-d),circles[2][j],n=(0,1,0))


def planter():
    # Geraniums, folded leaves and trailing stems, supported on forged brackets.
    for x in [-.31,.31]:
        pipe(iron,(x,-.36,0),(x,-.16,.31),.013)
        box(iron,x,-.17,.17,.035,.035,.36)
    box('863e29',0,-.083,.214,.92,.15,.214)
    box('b56747',0,-.017,.214,.96,.052,.252)
    box('453324',0,.011,.214,.905,.018,.218)
    for i in range(15):
        x=(i-7)*.058
        d=rng.uniform(.14,.32)
        high=rng.uniform(.094,.29)
        pipe('485337',(x,0,d),(x+.018,high,d+.02),.006,4)
        for j in range(6):
            a=rng.random()*6.28
            dx,dz=math.cos(a)*.09,math.sin(a)*.09
            v=rng.uniform(.025,high)
            point=(x+dx,v+rng.uniform(-.1,.05),-d+dz)
            for s in (-1,1):
                M.tri(rng.choice(['436232','6c893e','395326','7e923f']),
                      (x,v,-d),point,(x+.62*dx+s*dz*.48,v+.035,-d+.62*dz-s*dx*.48),n=(0,1,0))
        if i%3!=1:
            for j in range(5):
                a=j*1.257
                fruit(x+.024*math.sin(a),high+.01*(j%2),d+.025*math.cos(a),.027,
                      rng.choice(['cc2b38','df4243','a5162c','ee6553']))
    emit('geranium')


def condenser():
    box('c8c4b5',0,0,.2,.82,.52,.32)
    for x in (-.27,.27):
        box(iron,x,-.28,.2,.04,.04,.41)
        pipe(iron,(x,-.51,.01),(x,-.28,.31),.014)
    pipe('333637',(.12,0,.355),(.12,0,.37),.214,24)
    for i in range(13):
        y=(i-6)*.031
        w=math.sqrt(.214**2-y*y)
        pipe('aea99d',(.12-w,y,.38),(.12+w,y,.38),.006,4)
    pipe('b6b5ac',(.12,0,.375),(.12,0,.396),.051,12)
    box('436886',-.265,.15,.367,.18,.046,.014)
    pipe('c1b5a0',(-.4,-.12,.15),(-.59,-.16,.12),.029)
    pipe('c1b5a0',(-.59,-.16,.12),(-.61,-.61,0),.029)
    emit('condenser')


def market():
    box('244b46',0,3.805,.225,12.58,.78,.069)
    for s in (-1,1):
        box(ochre,s*4.97,3.83,.269,2.4,.026,.016)
    plaque('grocer',0,3.553,1.65,7.38,.565)
    for x in [-3.3,0,3.3]:
        pipe(iron,(x,3.44,1.34),(x,3.77,1.65),.024)
    # Extend the metal doors with kick plates, narrow seals and a centre stile.
    for s in [-1,1]:
        box('466864',s*.495,.957,-.051,.88,.836,.032)
        box('23433e',s*.495,.957,-.033,.768,.707,.018)
        box('9b998c',s*.495,.646,-.019,.806,.126,.012)
        box('324944',s*.061,1.75,-.042,.101,2.42,.056)
        for x in [.98,.516]:
            box('42615e',s*x,2.914,-.051,.085 if x==.98 else .82,.094,.038)
    box(iron,0,3.21,.67,1.25,.083,.225)
    box(chalk,0,3.157,.67,1.18,.04,.17)
    # Two canvas sun shades, folded valance and steel projecting arms.
    for cx in (-5.2,5.2):
        for s in (-1,1):
            x=cx+s*1.55
            pipe(iron,(x,2.26,0),(x,2.73,1.17),.019)
            pipe(iron,(x,3.19,0),(x,2.73,1.17),.022)
        pipe(iron,(cx-1.7,2.73,1.17),(cx+1.7,2.73,1.17),.017)
        for i in range(17):
            x=cx-1.7+i*.2
            k=mint if i%2==0 else chalk
            for j in range(3):
                def edge(t):
                    return 3.24-.5*t-.052*math.sin(t*math.pi),-.02-1.17*t
                a,b=edge(j/3),edge((j+1)/3)
                M.quad(k,(x,*a),(x+.2,*a),(x+.2,*b),(x,*b),n=(0,1,0),cell=None)
            for j in range(4):
                def hem(t):return (x+t*.2,2.62-.055*math.sin(t*math.pi),-1.19)
                M.quad(k,(x+j*.05,2.74,-1.19),(x+(j+1)*.05,2.74,-1.19),hem((j+1)/4),hem(j/4),n=(0,0,-1),cell=None)
        # Low slatted produce stand on the existing front platform.
        x=cx*.405
        for s in [-1,1]:
            for d in [.19,.79]:
                box(iron,x+s*.62,.877,d,.045,.754,.045)
        box('725842',x,1.16,.49,1.35,.06,.68)
        for j in (-1,1):
            u=x+j*.325
            box('725842',u,1.23,.49,.62,.09,.57)
            for a in (1.25,1.342):
                for s in (-1,1):
                    box('bb905c',u+s*.3,a,.49,.035,.075,.6)
                    box('b78a57',u,a,.49+s*.28,.62,.075,.03)
                print_face('boards',u,a,.788,.62,.075)
            colors = (['c84828','a7321e','cf5d21'] if j==1 else ['92a23d','b0a942','beba47']) if x>0 else (['de8c24','ed952c'] if j==1 else ['812e45','672537'])
            for l in range(5):
                for m in range(4):
                    fruit(u+(l-2)*.105,1.369+rng.uniform(-.022,.022),.49+(m-1.5)*.123,.063,rng.choice(colors))
    plaque('hours',1.31,2.07,.01,.393,.55)
    print_face('bread',4.27,1.74,-.076,.76,1.064)
    print_face('concert',-5.94,1.77,-.076,.67,.938)
    for s in [-1,1]:
        pipe(iron,(s*.18,1.45,-.08),(s*.18,1.45,.022),.02)
        pipe(iron,(s*.18,1.95,-.08),(s*.18,1.95,.022),.02)
        pipe(chalk,(s*.18,1.39,.022),(s*.18,2.01,.022),.02)
    emit('market')


def entrance():
    plaque('entry',0,3.095,1.636,.76,.19)
    box('43494b',.91,1.99,.066,.19,.34,.095)
    box('171e1e',.91,2.09,.117,.144,.071,.015)
    for i in range(3):
        for j in range(4):
            box('aaaa99',.91+.043*(i-1),1.883+j*.043,.121,.029,.026,.018)
    for s in (-1,1):
        pipe(iron,(s*.185,1.62,-.084),(s*.185,1.62,.026),.018)
        pipe(iron,(s*.185,1.88,-.084),(s*.185,1.88,.026),.018)
        pipe(chalk,(s*.185,1.55,.026),(s*.185,1.95,.026),.018)
        box(mint,s*.372,1.194,-.054,.6,.69,.035)
        for y in (1.02,1.36):
            box('30564f',s*.372,y,-.032,.48,.227,.02)
    box(iron,0,2.99,.78,.41,.086,.18)
    box(chalk,0,2.93,.78,.36,.066,.14)
    emit('vestibule')


def notices():
    box(iron,0,0,.072,1.16,.84,.102)
    box('795d44',0,0,.13,1.092,.776,.02)
    box(mint,0,.45,.124,1.25,.07,.26)
    print_face('concert',.28,.025,.147,.439,.614)
    for i in range(4):
        print_face('notice',-.12-.236*(i%2),.17-i//2*.33,.148,.205,.287)
    emit('notices')


def cottage():
    # Small enamel post box and sloped lid.
    box(mint,0,0,.08,.36,.44,.145)
    box(iron,0,.133,.16,.275,.032,.018)
    box('507d72',0,.227,.092,.389,.04,.205)
    print_face('post',0,-.02,.157,.304,.076)
    pipe(iron,(0,-.149,.15),(0,-.149,.172),.018,9)
    emit('mailbox')
    # Painted wooden ornament with a pierced sunburst and dentils.
    for s in (-1,1):
        pipe(mint,(s*.75,.07,.066),(0,.346,.066),.027,4)
        box(mint,s*.619,-.762,.048,.046,1.408,.045)
    for j in range(8):
        a=j*math.pi/4
        pipe(mint,(0,.159,.065),(.105*math.cos(a),.159+.105*math.sin(a),.065),.018,4)
    for i in range(-6,7):
        box(mint,i*.105,-.013,.057,.05,.09,.036)
    box('3b635e',0,.038,.065,1.51,.055,.061)
    emit('fretwork')



def summer():
    # Vented cellar lights set in a low concrete surround on the plinth.
    box('a19c8e', 0,0,.046, 1.02,.43,.132)
    box('38454a', 0,0,.12, .92,.33,.028)
    box('253333', 0,.032,.14, .84,.225,.022)
    for i in range(-3,4):
        box('647574', i*.11,0,.168,.014,.33,.022)
    box('c4bca5',0,-.208,.135,1.045,.05,.25)
    emit('cellar')

    # A galvanized downpipe. The player scales its straight run to the eaves.
    pipe('8b918a',(0,.32,.13),(0,14.47,.13),.077,10)
    pipe('8b918a',(0,.32,.13),(0,.17,.36),.078,10)
    pipe('8b918a',(0,14.43,.13),(0,14.7,.32),.079,10)
    for i in range(6):
        y=.58+i*2.68
        box(iron,0,y,.055,.20,.042,.11)
        pipe('636b69',(0,y-.034,.13),(0,y+.034,.13),.087,10)
    emit('rainpipe')

    # Sun-dried striped blanket folded over the rear parapet.
    for i in range(12):
        x=(i-5.5)*.092
        depth=.067+.012*math.sin(i*1.54)
        length=.72+.024*math.cos(i*.51)
        box('a95f51',x,-length*.5,depth,.093,length,.028)
        box('ae6857',x,.005,-.016,.093,.032,.20)
        for y in (-.105,-.15,-.59):
            box('e7d5b1',x,y,depth+.015,.093,.027,.005)
    emit('blanket')

    # A step-through bicycle parked parallel to a wall.
    rubber, alloy, paint='343432','bcb9ac','457883'
    def rod(a,b,r=.017,k=paint):
        pipe(k,(*a,.286),(*b,.286),r,6)
    for x in (-.53,.53):
        def rim(j):
            a=math.pi*j/10
            return x+.33*math.cos(a),.355+.33*math.sin(a)
        for i in range(20):
            rod(rim(i),rim(i+1),.025,rubber)
            if i%2==0: rod((x,.355),rim(i),.004,alloy)
    hub=(-.10,.30)
    for a,b in [((-.53,.355),hub),((-.53,.355),(-.22,.78)),((-.25,.92),hub),
                (hub,(.374,.708)),((-.19,.57),(.374,.78)),((.53,.355),(.33,.99))]:
        rod(a,b)
    box('594336',-.25,.93,.286,.235,.066,.153)
    pipe(iron,(-.10,.30,.245),(-.10,.30,.327),.099,12)
    rod((-.53,.38),(-.10,.38),.025,'71817b')
    rod((.33,.99),(.28,1.054),.018,alloy)
    pipe(alloy,(.28,1.054,.029),(.28,1.054,.543),.014)
    for d in (.029,.543):
        pipe(rubber,(.28,1.054,d),(.175,1.06,d),.023)
    emit('cycle')

    # Window-box scale beds for the narrow patches beside apartment paths.
    box('654d36',0,.095,0,2.24,.18,.73)
    for s in (-1,1):
        box('bab19e',0,.07,s*.375,2.32,.275,.06)
        box('b2ab99',s*1.13,.07,0,.06,.275,.7)
    for j in range(21):
        x=rng.uniform(-1.02,1.02)
        d=rng.uniform(-.27,.27)
        h=rng.uniform(.32,.61)
        pipe('567038',(x,.16,d),(x,h,d),.012,4)
        for s in (-1,1):
            pipe('70843b',(x,.24,d),(x+s*.1,.34,d+.04),.037,4)
        fruit(x,h,d,.068,rng.choice(['c45d49','d99c3d','e1be72','ab4949']))
    emit('marigolds')
    # Volunteer sapling with a bent leader and leaf pairs on alternate twigs.
    pipe('635646',(0,-.07,0),(.043,.86,-.04),.024,6)
    pipe('80694e',(.043,.86,-.04),(-.08,1.86,0),.015,5)
    for i in range(14):
        a=i*2.399
        u,v=math.cos(a),math.sin(a)
        y=.51+i*.093
        x=.043-.123*max(0,y-.86)
        length=.18+.33*math.sin((i+2)*math.pi/16)
        pipe('79654c',(x,y,-.03),(x+u*length,y+.32,v*length),.007,4)
        for j in range(6):
            t=.25+.15*j
            for s in (-1,1):
                p=x+u*length*t
                q=v*length*t-.03*(1-t)
                h=y+.32*t
                dx,dz=.048*u-.086*v*s,.048*v+.086*u*s
                tone=rng.choice(['657039','728443','869054','788441'])
                pts=[(p,h,-q),(p+dx*.5+dz*.32,h+.035,-q-dz*.5+dx*.32),
                     (p+dx,h+.023,-q-dz),(p+dx*.5-dz*.32,h+.035,-q-dz*.5-dx*.32)]
                M.face(tone,pts,[(0,0)]*4)
                M.face(tone,pts[::-1],[(0,0)]*4)
    emit('sapling')



market()
entrance()
condenser()
notices()
cottage()
planter()
summer()
for k,w,h in [('school',6,.74),('clinic',5.4,.64),('council',4.1,.51),('club',12.6,.78)]:
    plaque(k,0,0,0,w,h)
    emit(k)
for ob in scene.objects:
    ob.hide_render = False
bpy.ops.export_scene.gltf(filepath=str(Path(output).resolve()),export_format='GLB',export_yup=True,
                          export_vertex_color='ACTIVE',export_image_format='AUTO',export_materials='EXPORT')
