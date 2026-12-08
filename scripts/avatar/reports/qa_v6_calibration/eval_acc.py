import sys,json;sys.path.insert(0,'.')
import numpy as np; from PIL import Image
import pilot_v5 as V, pilot_v3 as V3, pilot as P, qa_v5 as Q5, qa_v6 as Q6
S='/tmp/claude-0/s/502935977748/scratchpad'
lab=json.load(open(S+'/v6cal/wrists.json'))
POS={16,18,22,24,28,29,30,36,75}; EXC={8,9,40,41,44,45,48,49,52,53,56,57,62,63,68,69}
cache={}; rows=[]
for L in lab:
    if L['id'] in EXC: continue
    key=(L['path'],L['guides'])
    if key not in cache:
        n=L['name']; P5=V.PilotV5(S+'/v5full',L['guides'],cache=S+'/ml/hf',only=[n]); job=P5.jobs[0]
        a,depth,mask,geo,src,an=P5.setup(job); gar=V3.full_setup.garment.copy()
        A=P5.view_anchors(job); ref,_=P.reference_skin(src,an)
        im=Image.open(L['path']).convert('RGBA')
        if L['alpha']: im.putalpha(Image.open(L['alpha']).getchannel('A'))
        img=np.asarray(im).astype(np.float32)
        old=Q5.checks(img,A,ref,gar,geo['anchors']['chin'][1]); new=Q6.accessory_v6(img,A,ref,gar)
        cache[key]=(old,new)
    old,new=cache[key]; s=L['side']
    rows.append(dict(id=L['id'],src=L['src'],name=L['name'],side=s,pos=L['id'] in POS,old=old['accessory'+s],new=new['accessory'+s]))
json.dump(rows,open(S+'/v6cal/acc_eval.json','w'),indent=0)
def st(v): return 'fail' if v>0.12 else 'review' if v>0.06 else 'pass'
for k in ('old','new'):
    fn=[r['id'] for r in rows if r['pos'] and st(r[k])=='pass']
    fp=[(r['id'],r['name'],r['side'],r[k]) for r in rows if not r['pos'] and st(r[k])!='pass']
    print(k,'positives',sum(r['pos'] for r in rows),'FN',fn,'negatives',sum(not r['pos'] for r in rows),'FP',len(fp),fp)
for r in rows:
    if r['pos']: print('POS',r['id'],r['name'],r['side'],r['old'],r['new'])
