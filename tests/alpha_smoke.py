"""Verifies transparent VP9 media composites against a lower layer in frame-accurate export."""
import os,pathlib,subprocess,threading,functools
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[1];OUT=ROOT/'test-results';OUT.mkdir(exist_ok=True)
cutout=os.environ.get('AI_TEST_CUTOUT')
if not cutout:raise SystemExit('Set AI_TEST_CUTOUT to a transparent VP9 file created by the native background processor.')
back=OUT/'green-backdrop.png'
subprocess.run(['ffmpeg','-y','-loglevel','error','-f','lavfi','-i','color=0x00ff00:s=320x320','-frames:v','1',str(back)],check=True)
server=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(SimpleHTTPRequestHandler,directory=str(ROOT/'dist')));threading.Thread(target=server.serve_forever,daemon=True).start()
try:
 with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required','--disable-gpu','--single-process','--no-zygote'])
    page=browser.new_page(viewport={'width':1440,'height':900},accept_downloads=True);page.set_default_timeout(120000)
    page.goto(f'http://127.0.0.1:{server.server_port}');page.get_by_text('Saved locally').wait_for()
    page.locator('input[accept="video/*,audio/*,image/*"]').set_input_files([cutout,str(back)])
    page.get_by_role('button',name='Add '+pathlib.Path(cutout).name).click();page.get_by_role('button',name='Add '+back.name).click()
    page.get_by_role('button',name='Clip '+back.name).click();field=page.get_by_role('spinbutton',name='Duration',exact=True);field.fill('0.2');field.press('Enter')
    page.get_by_role('button',name='Clip '+pathlib.Path(cutout).name).click();field=page.get_by_role('spinbutton',name='Duration',exact=True);field.fill('0.2');field.press('Enter')
    page.wait_for_timeout(800)
    # Square video centered within 16:9 canvas; sample top-left within square and outside detected person.
    v=page.locator('canvas').evaluate('(c)=>Array.from(c.getContext("2d").getImageData(c.width/2-c.height*.45,c.height*.05,1,1).data)')
    assert v[1]>200 and v[0]<30,v
    page.get_by_role('button',name='Export',exact=True).click();page.get_by_role('combobox',name='Render engine').select_option('offline');page.get_by_role('combobox',name='Export resolution').select_option('720')
    with page.expect_download(timeout=120000) as dl:page.get_by_role('button',name='Export video',exact=True).click()
    out=OUT/'alpha-composed.webm';dl.value.save_as(str(out))
    rgb=subprocess.check_output(['ffmpeg','-v','error','-i',str(out),'-vf','crop=2:2:316:36,format=rgb24','-frames:v','1','-f','rawvideo','-'])
    assert rgb[1]>170 and rgb[0]<65,list(rgb)
    print('Alpha composition pixel:',list(rgb[:3]),flush=True)
    browser.close()
finally:server.shutdown()
