"""Frameforge local processing worker. Each invocation is an isolated cancellable job."""
import argparse, sys, os, pathlib, json, math, wave, subprocess, importlib.util
from fractions import Fraction
ROOT=pathlib.Path(__file__).resolve().parents[1]
MODELS=pathlib.Path(os.environ.get('FRAMEFORGE_MODELS',ROOT/'.models'))
FFMPEG=os.environ.get('FFMPEG_PATH','ffmpeg')
FFPROBE=os.environ.get('FFPROBE_PATH','ffprobe')
CHILDREN=[]
def module(name): return importlib.util.find_spec(name) is not None
def exists(path, size=1): return path.is_file() and path.stat().st_size>=size
def capabilities():
    cv=module('cv2') and module('numpy'); mp=cv and module('mediapipe')
    def voice(name):return module('piper') and exists(MODELS/'piper'/(name+'.onnx'),30000000) and exists(MODELS/'piper'/(name+'.onnx.json'),1000)
    def whisper_model(name,size):return module('faster_whisper') and exists(MODELS/name/'model.bin',size) and all(exists(MODELS/name/n) for n in ('tokenizer.json','config.json','vocabulary.txt'))
    tiny=whisper_model('whisper-tiny',50000000);small=whisper_model('whisper-small',400000000)
    return dict(transcribe=tiny or small,transcribeTiny=tiny,transcribeSmall=small,translate=small,ttsEn=voice('en_US-lessac-low'),ttsAr=voice('ar_JO-kareem-low'),background=mp,person=mp,object=cv,enhance=cv and exists(MODELS/'FSRCNN_x2.pb',1000),suggest=cv,denoise=True)
def progress(value,message):
    print('PROGRESS '+json.dumps({'value':max(0,min(1,float(value))),'message':message},ensure_ascii=False),file=sys.stderr,flush=True)
def run(args):
    p=subprocess.Popen(args,stdout=subprocess.PIPE,stderr=subprocess.PIPE);CHILDREN.append(p)
    out,err=p.communicate()
    if p.returncode:raise RuntimeError(err.decode(errors='replace')[-1600:] or 'Media processing failed.')
    return out
def probe(path):
    d=json.loads(run([FFPROBE,'-v','error','-show_streams','-show_format','-of','json',str(path)]))
    vs=next((s for s in d['streams'] if s['codec_type']=='video'),None)
    return vs,any(s['codec_type']=='audio' for s in d['streams'])
def ffmpeg(*args):
    return [FFMPEG,'-nostdin','-hide_banner','-loglevel','error','-y','-threads','2',*map(str,args)]
def decode_audio(a,target,noise=False):
    filters=['afftdn=nf=-28:tn=1'] if noise else []
    flags=['-af',','.join(filters)] if filters else []
    run(ffmpeg('-ss',a.start,'-i',a.input,'-t',a.length,'-map','0:a:0','-vn',*flags,'-ar',48000 if noise else 16000,'-ac',2 if noise else 1,'-c:a','pcm_s16le',target))
def write_json(path,value):
    pathlib.Path(path).write_text(json.dumps(value,ensure_ascii=False),encoding='utf-8')
def transcribe(a):
    from faster_whisper import WhisperModel
    tmp=pathlib.Path(a.output).with_name(pathlib.Path(a.output).stem+'.decoded.wav')
    progress(.08,'Decoding audio');decode_audio(a,tmp)
    progress(.15,'Loading multilingual Whisper model')
    quality='small' if a.translate else a.quality
    model=WhisperModel(str(MODELS/('whisper-'+quality)),device='cpu',compute_type='int8',cpu_threads=2,num_workers=1,local_files_only=True)
    # Decode explicitly with FFmpeg + the standard wave reader; avoids PyAV API/version issues.
    import numpy as np
    with wave.open(str(tmp),'rb') as wav:
        samples=np.frombuffer(wav.readframes(wav.getnframes()),dtype='<i2').astype(np.float32)/32768.0
    segments,info=model.transcribe(samples,language=None if a.language=='auto' else a.language,beam_size=3,temperature=0,condition_on_previous_text=False,task='translate' if a.translate else 'transcribe')
    results=[]
    for s in segments:
        text=s.text.strip()
        begin=max(0,float(s.start));end=min(a.length,float(s.end))
        if text and end>begin:results.append(dict(start=begin,end=end,text=text))
        progress(.2+.78*min(1,end/a.length),'Transcribing selected interval')
    write_json(a.output,{'segments':results,'language':info.language})
def tts(a):
    from piper import PiperVoice
    text=pathlib.Path(a.input).read_text(encoding='utf-8').strip()
    if not text or len(text)>1000:raise ValueError('Enter 1–1,000 characters for local voice synthesis.')
    voice='ar_JO-kareem-low' if a.language=='ar' else 'en_US-lessac-low'
    progress(.1,'Loading Piper voice')
    model=PiperVoice.load(MODELS/'piper'/(voice+'.onnx'))
    progress(.35,'Synthesizing speech locally')
    with wave.open(str(a.output),'wb') as f:model.synthesize_wav(text,f)
def decode_frames(a,w,h,fps):
    # Decode just the selected source interval. Explicit dimensions and fps keep frame/mask times aligned.
    cmd=ffmpeg('-ss',a.start,'-i',a.input,'-t',a.length,'-map','0:v:0','-an','-vf',f'fps={fps},scale={w}:{h}:flags=bicubic','-pix_fmt','rgb24','-f','rawvideo','-')
    p=subprocess.Popen(cmd,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL);CHILDREN.append(p)
    import numpy as np
    size=w*h*3
    try:
        i=0
        while True:
            raw=p.stdout.read(size)
            if not raw:break
            if len(raw)!=size:raise RuntimeError('Incomplete decoded frame.')
            yield i,np.frombuffer(raw,dtype=np.uint8).reshape((h,w,3));i+=1
        if p.wait():raise RuntimeError('Could not decode the selected video interval.')
    finally:
        if p.poll() is None:p.terminate()
def encode_frames(a,w,h,fps,alpha):
    # VP9 with alpha is supported by Chromium; keep original audio aligned to the processed source interval.
    pix='rgba' if alpha else 'rgb24'; output_pix='yuva420p' if alpha else 'yuv420p'
    args=ffmpeg('-f','rawvideo','-pix_fmt',pix,'-s',f'{w}x{h}','-r',fps,'-i','-','-ss',a.start,'-t',a.length,'-i',a.input,'-map','0:v:0','-map','1:a:0?','-c:v','libvpx-vp9','-pix_fmt',output_pix,'-auto-alt-ref','0','-deadline','realtime','-cpu-used','5','-b:v','3M' if alpha else '6M','-c:a','libopus','-b:a','160k','-threads','2',a.output)
    p=subprocess.Popen(args,stdin=subprocess.PIPE,stderr=subprocess.DEVNULL);CHILDREN.append(p);return p
def segmentation(a,person_only=False):
    import numpy as np, cv2, mediapipe as mp
    cv2.setNumThreads(2)
    progress(.03,'Loading MediaPipe person segmentation model')
    vs,_=probe(a.input)
    if not vs:raise ValueError('Select a video or image.')
    w,h=int(vs['width']),int(vs['height'])
    if a.image:
        bgr=cv2.imread(str(a.input),cv2.IMREAD_COLOR)
        if bgr is None:raise ValueError('Image cannot be decoded.')
        rgb=cv2.cvtColor(bgr,cv2.COLOR_BGR2RGB);h,w=rgb.shape[:2]
        with mp.solutions.selfie_segmentation.SelfieSegmentation(model_selection=1) as model:
            mask=model.process(rgb).segmentation_mask
        if mask is None:raise ValueError('Segmentation did not return a mask.')
        alpha=(np.clip((mask-.2)/.6,0,1)*255).astype(np.uint8)
        out=cv2.cvtColor(rgb,cv2.COLOR_RGB2BGRA);out[:,:,3]=alpha
        if not cv2.imwrite(str(a.output),out):raise RuntimeError('Failed to write PNG.')
        return
    if w<2 or h<2:raise ValueError('Invalid video dimensions.')
    # Preserve the source aspect ratio, bounded to 1080-class processing for a CPU model.
    scale=min(1,1920/max(w,h));w=max(2,int(w*scale)//2*2);h=max(2,int(h*scale)//2*2)
    fps=min(a.fps,30) if not person_only else min(a.fps,10)
    p=None if person_only else encode_frames(a,w,h,fps,True)
    points=[];seen=0
    try:
        with mp.solutions.selfie_segmentation.SelfieSegmentation(model_selection=1) as model:
            for i,rgb in decode_frames(a,w,h,fps):
                mask=model.process(rgb).segmentation_mask
                if mask is None:mask=np.zeros((h,w),np.float32)
                if person_only:
                    ys,xs=np.where(mask>.55)
                    if len(xs)>w*h*.008:
                        # Robust 5-95th percentiles reduce the influence of stray mask pixels.
                        x1,x2=np.percentile(xs,[5,95]);y1,y2=np.percentile(ys,[5,95])
                        points.append({'time':i/fps,'x':float((x1+x2)/2/w),'y':float((y1+y2)/2/h),'w':float((x2-x1)/w),'h':float((y2-y1)/h)})
                else:
                    alpha=(np.clip((mask-.2)/.6,0,1)*255).astype(np.uint8)
                    rgba=np.dstack((rgb,alpha));p.stdin.write(rgba.tobytes())
                seen+=1
                if i%max(1,fps//3)==0:progress(.08+.89*min(1,(i+1)/fps/a.length),'Analyzing person' if person_only else 'Removing background')
        if not seen:raise ValueError('No video frames decoded.')
        if p:
            p.stdin.close()
            if p.wait():raise RuntimeError('Could not encode transparent VP9 video.')
        else:
            if len(points)<2:raise ValueError('No reliable person mask was found in the selected interval.')
            write_json(a.output,{'points':points,'frames':seen})
    finally:
        if p and p.poll() is None:p.terminate()
def track_object(a):
    import cv2
    progress(.04,'Initializing visual object tracker');cv2.setNumThreads(2)
    vs,_=probe(a.input)
    if not vs:raise ValueError('Select a video.')
    w,h=vs['width'],vs['height'];scale=min(1,960/max(w,h));w=max(2,int(w*scale)//2*2);h=max(2,int(h*scale)//2*2)
    fps=min(a.fps,20);tracker=cv2.TrackerCSRT_create();pts=[];seen=0
    for i,rgb in decode_frames(a,w,h,fps):
        bgr=cv2.cvtColor(rgb,cv2.COLOR_RGB2BGR)
        if i==0:
            x,y,rw,rh=a.roi;box=(max(0,int(x*w)),max(0,int(y*h)),max(2,int(rw*w)),max(2,int(rh*h)))
            box=(box[0],box[1],min(box[2],w-box[0]),min(box[3],h-box[1]));tracker.init(bgr,box);ok=True
        else:ok,box=tracker.update(bgr)
        if ok:
            x,y,rw,rh=box;pts.append({'time':i/fps,'x':(x+rw/2)/w,'y':(y+rh/2)/h,'w':rw/w,'h':rh/h})
        seen+=1
        if i%max(1,fps//3)==0:progress(.08+.89*min(1,(i+1)/fps/a.length),'Tracking selected region')
    if len(pts)<2:raise ValueError('The selected region could not be tracked. Choose a clearer object.')
    write_json(a.output,{'points':pts,'frames':seen})
def enhance(a):
    import cv2
    cv2.setNumThreads(2)
    progress(.02,'Loading FSRCNN 2× super-resolution model')
    model=cv2.dnn_superres.DnnSuperResImpl_create();model.readModel(str(MODELS/'FSRCNN_x2.pb'));model.setModel('fsrcnn',2)
    vs,_=probe(a.input)
    if not vs:raise ValueError('Select a video or image.')
    w,h=vs['width'],vs['height']
    if max(w,h)>1920:raise ValueError('2× enhancement supports source dimensions up to 1920 pixels on the longest edge.')
    if a.image:
        x=cv2.imread(str(a.input),cv2.IMREAD_COLOR)
        if x is None:raise ValueError('Unable to decode image.')
        if not cv2.imwrite(str(a.output),model.upsample(x)):raise RuntimeError('Failed to write enhanced image.')
        return
    w=max(2,w//2*2);h=max(2,h//2*2);fps=min(a.fps,30);p=encode_frames(a,w*2,h*2,fps,False)
    seen=0
    try:
        for i,rgb in decode_frames(a,w,h,fps):
            high=model.upsample(cv2.cvtColor(rgb,cv2.COLOR_RGB2BGR));p.stdin.write(cv2.cvtColor(high,cv2.COLOR_BGR2RGB).tobytes());seen+=1
            if i%max(1,fps//3)==0:progress(.05+.9*min(1,(i+1)/fps/a.length),'Neural 2× super-resolution')
        p.stdin.close()
        if p.wait() or not seen:raise RuntimeError('Could not encode enhanced video.')
    finally:
        if p.poll() is None:p.terminate()
def suggest(a):
    import cv2,numpy as np
    cv2.setNumThreads(2)
    vs,_=probe(a.input)
    if not vs:raise ValueError('Select a video.')
    scale=min(1,320/max(vs['width'],vs['height']));w=max(2,int(vs['width']*scale)//2*2);h=max(2,int(vs['height']*scale)//2*2)
    fps=5;previous=None;old_hist=None;cuts=[];motion=[];last=-2
    for i,rgb in decode_frames(a,w,h,fps):
        gray=cv2.cvtColor(rgb,cv2.COLOR_RGB2GRAY);hsv=cv2.cvtColor(rgb,cv2.COLOR_RGB2HSV)
        hist=cv2.calcHist([hsv],[0,1],None,[24,16],[0,180,0,256]);cv2.normalize(hist,hist,alpha=1,beta=0,norm_type=cv2.NORM_L1)
        if previous is not None:
            diff=float(np.mean(cv2.absdiff(gray,previous)))/255
            hist_diff=float(cv2.compareHist(old_hist,hist,cv2.HISTCMP_BHATTACHARYYA))
            t=i/fps
            if hist_diff>.48 and diff>.08 and t-last>.6:cuts.append(t);last=t
            motion.append((t,diff))
        previous=gray;old_hist=hist
        if i%5==0:progress(.05+.9*min(1,(i+1)/fps/a.length),'Analyzing scene changes and motion')
    boundaries=[0]+cuts+[a.length];ranges=[]
    for left,right in zip(boundaries,boundaries[1:]):
        if right-left<.5:continue
        samples=[v for t,v in motion if left<=t<right];score=float(np.mean(samples)) if samples else 0
        ranges.append(dict(start=left,end=right,score=score))
    ranges.sort(key=lambda x:x['score'],reverse=True)
    write_json(a.output,{'cuts':cuts,'highlights':ranges[:3]})
def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('task',choices=['capabilities','transcribe','tts','background','person','object','enhance','suggest','denoise'])
    p.add_argument('--input',type=pathlib.Path);p.add_argument('--output',type=pathlib.Path)
    p.add_argument('--start',type=float,default=0);p.add_argument('--length',type=float,default=1);p.add_argument('--fps',type=int,default=30)
    p.add_argument('--language',choices=['auto','en','ar'],default='auto');p.add_argument('--translate',action='store_true');p.add_argument('--quality',choices=['tiny','small'],default='tiny');p.add_argument('--image',action='store_true');p.add_argument('--roi',nargs=4,type=float,default=[.25,.25,.5,.5])
    a=p.parse_args()
    if a.task=='capabilities': print(json.dumps(capabilities()));return
    if not a.input or not a.output or not a.input.is_file():raise ValueError('Missing input or output.')
    if not all(math.isfinite(x) for x in [a.start,a.length,*a.roi]) or not 0<=a.start<=86400 or not 0<a.length<=900 or not 1<=a.fps<=60:raise ValueError('Invalid source interval.')
    if a.task in ('background','person','object','enhance','suggest') and a.length>180 and not a.image:raise ValueError('Select a source interval of at most three minutes for visual analysis.')
    if any(v<0 or v>1 for v in a.roi) or a.roi[2]<.02 or a.roi[3]<.02 or a.roi[0]+a.roi[2]>1.001 or a.roi[1]+a.roi[3]>1.001:raise ValueError('Invalid object region.')
    if a.task=='transcribe':transcribe(a)
    elif a.task=='tts':tts(a)
    elif a.task=='background':segmentation(a)
    elif a.task=='person':segmentation(a,True)
    elif a.task=='object':track_object(a)
    elif a.task=='enhance':enhance(a)
    elif a.task=='suggest':suggest(a)
    elif a.task=='denoise':
        progress(.15,'Applying adaptive spectral noise reduction');decode_audio(a,a.output,True)
    progress(1,'Finished')
if __name__=='__main__':
    try:main()
    except Exception as e:
        print('ERROR '+str(e),file=sys.stderr,flush=True);sys.exit(1)
    finally:
        for child in CHILDREN:
            if child.poll() is None:child.terminate()
