"""Explicit, resumable setup for locally run pretrained models; no media is uploaded."""
import argparse, os, pathlib, shutil, urllib.request
ROOT=pathlib.Path(__file__).resolve().parents[1]
def download(url, target, min_size=1):
    if target.exists() and target.stat().st_size>=min_size:
        print("Already present:",target.name); return
    target.parent.mkdir(parents=True,exist_ok=True)
    part=target.with_suffix(target.suffix+".part")
    print("Downloading:",target.name,flush=True)
    req=urllib.request.Request(url,headers={'User-Agent':'Frameforge-Model-Setup/1.0'})
    try:
        with urllib.request.urlopen(req,timeout=180) as src, open(part,'wb') as out:
            shutil.copyfileobj(src,out)
        if part.stat().st_size<min_size: raise ValueError(f'Incomplete model: {target.name}')
        part.replace(target)
    except Exception:
        part.unlink(missing_ok=True)
        raise
def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--models-dir',type=pathlib.Path,default=pathlib.Path(os.environ.get('FRAMEFORGE_MODELS',ROOT/'.models')))
    parser.add_argument('--only',choices=['all','whisper','whisper-small','piper','enhance'],default='all')
    args=parser.parse_args();d=args.models_dir
    if args.only in ('all','whisper'):
        base='https://huggingface.co/Systran/faster-whisper-tiny/resolve/main/'
        for name,size in [('config.json',100),('tokenizer.json',10000),('vocabulary.txt',10000),('model.bin',50000000),('README.md',100)]:
            download(base+name,d/'whisper-tiny'/name,size)
    if args.only=='whisper-small':
        base='https://huggingface.co/Systran/faster-whisper-small/resolve/main/'
        for name,size in [('config.json',100),('tokenizer.json',10000),('vocabulary.txt',10000),('model.bin',400000000),('README.md',100)]:
            download(base+name,d/'whisper-small'/name,size)
    if args.only in ('all','piper'):
        for loc,name in [('en/en_US/lessac/low','en_US-lessac-low'),('ar/ar_JO/kareem/low','ar_JO-kareem-low')]:
            base=f'https://huggingface.co/rhasspy/piper-voices/resolve/main/{loc}/'
            for ext,size in [('.onnx',30000000),('.onnx.json',1000)]:
                download(base+name+ext,d/'piper'/(name+ext),size)
            download(base+'MODEL_CARD',d/'piper'/(name+'.MODEL_CARD'))
    if args.only in ('all','enhance'):
        base='https://raw.githubusercontent.com/Saafke/FSRCNN_Tensorflow/master/'
        download(base+'models/FSRCNN_x2.pb',d/'FSRCNN_x2.pb',1000)
        download(base+'LICENSE',d/'FSRCNN_LICENSE')
    print('Models ready. Restart Frameforge to refresh available tools.')
if __name__=='__main__':main()
