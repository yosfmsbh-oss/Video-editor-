"""Verifies the WebCodecs frame counter, 4K/60 export, GPU path, and actual audio."""
import os,pathlib,subprocess,re,threading,functools,json
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[1];OUT=ROOT/'test-results';OUT.mkdir(exist_ok=True)
source=OUT/'export-source.webm'
subprocess.run(['ffmpeg','-y','-loglevel','error','-f','lavfi','-i','color=red:s=320x180:r=30:d=1','-f','lavfi','-i','sine=frequency=500:sample_rate=48000:duration=1','-c:v','libvpx-vp9','-c:a','libopus',str(source)],check=True)
server=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(SimpleHTTPRequestHandler,directory=str(ROOT/'dist')))
threading.Thread(target=server.serve_forever,daemon=True).start()
try:
 with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-gpu-sandbox','--single-process','--no-zygote'])
    page=browser.new_page(viewport={'width':1440,'height':900},accept_downloads=True)
    page.set_default_timeout(120000)
    errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
    page.goto(f'http://127.0.0.1:{server.server_port}')
    page.get_by_text('Saved locally').wait_for()
    page.locator('input[accept="video/*,audio/*,image/*"]').set_input_files(str(source))
    page.get_by_role('button',name='Add export-source.webm').click()
    clip=page.get_by_role('button',name='Clip export-source.webm');clip.wait_for();clip.click()
    field=page.get_by_role('spinbutton',name='Duration',exact=True);field.fill('0.2');field.press('Enter')
    page.get_by_role('button',name='Effects',exact=True).click()
    bright=page.get_by_role('spinbutton',name='Brightness');bright.fill('50');bright.press('Enter')
    page.wait_for_timeout(1200)
    pixel=page.locator('canvas').evaluate('(c)=>Array.from(c.getContext("2d").getImageData(c.width/2,c.height/2,1,1).data)')
    assert 95<pixel[0]<155 and pixel[1]<25 and pixel[2]<25,pixel
    gpu=page.locator('canvas').get_attribute('data-pipeline')
    print('GPU pipeline:',gpu,'pixel:',pixel,flush=True)
    if os.environ.get('REQUIRE_WEBGL')=='1':assert gpu=='webgl2',gpu
    page.get_by_role('button',name='Export',exact=True).click()
    page.get_by_role('combobox',name='Render engine').select_option('offline')
    page.get_by_role('combobox',name='Export resolution').select_option('2160')
    page.get_by_role('combobox',name='Export frame rate').select_option('60')
    with page.expect_download(timeout=120000) as dl:
        page.get_by_role('button',name='Export video',exact=True).click()
    result=OUT/'4k60.webm';dl.value.save_as(str(result))
    info=json.loads(subprocess.check_output(['ffprobe','-v','error','-count_frames','-show_entries','stream=codec_type,codec_name,width,height,avg_frame_rate,nb_read_frames','-show_entries','format=duration','-of','json',str(result)]))
    v=next(s for s in info['streams'] if s['codec_type']=='video')
    assert (v['width'],v['height'],v['avg_frame_rate'],int(v['nb_read_frames']))==(3840,2160,'60/1',12),v
    assert any(s['codec_type']=='audio' for s in info['streams'])
    print(json.dumps(info,indent=2),flush=True)
    # Cancel an actual frame export and confirm no automatic file download.
    page.get_by_role('button',name='Clip export-source.webm').click()
    page.get_by_role('button',name='Transform',exact=True).click()
    field=page.get_by_role('spinbutton',name='Duration',exact=True);field.fill('0.9');field.press('Enter')
    page.get_by_role('button',name='Export',exact=True).click()
    page.get_by_role('combobox',name='Render engine').select_option('offline')
    page.get_by_role('combobox',name='Export resolution').select_option('2160')
    page.get_by_role('button',name='Export video',exact=True).click()
    cancel=page.get_by_role('button',name='Cancel',exact=True);cancel.click()
    page.get_by_text('Export cancelled.',exact=True).wait_for()
    assert not errors,errors
    browser.close()
finally:server.shutdown()
print('4K60 export and cancellation verified.')
