"""Render traced current-template scenes as editable RP 11 vector/text objects.
The seed contains only two primitives made in this session with Axure RP 11.
This is an observed binary format adapter, not an official Axure SDK.
No previous component library, screenshot, embedded HTML, UI or network is used.
"""
import argparse, copy, hashlib, json, math, os, re, sys, tempfile, uuid
from datetime import datetime, timezone
from pathlib import Path

ZERO='0'*32
CODES={'location':-1073741723,'size':-1073741719,'fill':-1073741817,
 'stroke':-1073741816,'strokeWidth':-1073741809,'radius':-1073741753,
 'opacity':-1073741754,'family':-1073741823,'fontSize':-1073741822,
 'fontWeight':-1073740823,'color':-1073741818,'lineHeight':-1073741804,
 'align':-1073741815,'valign':-1073741814}
PADDING_CODES=[-1073741813,-1073741812,-1073741811,-1073741810]
ALLOWED_WIDGET={'id','type','x','y','width','height','fill','stroke','strokeWidth',
 'radius','opacity','text','fontFamily','fontSize','fontWeight','lineHeight',
 'color','align','valign','padding','wrap','sourceBinding','paths','outerShadow'}
def now(): return datetime.now(timezone.utc).isoformat()
def digest(b): return hashlib.sha256(b).hexdigest()
def need(ok,msg):
 if not ok: raise ValueError(msg)
def number(v,name,minimum=0):
 need(type(v) in (int,float) and math.isfinite(v) and v>=minimum,name+' must be finite >= '+str(minimum))
 return float(v)
def exact_keys(o,allowed,required,label):
 need(isinstance(o,dict) and set(o)<=set(allowed) and set(required)<=set(o),label+' keys unsupported/missing')
def file_ref(p):
 p=Path(p).resolve(strict=True); b=p.read_bytes()
 return {'path':str(p),'sha256':digest(b),'bytes':len(b)}
def bound(r):
 need(isinstance(r,dict) and {'path','sha256','bytes'}<=set(r),'source reference incomplete')
 actual=file_ref(r['path'])
 need(all(actual[k]==r[k] for k in ['path','sha256','bytes']),'source reference changed: '+str(r['path']))
 return actual
def colour(s,opacity=1):
 if s is None: return 0
 need(isinstance(s,str) and re.fullmatch(r'#[0-9A-Fa-f]{6}',s),'colour must be #RRGGBB or null')
 v=(round(255*opacity)<<24)|int(s[1:],16)
 return v-(1<<32) if v>=(1<<31) else v
def options(node,key,default=None):
 try:return get(node,key)
 except StopIteration:return default
def plain(node):
 if node[0]==1:return {k[1]:plain(v) for k,v in node[1]}
 if node[0]==2:return [plain(v) for v in node[1]]
 return node[1] if len(node)>1 else None
def prop(style,code,value):
 items=get(style,'PropList')[1]
 for item in items:
  if get(item,'DOAName')[1]==code:
   put(item,'Value',typed(value));return
 items.append(typed({'DOAName':code,'Value':value}))
def rich_runs(obj):
 paras=get(get(get(obj,'RichTextBlock'),'attributed-string'),'Paragraphs')[1]
 for para in paras:
  for run in get(para,'Inlines')[1]:
   if options(run,'Text') is not None:yield run
def read_text(obj):return ''.join(get(r,'Text')[1] for r in rich_runs(obj))
def validate(scene):
 exact_keys(scene,{'schemaVersion','sourceRefs','pages','metadata'},['schemaVersion','sourceRefs','pages'],'scene')
 need(scene['schemaVersion']=='prototype-builder.native-scene/v1','unsupported scene version')
 need(isinstance(scene['sourceRefs'],list) and scene['sourceRefs'],'traced sourceRefs required')
 need(isinstance(scene['pages'],list) and 1<=len(scene['pages'])<=20,'page count must be 1..20')
 ids=set()
 for page in scene['pages']:
  exact_keys(page,{'id','title','width','height','widgets','sourceRecordId','sourceLineIds','role'},
   ['id','title','width','height','widgets'],'page')
  need(isinstance(page['id'],str) and page['id'] not in ids and page['id'],'duplicate/empty page id');ids.add(page['id'])
  need(isinstance(page['title'],str) and page['title'],'page title required')
  pw=number(page['width'],'page width',1);ph=number(page['height'],'page height',1)
  need(isinstance(page['widgets'],list) and 1<=len(page['widgets'])<=3000,'widget count 1..3000 required')
  seen=set()
  for w in page['widgets']:
   exact_keys(w,ALLOWED_WIDGET,['id','type','x','y','width','height','sourceBinding'],'widget')
   need(isinstance(w['id'],str) and w['id'] and w['id'] not in seen,'duplicate/empty widget id');seen.add(w['id'])
   need(w['type'] in ['rect','text','path'],'unsupported widget type')
   x=number(w['x'],'x');y=number(w['y'],'y');ww=number(w['width'],'width',.01);hh=number(w['height'],'height',.01)
   need(x+ww<=pw+.01 and y+hh<=ph+.01,'widget out of page bounds: '+w['id'])
   need(isinstance(w['sourceBinding'],dict) and w['sourceBinding'],'widget sourceBinding required')
   for c in ['fill','stroke','color']:
    if c in w:colour(w[c])
   number(w.get('strokeWidth',0),'strokeWidth');number(w.get('radius',0),'radius')
   op=number(w.get('opacity',1),'opacity');need(op<=1,'opacity exceeds 1')
   if 'outerShadow' in w:
    need(w['type'] in ['rect','path'],'outer shadow supported only for native shape geometry')
    sh=w['outerShadow'];keys={'offsetX','offsetY','blur','spread','color','opacity'}
    exact_keys(sh,keys,keys,'outerShadow')
    for k in ['offsetX','offsetY','spread']:number(sh[k],'outerShadow.'+k,-10000)
    number(sh['blur'],'outerShadow.blur');colour(sh['color'])
    need(sh['color'] is not None,'outerShadow colour required')
    sop=number(sh['opacity'],'outerShadow.opacity');need(sop<=1,'outerShadow opacity exceeds 1')
   need(w.get('align','left') in ['left','center','right'],'unsupported text alignment')
   need(w.get('valign','top') in ['top','middle','bottom'],'unsupported vertical alignment')
   pad=w.get('padding',0)
   if isinstance(pad,dict):
    exact_keys(pad,{'top','right','bottom','left'},['top','right','bottom','left'],'padding')
    for v in pad.values():number(v,'padding')
   else:number(pad,'padding')
   need(type(w.get('wrap',False)) is bool,'wrap must be boolean')
   need(w.get('wrap',False) is False,'automatic wrap not supported; supply measured explicit line breaks')
   if w['type']=='text':need('paths' not in w,'text cannot hide path payload')
   else:
    need(not (set(w)&{'text','fontFamily','fontSize','fontWeight','lineHeight','color','align','valign'}),'non-text widget cannot hide text/typography payload')
    need(all(v==0 for v in pad.values()) if isinstance(pad,dict) else pad==0,'non-text padding not supported')
   if w['type']=='text':
    need(isinstance(w.get('text'),str),'text required')
    need(isinstance(w.get('fontFamily'),str) and w['fontFamily'] and ',' not in w['fontFamily'],'resolved native font family required')
    number(w.get('fontSize'),'fontSize',1);number(w.get('lineHeight',w['fontSize']*1.25),'lineHeight',1)
    need(type(w.get('fontWeight',400)) is int and 100<=w.get('fontWeight',400)<=900,'invalid font weight')
    need(w.get('wrap',False) is False,'automatic wrap not supported; supply measured explicit line breaks')
   elif w['type']=='path':
    need(isinstance(w.get('paths'),list) and w['paths'],'native path data required')
    for sub in w['paths']:
     exact_keys(sub,{'closed','points'},['closed','points'],'path')
     need(type(sub['closed']) is bool and isinstance(sub['points'],list) and len(sub['points'])>=2,'path points required')
     for pt in sub['points']:
      exact_keys(pt,{'x','y','lower','higher'},['x','y'],'path point')
      for k in ['x','y']:
       v=number(pt[k],k);need(v<=1,'normalized path point exceeds 1')
      for k in ['lower','higher']:
       if k in pt:
        need(isinstance(pt[k],list) and len(pt[k])==2 and all(type(v) in (int,float) and math.isfinite(v) for v in pt[k]),'invalid Bezier handle')
   else:need('text' not in w and 'paths' not in w,'rect cannot hide text/path payload')
 return [bound(r) for r in scene['sourceRefs']]
def control_points(paths):
 result=[]
 for sub in paths:
  pts=[]
  for idx,p in enumerate(sub['points']):
   nan=float('nan')
   pts.append(typed({'Path':{'X':float(p['x']),'Y':float(p['y'])},
    'LowerHandle':{'X':float(p['lower'][0]),'Y':float(p['lower'][1])} if 'lower' in p else {'X':nan,'Y':nan},
    'HigherHandle':{'X':float(p['higher'][0]),'Y':float(p['higher'][1])} if 'higher' in p else {'X':nan,'Y':nan},
    'HigherSegmentExists':sub['closed'] or idx<len(sub['points'])-1}))
  result.append([2,pts])
 return [2,result]
def make_page(seed_model,source_id,page):
 model=Model(seed_model.raw);original=model.roots()
 originals=[n for n in model.nodes if n[0]==9 and n[2].startswith('Axure:DiagramObject:')]
 need(len(originals)==2 and all(n[2]=='Axure:DiagramObject:VectorShape' for n in originals),'expected two owned native vector primitives')
 primitives={read_text(n[3]):n for n in originals}
 need(set(primitives)=={'用电量（原生试点）','100 kWh'},'owned seed primitives changed')
 prototype=copy.deepcopy(primitives['100 kWh']);prototype_style=copy.deepcopy(original[get(prototype[3],'MyStyle')[1]])
 widget_ids={n[1] for n in originals};style_ids={get(n[3],'MyStyle')[1] for n in originals}
 model.nodes=[n for n in model.nodes if not(n[0]==9 and n[1] in widget_ids|style_ids)]
 diagram=model.of_type('Axure:Diagram')[0];put(diagram[3],'diagram-objects',[2,[]])
 package_id=uuid.uuid4().hex;mapping={gid:uuid.uuid4().hex for gid in model.roots()};mapping[source_id]=package_id
 for node in model.nodes:
  if node[0]==9 and node[2] in ['Axure:Style','Axure:PageStyle']:
   val=options(node[3],'Id')
   if val is not None:mapping[val[1]]=uuid.uuid4().hex
 replace_guids(model.nodes,mapping);diagram=model.of_type('Axure:Diagram')[0]
 source_diagram=seed_model.of_type('Axure:Diagram')[0][1];bindings=[]
 for w in page['widgets']:
  obj=copy.deepcopy(prototype);style=copy.deepcopy(prototype_style)
  remap={obj[1]:uuid.uuid4().hex,style[1]:uuid.uuid4().hex,get(style[3],'Id')[1]:uuid.uuid4().hex,source_diagram:diagram[1]}
  replace_guids(obj,remap);replace_guids(style,remap)
  model.nodes[-1:-1]=[obj,style];get(diagram[3],'diagram-objects')[1].append([3,obj[1]])
  put(get(obj[3],'name-block'),'text',typed(w['id']));put(obj[3],'tooltip',typed(w.get('text','')))
  put(obj[3],'VisibleFromSettings',typed(True));put(obj[3],'IsLocked',typed(False))
  put(obj[3],'AutoFitWidth',typed(False));put(obj[3],'AutoFitHeight',typed(False))
  x,y,ww,hh=[float(w[k]) for k in ['x','y','width','height']]
  pad=w.get('padding',0);pad=pad if isinstance(pad,dict) else dict.fromkeys(['top','right','bottom','left'],float(pad))
  if w['type']=='text':
   x+=pad['left'];y+=pad['top'];ww-=pad['left']+pad['right'];hh-=pad['top']+pad['bottom']
   need(ww>0 and hh>0,'padding removes text area')
  prop(style[3],CODES['location'],{'X':x,'Y':y});prop(style[3],CODES['size'],{'Width':ww,'Height':hh})
  opacity=w.get('opacity',1)
  for k in ['fill','stroke']:prop(style[3],CODES[k],{'fill-type':'solid','fill-color':colour(w.get(k),opacity)})
  prop(style[3],CODES['strokeWidth'],float(w.get('strokeWidth',1 if w.get('stroke') else 0)))
  prop(style[3],CODES['radius'],min(float(w.get('radius',0)),ww/2,hh/2));prop(style[3],CODES['opacity'],1.0)
  for code in PADDING_CODES:prop(style[3],code,0.0)
  for code in [-1073741752,-1073741751,-1073741750]:
   prop(style[3],code,{'On':False,'OffsetX':0.0,'OffsetY':0.0,'BlurRadius':0.0,'Color':0,'Spread':0.0})
  if 'outerShadow' in w:
   sh=w['outerShadow']
   prop(style[3],-1073741752,{'On':True,'OffsetX':float(sh['offsetX']),'OffsetY':float(sh['offsetY']),
    'BlurRadius':float(sh['blur']),'Color':colour(sh['color'],sh['opacity']*opacity),'Spread':float(sh['spread'])})
  text=w.get('text','') if w['type']=='text' else ''
  rich=get(get(obj[3],'RichTextBlock'),'attributed-string');old_para=get(rich,'Paragraphs')[1][0]
  paras=[];lines=text.split('\n')
  for idx,line in enumerate(lines):
   para=copy.deepcopy(old_para);run=copy.deepcopy(get(para,'Inlines')[1][0])
   put(run,'Text',typed(line+('\n' if idx<len(lines)-1 else '')))
   family=w.get('fontFamily','PingFang SC');size=float(w.get('fontSize',13));weight=w.get('fontWeight',400)
   put(run,'Family',typed(family));put(run,'Size',typed(size*.75));put(run,'Weight',typed(weight))
   put(run,'Color',typed(colour(w.get('color','#000000'),opacity)))
   put(para,'Inlines',[2,[run]]);put(para,'HorizontalAlignment',typed(['left','center','right'].index(w.get('align','left'))))
   put(para,'LineSpacing',typed(0.0));put(para,'Trimming',typed(0));paras.append(para)
  put(rich,'Paragraphs',[2,paras])
  for k,v in [('family',family),('fontSize',size*.75),('fontWeight',weight),
   ('color',{'fill-type':'solid','fill-color':colour(w.get('color','#000000'),opacity)}),
   ('lineHeight',float(w.get('lineHeight',size*1.25))*.75),
   ('align',['left','center','right'].index(w.get('align','left'))),
   ('valign',['top','middle','bottom'].index(w.get('valign','top')))]:prop(style[3],CODES[k],v)
  if w['type']=='path':
   put(obj[3],'Shape',typed(300));put(obj[3],'ControlPoints',control_points(w['paths']))
  else:put(obj[3],'Shape',typed(0))
  bindings.append({'id':w['id'],'guid':obj[1],'type':w['type'],'sourceBinding':w['sourceBinding'],
   'sceneBounds':[w[k] for k in ['x','y','width','height']],'nativeBounds':[x,y,ww,hh],
   'text':text,'style':{k:w[k] for k in w if k not in ['sourceBinding','paths']},
   'expectedStyleProps':{str(get(v,'DOAName')[1]):plain(get(v,'Value')) for v in get(style[3],'PropList')[1]},
   'expectedPaths':copy.deepcopy(w.get('paths')),
   'nativePropertyCodes':CODES,'visualFitVerified':False})
 return {'model':model,'packageId':package_id,'title':page['title'],'id':page['id'],'sourceId':source_id,
  'sourceRecordId':page.get('sourceRecordId'),'sourceLineIds':page.get('sourceLineIds',[]),'bindings':bindings}
def assemble(archive,pages,source_id):
 doc=Model(archive.entries['DesignDocument'][2]);root=doc.of_type('Axure:DesignDocument')[0]
 put(root[3],'document-type',typed(1));infos=doc.of_type('Axure:PackageInfo')
 source_infos={get(n[3],'package-id')[2]:n for n in infos if get(n[3],'package-id')[1]=='Axure:Page'}
 need(set(source_infos)=={source_id},'seed has unexpected page')
 sitemap=doc.of_type('Axure:SiteTreeMap')[0];tree=doc.roots()[get(sitemap[3],'tree')[1]]
 removed={k[1] for k,v in get(sitemap[3],'node-table')[1]}|{n[1] for n in source_infos.values()}
 doc.nodes=[n for n in doc.nodes if not(n[0]==9 and n[1] in removed)]
 put(root[3],'PackageInfos',[2,[n for n in get(root[3],'PackageInfos')[1] if n[1] not in removed]])
 put(sitemap[3],'node-table',[1,[]]);put(tree[3],'children',[2,[]])
 for page in pages:
  info=doc.add('Axure:PackageInfo',copy.deepcopy(source_infos[source_id][3]))
  put(info[3],'package-id',[19,'Axure:Page',page['packageId']]);put(info[3],'package-name',typed(page['title']))
  get(root[3],'PackageInfos')[1].append([3,info[1]])
  node=doc.add('Axure:Node',typed({}))
  for key,val in [('children',[2,[]]),('parent-node',[3,tree[1]]),('tree',[3,tree[1]])]:put(node[3],key,val)
  get(sitemap[3],'node-table')[1].append([[3,node[1]],[19,'Axure:PackageInfo',page['packageId']]])
  get(tree[3],'children')[1].append([3,node[1]])
 archive.entries={k:v for k,v in archive.entries.items() if k.split('/')[0]!=source_id}
 archive.entries['DesignDocument']=(0,True,doc.encode())
 settings=Model(archive.entries['DocumentSettings'][2]);configure_document_tabs(settings,[p['packageId'] for p in pages])
 archive.entries['DocumentSettings']=(0,True,settings.encode())
 for p in pages:archive.entries[p['packageId']+'/package']=(0,True,p['model'].encode())
 return archive.encode()
def inspect(rp,pages):
 a=Archive(rp);need(a.version==11,'RP 11 format required')
 doc=Model(a.entries['DesignDocument'][2]);infos=[n for n in doc.of_type('Axure:PackageInfo') if get(n[3],'package-id')[1]=='Axure:Page']
 ids=[get(n[3],'package-id')[2] for n in infos];need(ids==[p['packageId'] for p in pages],'page registration mismatch')
 inspect_document_tabs(Model(a.entries['DocumentSettings'][2]),ids,require_all=True)
 for name,(_,_,raw) in a.entries.items():
  if not raw.startswith(b'\x1b\0\0\0'):continue
  m=Model(raw);roots=m.roots()
  need(len(roots)==len([n for n in m.nodes if n[0]==9]),'duplicate native GUID')
  def visit(n):
   if n[0]==3:need(n[1]==ZERO or n[1] in roots,'dangling local native reference: '+name)
   elif n[0]==1:
    for k,v in n[1]:visit(k);visit(v)
   elif n[0]==2:
    for v in n[1]:visit(v)
   elif n[0]==9:visit(n[3])
  for n in m.nodes:
   if n[0] not in [30,31]:visit(n)
 for p in pages:
  m=Model(a.entries[p['packageId']+'/package'][2]);roots=m.roots()
  widgets=[n for n in m.nodes if n[0]==9 and n[2].startswith('Axure:DiagramObject:')]
  need(len(widgets)==len(p['bindings']),'untraced native widget')
  diagram=m.of_type('Axure:Diagram')[0]
  need([n[1] for n in get(diagram[3],'diagram-objects')[1]]==[b['guid'] for b in p['bindings']],'diagram order mismatch')
  for b in p['bindings']:
   node=roots[b['guid']];need(node[2]=='Axure:DiagramObject:VectorShape','non-native drawable')
   need(read_text(node[3])==b['text'],'native text mismatch')
   need(get(node[3],'VisibleFromSettings')==typed(True),'hidden native widget')
   style=roots[get(node[3],'MyStyle')[1]][3]
   props={get(v,'DOAName')[1]:plain(get(v,'Value')) for v in get(style,'PropList')[1]}
   got=[props[CODES['location']]['X'],props[CODES['location']]['Y'],props[CODES['size']]['Width'],props[CODES['size']]['Height']]
   need(got==b['nativeBounds'],'native bounds mismatch')
   need({str(k):v for k,v in props.items()}==b['expectedStyleProps'],'native style properties mismatch')
   need(get(node[3],'Shape')[1]==(300 if b['type']=='path' else 0),'native shape enum mismatch')
   if b['type']=='path':
    actual=plain(get(node[3],'ControlPoints'));expected=plain(control_points(b['expectedPaths']))
    def normalized(v):
     if isinstance(v,float) and math.isnan(v):return 'NaN'
     if isinstance(v,list):return [normalized(x) for x in v]
     if isinstance(v,dict):return {k:normalized(x) for k,x in v.items()}
     return v
    need(normalized(actual)==normalized(expected),'native path control points mismatch')
   for run in rich_runs(node[3]):
    style_src=b['style'];size=float(style_src.get('fontSize',13))
    need(get(run,'Family')[1]==style_src.get('fontFamily','PingFang SC'),'native font family mismatch')
    need(get(run,'Size')[1]==size*.75,'native font size mismatch')
    need(get(run,'Weight')[1]==style_src.get('fontWeight',400),'native font weight mismatch')
    need(get(run,'Color')[1]==colour(style_src.get('color','#000000'),style_src.get('opacity',1)),'native text color mismatch')
 return {'valid':True,'formatVersion':11,'pageCount':len(pages),'nativeVectorShapes':sum(len(p['bindings']) for p in pages),'hiddenObjects':0,'embeddedHtml':False,'rasterPageWrapper':False}
def main():
 started_at=now()
 parser=argparse.ArgumentParser()
 for name in ['codec','codec-sha256','seed','seed-sha256','scene','out']:parser.add_argument('--'+name,required=True)
 args=parser.parse_args();need(sys.dont_write_bytecode,'Use python -B')
 codec=Path(args.codec).resolve(strict=True);seed=Path(args.seed).resolve(strict=True);scene_path=Path(args.scene).resolve(strict=True)
 need(digest(codec.read_bytes())==args.codec_sha256,'codec hash mismatch');need(digest(seed.read_bytes())==args.seed_sha256,'seed hash mismatch')
 sys.path.insert(0,str(codec.parent))
 global Archive,Model,get,put,typed,replace_guids,configure_document_tabs,inspect_document_tabs
 from rp_codec import Archive,Model,get,put,typed,replace_guids,configure_document_tabs,inspect_document_tabs
 need(Path(sys.modules['rp_codec'].__file__).resolve()==codec,'unexpected codec import')
 scene_bytes=scene_path.read_bytes();scene=json.loads(scene_bytes);source_refs=validate(scene)
 archive=Archive(seed);need(archive.version==11,'Only real RP 11 seed accepted')
 doc=Model(archive.entries['DesignDocument'][2]);infos=[n for n in doc.of_type('Axure:PackageInfo') if get(n[3],'package-id')[1]=='Axure:Page']
 need(len(infos)==1,'owned primitive seed must have one page')
 source_id=get(infos[0][3],'package-id')[2];model=Model(archive.entries[source_id+'/package'][2])
 pages=[make_page(model,source_id,p) for p in scene['pages']];payload=assemble(archive,pages,source_id)
 out=Path(args.out).resolve();need(not out.exists(),'Output already exists');out.mkdir()
 manifest={'schemaVersion':'prototype-builder.native-scene-export/v1','startedAt':started_at,'format':'RP 11',
  'status':'GENERATING_NATIVE_SCENE','consumerOpenVerified':False,'nativeBusinessBehaviorVerified':False,
  'visualStyleVerified':False,'sourceStylePolicy':'Current template scene only; no legacy component-library visuals',
  'inputs':{'codec':file_ref(codec),'seed':file_ref(seed),'scene':file_ref(scene_path),'sourceRefs':source_refs},
  'implementation':file_ref(__file__),'pages':[]}
 try:
  with tempfile.TemporaryDirectory(prefix='rp11-current-scene-') as tmp:
   candidate=Path(tmp)/'current-template.rp';candidate.write_bytes(payload);validation=inspect(candidate,pages)
  target=out/'current-template.rp'
  with target.open('xb') as f:f.write(payload)
  (out/'scene.json').write_bytes(scene_bytes)
  for p in pages:manifest['pages'].append({k:v for k,v in p.items() if k!='model'})
  for r in source_refs:bound(r)
  need(digest(codec.read_bytes())==args.codec_sha256 and digest(seed.read_bytes())==args.seed_sha256,'dependency changed')
  need(scene_path.read_bytes()==scene_bytes,'scene changed during render')
  manifest.update(status='EXPORTED_NATIVE_SCENE_STRUCTURALLY_VALIDATED',completedAt=now(),artifact=file_ref(target),structuralValidation=validation)
  with (out/'native-scene-receipt.json').open('x') as f:json.dump(manifest,f,ensure_ascii=False,indent=2);f.write('\n')
  print(json.dumps({'status':manifest['status'],'artifact':manifest['artifact'],'validation':validation,'consumerOpenVerified':False},ensure_ascii=False))
 except Exception as e:
  manifest.update(status='NATIVE_SCENE_FAILED',completedAt=now(),error=str(e))
  with (out/'failure.json').open('x') as f:json.dump(manifest,f,ensure_ascii=False,indent=2);f.write('\n')
  raise
if __name__=='__main__':main()
