"""Integration smoke test against production build. Requires playwright and ffmpeg."""
import os, sys, pathlib, threading, functools, subprocess, re, json
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[1]
OUT=ROOT/'test-results'; OUT.mkdir(exist_ok=True)
subprocess.run(['ffmpeg','-y','-f','lavfi','-i','testsrc2=size=320x180:rate=30:duration=2','-f','lavfi','-i','sine=frequency=440:sample_rate=48000:duration=2','-c:v','libvpx-vp9','-b:v','350k','-c:a','libopus',str(OUT/'test.webm'),'-loglevel','error'],check=True)
server=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(SimpleHTTPRequestHandler,directory=str(ROOT/'dist')))
threading.Thread(target=server.serve_forever,daemon=True).start()
native=os.environ.get('FRAMEFORGE_NATIVE')=='1'
process=None
base=f'http://127.0.0.1:{server.server_port}'
if native:
    process=subprocess.Popen(['node','server.mjs'],cwd=ROOT,env={**os.environ,'PORT':'0'},stdout=subprocess.PIPE,text=True)
    line=process.stdout.readline()
    assert 'FFmpeg available' in line,line
    base=re.search(r'http://127.0.0.1:\d+',line).group(0)
with sync_playwright() as pw:
    executable=os.environ.get('CHROMIUM_PATH')
    browser=pw.chromium.launch(executable_path=executable,headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required','--disable-gpu','--single-process','--no-zygote'])
    page=browser.new_page(viewport={'width':1440,'height':900},accept_downloads=True)
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.goto(base)
    page.get_by_text('Saved locally').wait_for()
    page.screenshot(path=str(OUT/'empty.png'))
    # Import an actual video, place on timeline and check a decoded pixel.
    page.locator('input[type=file]').first.set_input_files(str(OUT/'test.webm'))
    page.get_by_role('button',name='Add test.webm').wait_for(timeout=40000)
    page.get_by_role('button',name='Add test.webm').click()
    page.get_by_role('button',name='Clip test.webm').wait_for()
    if native:
        page.get_by_role('button',name='Create proxy').click()
        page.get_by_role('button',name='Proxy on').wait_for(timeout=40000)
    page.wait_for_timeout(1200)
    pixel=page.locator('canvas').evaluate('(c)=>Array.from(c.getContext("2d").getImageData(c.width/3,c.height/3,1,1).data)')
    assert any(pixel[:3]),pixel
    page.get_by_role('button',name='Play',exact=True).click()
    page.wait_for_timeout(700)
    page.get_by_role('button',name='Pause',exact=True).click()
    page.get_by_role('button',name='Split',exact=True).click()
    assert page.get_by_role('button',name='Clip test.webm').count()==2
    page.get_by_role('button',name='Undo',exact=True).click()
    assert page.get_by_role('button',name='Clip test.webm').count()==1
    page.get_by_role('button',name='Redo',exact=True).click()
    assert page.get_by_role('button',name='Clip test.webm').count()==2
    page.get_by_role('button',name='Undo',exact=True).click()
    page.get_by_role('button',name='Clip test.webm').click()
    page.get_by_role('button',name='Effects',exact=True).click()
    field=page.get_by_role('spinbutton',name='Brightness')
    field.fill('65');field.press('Enter')
    assert field.input_value()=='65'
    # Add an actual Arabic title above the video and verify the project gains a clip.
    page.get_by_role('button',name='Text',exact=True).click()
    page.get_by_role('button',name='Add title').click()
    page.get_by_role('button',name='Clip Text').wait_for()
    assert page.get_by_role('button',name='Clip Text').count()==1
    page.get_by_role('button',name='Delete clip').click()
    page.get_by_role('button',name='Clip test.webm').click()
    page.screenshot(path=str(OUT/'editing.png'))
    page.get_by_role('button',name='Export',exact=True).click()
    page.get_by_role('combobox',name='Export resolution').select_option('720')
    with page.expect_download(timeout=40000) as dl:
        page.get_by_role('button',name='Export video',exact=True).click()
    dl.value.save_as(str(OUT/'rendered.webm'))
    assert (OUT/'rendered.webm').stat().st_size>10000
    page.wait_for_timeout(500)
    if native:
        page.get_by_role('button',name='Export',exact=True).click()
        page.get_by_role('combobox',name='Export format').select_option('mov')
        page.get_by_role('combobox',name='Export resolution').select_option('720')
        with page.expect_download(timeout=40000) as dl:
            page.get_by_role('button',name='Export video',exact=True).click()
        dl.value.save_as(str(OUT/'rendered.mov'))
        assert (OUT/'rendered.mov').stat().st_size>10000
    page.reload()
    page.get_by_role('button',name='Clip test.webm').wait_for()
    page.get_by_role('button',name='Clip test.webm').click()
    page.get_by_role('button',name='Effects',exact=True).click()
    assert page.get_by_role('spinbutton',name='Brightness').input_value()=='65'
    page.get_by_title('Switch language').click()
    assert page.locator('html').get_attribute('dir')=='rtl'
    page.screenshot(path=str(OUT/'arabic.png'))
    assert not errors,errors
    browser.close()
server.shutdown()
if process: process.terminate();process.wait(timeout=10)
subprocess.run(['ffprobe','-v','error','-show_entries','stream=codec_type,codec_name,width,height','-of','json',str(OUT/'rendered.webm')],check=True)
if native:
    subprocess.run(['ffprobe','-v','error','-show_entries','stream=codec_type,codec_name,width,height','-of','json',str(OUT/'rendered.mov')],check=True)
print('Browser smoke test passed.')
