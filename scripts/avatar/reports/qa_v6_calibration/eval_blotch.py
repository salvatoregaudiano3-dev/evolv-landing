import sys,json;sys.path.insert(0,'.')
import numpy as np; from PIL import Image
import pilot_v5 as V, pilot_v3 as V3, pilot as P, qa_v6 as Q6, hybrid as HY
S='/tmp/claude-0/s/502935977748/scratchpad'
out={}
models={}
def setup(n):
    P5=V.PilotV5(S+'/v5full','../../art/avatar/guides_v5',cache=S+'/ml/hf',only=[n]); job=P5.jobs[0]
    src,an=P5.master_of(job); ref,_=P.reference_skin(src,an); return P5,job,src,an,ref
for g in 'mf':
    P5,job,src,an,ref=setup(f'{g}_full_medium')
    m=Q6.skin_model(src.astype(np.float32),ref); models[g]=(m,ref,src)
    print(g,'model',{k:(round(v,2) if isinstance(v,float) else v) for k,v in m.items()})
    allskin=np.ones(src.shape[:2],np.float32)
    out[g+'_master']=Q6.blotch_v6(src.astype(np.float32),allskin,ref,m)
    # synthetic shadow along the model: L -15 on the lower half of the face/neck, a,b from the model
    lab=P.to_lab(src[...,:3].astype(np.float32)); H,W=lab.shape[:2]
    yy=np.mgrid[0:H,0:W][0]; w=np.clip((yy-an['mouth'][1])/60,0,1)[...,None]
    sh=lab.copy(); sh[...,0]-=15*w[...,0]; sh[...,1]+=m['a'][0]*(-15)*w[...,0]; sh[...,2]+=m['b'][0]*(-15)*w[...,0]
    img=src.astype(np.float32).copy(); img[...,:3]=P.from_lab(sh)
    out[g+'_master_shadow']=Q6.blotch_v6(img,allskin,ref,m)
    # injected smears on the master skin (5 seeds)
    for sd in range(5):
        rng=np.random.default_rng(sd); sk=HY.skin_family(lab,ref)&(src[...,3]>250)&(yy>an['mouth'][1]); ys,xs=np.where(sk); i=rng.integers(len(ys))
        ww=np.exp(-(((yy-ys[i])/30.0)**2+((np.mgrid[0:H,0:W][1]-xs[i])/45.0)**2))[...,None]*sk[...,None]
        inj=src.astype(np.float32).copy(); inj[...,:3]=inj[...,:3]*(1-0.55*ww)+np.array([190,180,70],np.float32)*0.55*ww
        out[f'{g}_master_smear{sd}']=Q6.blotch_v6(inj,allskin,ref,m)
json.dump({g:models[g][0] for g in models},open(S+'/v6cal/skin_models.json','w'),indent=1)
# real images: legs region (labelled) and whole edit
LAB={'f_full_very-slim':'pos','f_full_slim':'pos','f_full_athletic':'pos','m_full_athletic':'pos','f_full_curvy':'neg'}
for n,lb in LAB.items():
    g=n[0]; m,ref,_=models[g]; P5=V.PilotV5(S+'/v5full','../../art/avatar/guides_v5',cache=S+'/ml/hf',only=[n]); job=P5.jobs[0]
    img=np.asarray(Image.open(S+'/v5full/rgba/'+n+'.png')).astype(np.float32)
    soft=np.load(S+'/v5full/gen/'+n+'_soft.npy').astype(np.float32)/255
    A=P5.view_anchors(job); legs=soft.copy(); legs[:int(min(A['kneeL'][1],A['kneeR'][1])-0.12*(A['ground'][1]-A['top'][1]))]=0
    out[n+'_legs_'+lb]=Q6.blotch_v6(img,legs,ref,m); out[n+'_all']=Q6.blotch_v6(img,soft,ref,m)
for b in ['very-slim','slim','medium','athletic','muscular','stocky','full','very-full']:
    n='m_wbust_'+b; m,ref,_=models['m']
    img=np.asarray(Image.open(S+'/v5full/rgba/'+n+'.png')).astype(np.float32); soft=np.load(S+'/v5full/gen/'+n+'_soft.npy').astype(np.float32)/255
    out[n+'_neg']=Q6.blotch_v6(img,soft,ref,m)
for k,v in out.items(): print(k.ljust(32),v)
json.dump(out,open(S+'/v6cal/blotch_eval.json','w'),indent=1)
