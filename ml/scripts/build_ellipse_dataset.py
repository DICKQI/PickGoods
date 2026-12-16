"""Assemble the reviewed ellipse-v2 manifest without altering main_v1."""
from pathlib import Path
import hashlib, json, shutil
import cv2, numpy as np
from PIL import Image

data=Path('ml/.data').resolve()
snapshot=data/'prod-snapshot-ellipse-20261216'
rows=[json.loads(x) for x in (snapshot/'manifest.jsonl').read_text(encoding='utf-8').splitlines()]
v1=[json.loads(x) for x in (data/'labels/main_v1.jsonl').read_text(encoding='utf-8').splitlines()]
old={x['id']:x for x in v1}
out=data/'labels/ellipse_v2'; masks=out/'masks'; masks.mkdir(parents=True,exist_ok=True)
# Supplementary images selected by visual audit: one complete oval target, no collage or physical occlusion.
accepted_extra_indices=[38,39,74,82,83,84,88]
# Model-proposed fitted ellipses used as annotation drafts for these reviewed supplementary images.
extras=json.loads((data/'eval/ellipse_baseline/v2_extra_candidates/report.json').read_text(encoding='utf-8'))
extra_by_id={x['id']:x for x in extras}
manifest=[]; annotations=[]
for row in v1:
    if row['shape']!='ellipse':
        continue
    approved=dict(row)
    approved['image_rel']='prod-snapshot/'+row['local_path']
    approved['mask_rel']=row['label_path']
    approved['dataset']='ellipse_v2'
    approved['review_status']='accepted'
    manifest.append(approved)
    points=cv2.imdecode(np.fromfile(str(data/row['label_path']),np.uint8),cv2.IMREAD_GRAYSCALE)
    masks512=(points>=128).astype(np.uint8)
    contours,_=cv2.findContours(masks512,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_NONE)
    if contours:
        (cx,cy),(d1,d2),angle=cv2.fitEllipse(max(contours,key=cv2.contourArea))
        annotations.append({'id':row['id'],'group':row['group'],'split':row['split'],'source':'v1-reviewed-weak-label',
                            'centerX':cx/512,'centerY':cy/512,'radiusX':d1/2/512,'radiusY':d2/2/512,'rotationDegrees':angle,'shape':'ellipse'})
for index in accepted_extra_indices:
    src=rows[index]; raw=extra_by_id['x'+str(index)]
    width,height=raw['originalWidth'],raw['originalHeight']
    g=raw['model']['geometry']; sw,sh=raw['sourceWidth'],raw['sourceHeight']
    cx,cy,rx,ry,theta=g['centerX']/sw*width,g['centerY']/sh*height,g['radiusX']/sw*width,g['radiusY']/sh*height,g['rotation']
    yy,xx=np.mgrid[0:height,0:width]; dx=xx+0.5-cx; dy=yy+0.5-cy; c,s=np.cos(theta),np.sin(theta)
    inside=((dx*c+dy*s)/rx)**2+((-dx*s+dy*c)/ry)**2<=1
    mask_path=masks/(src['id']+'.png'); Image.fromarray((inside*255).astype(np.uint8)).save(mask_path)
    approved={**src,'image_rel':'prod-snapshot-ellipse-20261216/'+src['local_path'],'mask_rel':str(mask_path.relative_to(data)).replace('\\','/'),'dataset':'ellipse_v2',
              'split':old[next(x['id'] for x in v1 if x['group']==src['group'])]['split'],'label_source':'reviewed-v2-ellipse-draft',
              'label_sha256':hashlib.sha256(mask_path.read_bytes()).hexdigest(),'review_status':'accepted'}
    assert approved['split']=='train'
    manifest.append(approved)
    annotations.append({'id':src['id'],'group':src['group'],'split':approved['split'],'source':'reviewed-v2-ellipse-draft',
                        'centerX':cx/width,'centerY':cy/height,'radiusX':rx/width,'radiusY':ry/height,'rotationDegrees':theta*180/np.pi,'shape':'ellipse'})
(out/'manifest.jsonl').write_text(''.join(json.dumps(r,ensure_ascii=False)+'\n' for r in manifest),encoding='utf-8')
(out/'geometry.jsonl').write_text(''.join(json.dumps(r,ensure_ascii=False)+'\n' for r in annotations),encoding='utf-8')
from collections import Counter
print('rows',len(manifest),'by split',dict(Counter(x['split'] for x in manifest)),'groups',len(set(x['group'] for x in manifest)))
