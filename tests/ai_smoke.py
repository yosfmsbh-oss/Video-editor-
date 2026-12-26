"""Full native AI integration test. Set AI_TEST_PHOTO to a licensed/local photo of one person.
Requires Python Playwright, Chromium, FFmpeg and the configured .venv/.models.
No source files are uploaded to the network.
"""
import os,pathlib,subprocess,re,json,sys,tempfile
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[1]
OUT=ROOT/'test-results';OUT.mkdir(exist_ok=True)
PHOTO=os.environ.get('AI_TEST_PHOTO')
if not PHOTO:raise SystemExit('Set AI_TEST_PHOTO to a local photo containing one person, e.g. the public-domain NASA astronaut sample described in README.')
python=os.environ.get('FRAMEFORGE_PYTHON') or (str(ROOT/'.venv/bin/python') if (ROOT/'.venv/bin/python').exists() else sys.executable)
env={**os.environ,'OMP_NUM_THREADS':'2','OPENBLAS_NUM_THREADS':'2','FRAMEFORGE_PYTHON':python}
text=OUT/'ai-test-narration.txt';text.write_text('The video editor generates captions and speech locally. This is a test.',encoding='utf-8')
speech=OUT/'ai-test-voice.wav'
subprocess.run([python,str(ROOT/'ai/processor.py'),'tts','--input',str(text),'--output',str(speech),'--language','en'],env=env,check=True)
video=OUT/'ai-test.webm'
subprocess.run(['ffmpeg','-y','-loglevel','error','-f','lavfi','-i','color=blue:s=320x320:r=15','-loop','1','-framerate','15','-i',PHOTO,'-i',str(speech),'-t','3','-filter_complex',"[1:v]scale=240:240[fg];[0:v][fg]overlay=x='20+10*t':y=40[out]",'-map','[out]','-map','2:a','-c:v','libvpx-vp9','-b:v','600k','-c:a','libopus',str(video)],check=True)
server=subprocess.Popen(['node','server.mjs'],cwd=ROOT,env={**env,'PORT':'0'},stdout=subprocess.PIPE,text=True)
try:
    line=server.stdout.readline();base=re.search(r'http://127.0.0.1:\d+',line).group(0)
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required','--disable-gpu','--single-process','--no-zygote'])
        page=browser.new_page(viewport={'width':1440,'height':900},accept_downloads=True)
        page.set_default_timeout(120000)
        errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
        page.goto(base);page.get_by_text('Saved locally').wait_for()
        page.locator('input[accept="video/*,audio/*,image/*"]').set_input_files(str(video))
        page.get_by_role('button',name='Add ai-test.webm').click()
        clip=page.get_by_role('button',name='Clip ai-test.webm')
        clip.wait_for();clip.click()
        page.get_by_role('button',name='AI',exact=True).click()
        page.get_by_text('Local processing ready',exact=True).wait_for()
        def tool(label):
            page.get_by_role('button',name=re.compile('^'+re.escape(label))).first.click()
        def undo():
            page.get_by_role('button',name='Undo',exact=True).click()
            page.get_by_role('button',name='Clip ai-test.webm').click()
        # Real transcription -> editable subtitle clips.
        page.get_by_role('combobox',name='Speech language').select_option('en')
        tool('Auto captions');page.locator('.clip.text').first.wait_for()
        print('PASS Whisper captions',flush=True);undo()
        # Neural segmentation -> transparent VP9 media.
        tool('Remove background')
        cutout=page.get_by_role('button',name=re.compile('Clip .*Cutout'))
        cutout.wait_for()
        page.wait_for_timeout(800)
        pixel=page.locator('canvas').evaluate('(c)=>Array.from(c.getContext("2d").getImageData(Math.round(c.width*.25),Math.round(c.height*.12),1,1).data)')
        # Top outside the cutout is black when composited on the program monitor.
        assert max(pixel[:3])<10,pixel
        print('PASS MediaPipe cutout',flush=True);undo()
        tool('Enhance 2×');page.get_by_role('button',name=re.compile('Clip .*Super resolution')).wait_for()
        print('PASS FSRCNN enhance',flush=True);undo()
        tool('Follow person');page.locator('.key-marker').first.wait_for();assert page.locator('.key-marker').count()>1
        print('PASS person keyframes',flush=True);undo()
        tool('Auto reframe 9:16');page.wait_for_function("document.querySelector('[aria-label=\"Aspect ratio\"]').value==='9:16'")
        print('PASS auto reframe',flush=True);undo()
        tool('Track object');page.locator('.roi-canvas').wait_for();page.wait_for_timeout(800)
        page.get_by_role('button',name='Start object tracking').click();page.locator('.key-marker').first.wait_for()
        print('PASS object tracking',flush=True);undo()
        tool('Reduce background noise');page.get_by_role('button',name=re.compile('Clip .*Denoised')).wait_for()
        assert page.locator('.clip.audio').count()==1
        print('PASS adaptive denoise',flush=True);undo()
        tool('Suggest cuts & highlights');page.locator('.suggestions').wait_for()
        print('PASS scene analysis',flush=True)
        page.get_by_role('textbox',name='Voiceover text').fill('A new voiceover track generated on this computer.')
        page.get_by_role('combobox',name='Voice language').select_option('en')
        tool('Generate voiceover');page.get_by_role('button',name=re.compile('Clip English voiceover')).wait_for()
        print('PASS Piper voiceover',flush=True)
        page.screenshot(path=str(OUT/'ai-studio.png'))
        assert not errors,errors
        browser.close()
finally:
    server.terminate();server.wait(timeout=10)
print('All native AI browser workflows passed.')
