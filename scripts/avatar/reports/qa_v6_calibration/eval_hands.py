import sys,json;sys.path.insert(0,'.')
import numpy as np; from PIL import Image
import pilot_v5 as V, pilot as P, qa_v5 as Q5, qa_v6 as Q6
S='/tmp/claude-0/s/502935977748/scratchpad'
lab=json.load(open(S+'/v6cal/wrists.json'))
HID={40,41,44,45,48,49,52,53,56,57,62,63,68,69}; SKIP={8,9}
cache={}; rows=[]
for L in lab:
    if L['id'] in SKIP: continue
    key=(L['path'],L['guides'])
    if key not in cache:
        n=L['name']; P5=V.PilotV5(S+'/v5full',L['guides'],cache=S+'/ml/hf',only=[n]); job=P5.jobs[0]
        src,an=P5.master_of(job); A=P5.view_anchors(job); ref,_=P.reference_skin(src,an)
        im=Image.open(L['path']).convert('RGBA')
        if L['alpha']: im.putalpha(Image.open(L['alpha']).getchannel('A'))
        img=np.asarray(im).astype(np.float32)
        cache[key]=(Q5.checks(img,A,ref,None,an['chin'][1]),Q6.hands_v6(img,A,ref))
    o,nw=cache[key]; s=L['side']
    rows.append(dict(id=L['id'],name=L['name'],src=L['src'],hidden=L['id'] in HID,old=o['handsVisible'+s],new=nw['handsVisible'+s]))
json.dump(rows,open(S+'/v6cal/hands_eval.json','w'),indent=0)
def st(v): return 'fail' if v<0.25 else 'review' if v<0.4 else 'pass'
for k in ('old','new'):
    hid=[(r['id'],r[k]) for r in rows if r['hidden'] and st(r[k])!='fail']
    vis=[r for r in rows if not r['hidden']]
    print(k,'hidden not failed:',hid,'| visible flagged:',sum(st(r[k])!='pass' for r in vis),'of',len(vis),'failed',sum(st(r[k])=='fail' for r in vis))
for r in rows:
    if not r['hidden'] and st(r['new'])!='pass': print('flag',r['id'],r['name'],r['src'],r['old'],r['new'])
