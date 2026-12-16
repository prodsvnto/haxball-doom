# Uso: python3 tools/prune_freedoom.py freedoom1.wad freedoom1-lite.wad
# freedoom1.wad: de https://github.com/freedoom/freedoom/releases/download/v0.13.0/freedoom-0.13.0.zip
# Lee p_switch.c y p_spec.c de engine/doomgeneric (correr antes engine/build.sh).
# Crea un IWAD reducido de Freedoom: solo episodio 1, sin sonido/música, y sin texturas/parches que E1 no usa.
import struct,re,sys,zlib
src,dst=sys.argv[1],sys.argv[2]
import os
SRC=sys.argv[3] if len(sys.argv)>3 else os.path.join(os.path.dirname(__file__),'..','engine','doomgeneric','doomgeneric')+'/'
d=open(src,'rb').read(); n,ofs=struct.unpack('<ii',d[4:12])
L=[]
for i in range(n):
  p,s,nm=struct.unpack('<ii8s',d[ofs+i*16:ofs+i*16+16]); L.append([nm.rstrip(b'\0').decode().upper(),d[p:p+s]])
mapl={'THINGS','LINEDEFS','SIDEDEFS','VERTEXES','SEGS','SSECTORS','NODES','SECTORS','REJECT','BLOCKMAP'}
# 1) filtrar mapas E2-E4, sonido y música
keep=[]; skip=False
for nm,b in L:
  m=re.match(r'E(\d)M\d$',nm)
  if m: skip = m.group(1)!='1'
  elif nm not in mapl: skip=False
  if skip: continue
  if nm[:2] in('DS','DP') or nm.startswith('D_'): b=b''  # el motor busca los nombres, pero sin audio no se usan
  keep.append([nm,b])
demo1=[b for nm,b in keep if nm=='DEMO1'][0]
for k in keep:
  if k[0] in('DEMO2','DEMO3','DEMO4'): k[1]=demo1  # las demos originales usan episodios que quitamos
get=lambda name:[b for nm,b in keep if nm==name]
# 2) texturas usadas
s8=lambda b:b.rstrip(b'\0').decode('latin1').upper()
used=set()
for sd in get('SIDEDEFS'):
  for i in range(0,len(sd),30):
    for o in (4,12,20): used.add(s8(sd[i+o:i+o+8]))
used|={'SKY1','SKY2','SKY3','SKY4'}
sw=open(SRC+'p_switch.c').read()
for a,b,ep in re.findall(r'\{\s*"(\w+)",\s*"(\w+)",\s*(\d)\s*\}',sw):
  if int(ep)<=2: used|={a.upper(),b.upper()}
anims=re.findall(r'\{\s*true,\s*"(\w+)",\s*"(\w+)"',open(SRC+'p_spec.c').read())
def parse_tex(b):
  cnt=struct.unpack('<i',b[:4])[0]; offs=struct.unpack('<%di'%cnt,b[4:4+4*cnt]); out=[]
  for o in offs:
    name=s8(b[o:o+8]); pc=struct.unpack('<h',b[o+20:o+22])[0]
    out.append((name,b[o:o+22+10*pc],[struct.unpack('<h',b[o+22+10*k+4:o+22+10*k+6])[0] for k in range(pc)]))
  return out
texlumps=[nm for nm,_ in keep if nm in('TEXTURE1','TEXTURE2')]
alltex=[]; 
for t in texlumps: alltex+= [(t,)+x for x in parse_tex(get(t)[0])]
names=[x[1] for x in alltex]
for end,start in anims:  # mantener rangos completos de animación
  if start.upper() in used and start.upper() in names and end.upper() in names:
    i0,i1=names.index(start.upper()),names.index(end.upper())
    used|=set(names[min(i0,i1):max(i0,i1)+1])
used.discard('-')
# primer textura de TEXTURE1 es "nula" en Doom: siempre mantenerla
first=names[0]; used.add(first)
pn=get('PNAMES')[0]; pcount=struct.unpack('<i',pn[:4])[0]; pnames=[s8(pn[4+8*i:12+8*i]) for i in range(pcount)]
usedpatch=set()
newtex={}
for t in texlumps:
  ent=[x for x in alltex if x[0]==t and x[1] in used]
  for x in ent: usedpatch|={pnames[k] for k in x[3]}
  hdr=struct.pack('<i',len(ent)); base=4+4*len(ent); body=b''; offs=[]
  for x in ent: offs.append(base+len(body)); body+=x[2]
  newtex[t]=hdr+struct.pack('<%di'%len(ent),*offs)+body
# 3) reconstruir: reemplazar TEXTUREx y quitar parches sin uso (dentro de P_START..P_END)
final=[]; inP=False; dropped=0
for nm,b in keep:
  if nm in('P_START','PP_START'): inP=True
  elif nm in('P_END','PP_END'): inP=False
  elif inP and not nm.endswith('_START') and not nm.endswith('_END') and nm not in usedpatch: dropped+=1; continue
  if nm in newtex: b=newtex[nm]
  final.append((nm,b))
out=bytearray(b'IWAD'+struct.pack('<ii',len(final),0)); dirs=b''
for nm,b in final:
  dirs+=struct.pack('<ii8s',len(out) if b else 0,len(b),nm.encode()); out+=b
struct.pack_into('<i',out,8,len(out)); out+=dirs
open(dst,'wb').write(out)
print('texturas',len(alltex),'->',sum(1 for x in alltex if x[1] in used),'| parches quitados',dropped,'|',round(len(out)/1e6,2),'MB, gzip',round(len(zlib.compress(bytes(out),9))/1e6,2),'MB')
