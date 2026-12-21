"""Generates Project STARBASE M6-T2 vector UI sprites. No third-party art; all geometry is authored here."""
from PIL import Image, ImageDraw
import json, math, os, shutil
ROOT=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT=os.path.join(ROOT,'Assets/_Project/Resources/UI')
SS=4
CYAN=(110,203,245); GREEN=(114,216,139); GOLD=(244,197,83); DARK=(11,22,36); INK=(5,16,28)

def rgba(h,a=255):
    h=h.lstrip('#'); return (int(h[0:2],16),int(h[2:4],16),int(h[4:6],16),a)
def chamfer(w,h,c):
    return [(0,0),(w-c,0),(w,c),(w,h),(c,h),(0,h-c)]
def card(w,h,fill,outline,cut=26,border=2,glow=True,w2=None):
    W,H=w*SS,h*SS; im=Image.new('RGBA',(W,H),(0,0,0,0)); d=ImageDraw.Draw(im)
    pts=[(x*SS,y*SS) for x,y in chamfer(w,h,cut)]; d.polygon(pts,fill=fill)
    # thin edge along silhouette; omit anti-aliased outer halo in slices to avoid seams
    d.line(pts+[pts[0]],fill=outline,width=border*SS,joint='curve')
    # little corner accents for industrial character
    if glow:
        ax,ay=(w-cut)*SS,0; d.line([(ax-28*SS,0),(ax,0),(w*SS,cut*SS)],fill=outline,width=border*SS)
    return im.resize((w,h),Image.Resampling.LANCZOS)
def pill(w,h,fill,outline,border=2):
    W,H=w*SS,h*SS; im=Image.new('RGBA',(W,H),(0,0,0,0)); d=ImageDraw.Draw(im)
    d.rounded_rectangle((border*SS//2,border*SS//2,W-border*SS//2-1,H-border*SS//2-1),radius=H//2-border*SS//2,fill=fill,outline=outline,width=border*SS)
    return im.resize((w,h),Image.Resampling.LANCZOS)
def solid(w,h,fill,radius=0):
    W,H=w*SS,h*SS; im=Image.new('RGBA',(W,H),fill); d=ImageDraw.Draw(im)
    if radius:
        mask=Image.new('L',(W,H),0); ImageDraw.Draw(mask).rounded_rectangle((0,0,W-1,H-1),radius=radius*SS,fill=255); im.putalpha(mask)
    return im.resize((w,h),Image.Resampling.LANCZOS)
sprites={}; manifest=[]
def add(name,im,border):
    global next_y
    W,H=im.size; x=8; y=8
    # simple shelf packer
    for (sy,sh,right) in shelves:
        if H<=sh and right+W+8<=1024:
            px=right; py=sy; break
    else:
        px=8; py=next_y; shelves.append([py,H,px+W+8]); next_y=py+H+8
        if next_y>1010: raise RuntimeError('atlas overflow')
    atlas.paste(im,(px,py),im)
    for s in shelves:
        if s[0]==py and s[2]<=px+W+8: s[2]=px+W+8
    manifest.append({'name':name,'x':px,'y':1024-py-H,'w':W,'h':H,'border':border})
atlas=Image.new('RGBA',(1024,1024),(0,0,0,0)); shelves=[]; next_y=8
# glass cards / tabs / buttons
add('ui_card_cyan',card(136,136,*[rgba('#0B1624'),rgba('#6ECBF5')]),44)
add('ui_card_green',card(136,136,rgba('#0C1D22'),rgba('#72D88B')),44)
add('ui_card_gold',card(136,136,rgba('#171B20'),rgba('#F4C553')),44)
add('ui_card_gray',card(136,136,rgba('#0E1928'),rgba('#2B4258'),glow=False),44)
add('ui_card_plain',card(136,136,rgba('#0D1A2B'),rgba('#193047'),glow=False,cut=22),42)
add('ui_tab_active',card(140,88,rgba('#6ECBF5'),rgba('#A9E4FF'),cut=18,glow=False),34)
add('ui_tab_idle',card(140,88,rgba('#101E30'),rgba('#294765'),cut=18,glow=False),34)
add('ui_button_green',card(136,92,rgba('#72D88B'),rgba('#B5FFD0'),cut=18,glow=False),34)
add('ui_button_cta',card(136,92,rgba('#72D88B'),rgba('#C6FFD8'),cut=20,glow=True),34)
add('ui_button_blue',card(136,92,rgba('#6ECBF5'),rgba('#B8ECFF'),cut=18,glow=False),34)
add('ui_button_dark',card(136,92,rgba('#11263C'),rgba('#346587'),cut=18,glow=False),34)
add('ui_button_gold',card(136,92,rgba('#F4C553'),rgba('#FFE9A8'),cut=18,glow=False),34)
add('ui_pill',pill(132,64,rgba('#0D2135'),rgba('#356481'),2),32)
add('ui_pill_green',pill(132,64,rgba('#102B27'),rgba('#72D88B'),2),32)
add('ui_pill_gold',pill(132,64,rgba('#2A2413'),rgba('#F4C553'),2),32)
add('ui_pill_red',pill(132,64,rgba('#311820'),rgba('#FF6B6B'),2),32)
add('ui_pill_active',pill(132,64,rgba('#6ECBF5'),rgba('#B8ECFF'),2),32)
add('ui_circle',pill(96,96,rgba('#10283C'),rgba('#3D7399'),2),48)
add('ui_circle_dashed',pill(128,128,rgba('#0A1727'),rgba('#2D5877'),2),64)
add('ui_square',solid(32,32,rgba('#FFFFFF')),0)
add('ui_bar_track',solid(64,20,rgba('#122338')),9)
add('ui_bar_cyan',solid(64,20,rgba('#6ECBF5')),9)
add('ui_bar_green',solid(64,20,rgba('#72D88B')),9)
add('ui_bar_gold',solid(64,20,rgba('#F4C553')),9)

# ---- original line icons, rendered at 4x ----
def icon(drawfn,name='',size=128):
    W=size*SS; im=Image.new('RGBA',(W,W),(0,0,0,0)); d=ImageDraw.Draw(im); s=W/128.0
    def P(pts): return [(x*s,y*s) for x,y in pts]
    def L(pts,fill=(255,255,255,255),w=6,joint='curve'):
        d.line(P(pts),fill=fill,width=int(w*s),joint=joint)
    def E(box,outline=(255,255,255,255),w=6): d.ellipse(tuple(int(v*s) for v in box),outline=outline,width=int(w*s))
    def R(box,r=8,outline=(255,255,255,255),w=6): d.rounded_rectangle(tuple(int(v*s) for v in box),radius=int(r*s),outline=outline,width=int(w*s))
    drawfn(d,L,E,R,P,s); return im.resize((size,size),Image.Resampling.LANCZOS)
def avatar(d,L,E,R,P,s):
    E((40,20,88,68),w=7); d.arc(tuple(int(v*s) for v in (20,74,108,132)),180,360,fill='white',width=int(7*s)); L([(24,116),(104,116)],w=7)
def rocket(d,L,E,R,P,s):
    L([(64,12),(87,42),(87,82),(104,108),(82,102),(64,112),(46,102),(24,108),(41,82),(41,42),(64,12)],w=7); E((52,42,76,66),w=6); L([(52,90),(64,98),(76,90)],w=5); L([(52,114),(52,126)],w=6); L([(76,114),(76,126)],w=6)
def science(d,L,E,R,P,s):
    L([(40,22),(88,22),(64,62),(40,22)],w=7); L([(40,22),(64,62),(88,22)],w=6); L([(24,106),(52,62),(76,62),(104,106),(24,106)],w=7); L([(42,86),(86,86)],w=5); E((58,74,66,82),w=3); E((74,94,80,100),w=3)
def cash(d,L,E,R,P,s):
    R((12,28,116,100),r=10,w=7); E((48,46,80,78),w=6); L([(27,62),(34,62)],w=6); L([(94,62),(101,62)],w=6); L([(64,54),(64,68)],w=5)
def orbit(d,L,E,R,P,s):
    E((24,24,96,96),w=7); d.ellipse(tuple(int(v*s) for v in (12,44,116,84)),outline='white',width=int(6*s)); E((88,26,106,44),w=0) if False else d.ellipse(tuple(int(v*s) for v in (89,29,105,45)),fill='white'); L([(34,86),(46,72),(61,69),(81,73),(96,62)],w=5); L([(63,24),(63,96)],w=4); L([(24,62),(98,62)],w=4)
def flask(d,L,E,R,P,s):
    L([(46,16),(82,16)],w=7); L([(53,16),(53,50),(24,106),(24,112),(104,112),(104,106),(75,50),(75,16)],w=7); L([(38,84),(90,84)],w=5); E((52,66,61,75),w=3); E((68,94,78,104),w=4); E((80,56,86,62),w=3)
def terminal(d,L,E,R,P,s):
    R((12,20,116,106),r=10,w=7); L([(26,50),(50,67),(26,83)],w=7); L([(58,83),(98,83)],w=7); L([(84,38),(94,38)],w=6)
def gift(d,L,E,R,P,s):
    R((20,52,108,108),r=5,w=7); R((12,36,116,58),r=4,w=7); L([(64,38),(64,108)],w=7); L([(64,38),(42,32),(32,20),(48,16),(64,38)],w=6); L([(64,38),(86,32),(96,20),(80,16),(64,38)],w=6)
def speed(d,L,E,R,P,s):
    L([(16,28),(54,64),(16,100)],w=10); L([(52,28),(90,64),(52,100)],w=10)
def wrench(d,L,E,R,P,s):
    L([(30,98),(80,48)],w=12); d.arc(tuple(int(v*s) for v in (62,14,112,64)),-50,220,fill='white',width=int(8*s)); d.ellipse(tuple(int(v*s) for v in (28,94,40,106)),fill='white')
def timer(d,L,E,R,P,s):
    E((20,30,108,118),w=7); L([(52,14),(76,14)],w=8); L([(64,14),(64,30)],w=7); L([(64,74),(64,52)],w=8); L([(64,74),(86,86)],w=7); L([(98,38),(108,28)],w=7)
def recovery(d,L,E,R,P,s):
    d.arc(tuple(int(v*s) for v in (22,24,106,108)),-60,230,fill='white',width=int(8*s)); L([(96,22),(102,52),(74,48)],w=8); L([(40,108),(56,90),(82,94)],w=7)
def play(d,L,E,R,P,s):
    E((14,14,114,114),w=7); d.polygon(P([(52,38),(52,90),(92,64)]),fill='white')
def settings(d,L,E,R,P,s):
    pts=[]
    for i in range(24):
        a=2*math.pi*i/24; rr=50 if i%3==0 else 40
        if i%3==1: rr=48
        pts.append((64+rr*math.cos(a),64+rr*math.sin(a)))
    d.line(P(pts+[pts[0]]),fill='white',width=int(6*s),joint='curve'); E((44,44,84,84),w=7)
for name,fn in [('icon_avatar',avatar),('icon_rocket',rocket),('icon_science',science),('icon_cash',cash),('icon_orbit',orbit),('icon_flask',flask),('icon_terminal',terminal),('icon_gift',gift),('icon_speed',speed),('icon_wrench',wrench),('icon_timer',timer),('icon_recovery',recovery),('icon_play',play),('icon_settings',settings)]:
    add(name,icon(fn),0)
atlas.save(os.path.join(OUT,'StarbaseUiAtlas.png'))
json.dump(manifest,open(os.path.join(OUT,'StarbaseUiAtlas.json'),'w'),indent=2)
print('atlas sprites',len(manifest),'shelves',len(shelves),'next_y',next_y)
# orbital hero: crop the clean M6-T1 authored render to its luminous content band, then compose as a portrait panel texture
src=Image.open(os.path.join(ROOT,'docs/evidence/m6-t1-orbit-earth-station.png')).convert('RGB')
# clean orbit capture: earth glow occupies center/upper-middle; crop a wide band and resize to 960x1100
crop=src.crop((145,820,2015,1920)).resize((850,500),Image.Resampling.LANCZOS)
crop.save(os.path.join(OUT,'OrbitHero.jpg'),quality=92,subsampling=1)
