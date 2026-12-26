"""Touch-size browser integration and Android download-bridge contract (not a device/emulator test)."""
import base64, functools, os, pathlib, subprocess, threading
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[1]
OUT=ROOT/'test-results';OUT.mkdir(exist_ok=True)
fixture=OUT/'android-fixture.webm'
subprocess.run(['ffmpeg','-y','-f','lavfi','-i','testsrc2=size=320x180:rate=30:duration=1','-f','lavfi','-i','sine=frequency=440:sample_rate=48000:duration=1','-c:v','libvpx-vp9','-c:a','libopus','-loglevel','error',str(fixture)],check=True)
server=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(SimpleHTTPRequestHandler,directory=str(ROOT/'dist')))
threading.Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required','--disable-gpu','--single-process','--no-zygote'])
    page=browser.new_page(viewport={'width':390,'height':844},has_touch=True,is_mobile=True,device_scale_factor=2)
    errors=[];page.on('pageerror',lambda error:errors.append(str(error)))
    page.add_init_script('''window.downloads=[]; window.FrameforgeAndroid={begin(name,mime,size){window.downloads.push({name,mime,size,chunks:[],complete:false});return String(window.downloads.length-1)},append(id,data){window.downloads[+id].chunks.push(data);return 'OK'},finish(id){window.downloads[+id].complete=true;return 'OK'},abort(id){window.downloads[+id].aborted=true}};''')
    page.goto(f'http://127.0.0.1:{server.server_port}')
    page.get_by_text('Saved locally').wait_for()
    assert page.locator('.mobile-dock').is_visible();assert not page.locator('.inspector').is_visible()
    assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth+1')
    assert page.locator('.preview-panel').bounding_box()['y'] < page.locator('.timeline').bounding_box()['y']
    page.locator('input[type=file]').first.set_input_files(str(fixture))
    page.get_by_role('button',name='Add android-fixture.webm').wait_for(timeout=40000)
    page.get_by_role('button',name='Add android-fixture.webm').tap()
    page.get_by_role('button',name='Clip android-fixture.webm').wait_for()
    page.locator('.inspector').wait_for(state='visible')
    page.get_by_role('button',name='Effects',exact=True).tap()
    field=page.get_by_role('spinbutton',name='Brightness');field.fill('40');field.press('Enter')
    assert field.input_value()=='40'
    page.get_by_role('button',name='Media & tools').tap()
    page.locator('.media-panel').wait_for(state='visible')
    page.get_by_role('button',name='AI',exact=True).tap()
    assert page.get_by_text('Desktop models not included on Android').is_visible()
    assert page.get_by_role('button',name='Remove background').is_disabled()
    page.get_by_role('button',name='Export',exact=True).tap()
    page.get_by_role('combobox',name='Render engine').select_option('offline')
    page.get_by_role('combobox',name='Export format').select_option('webm')
    page.get_by_role('combobox',name='Export resolution').select_option('720')
    page.get_by_role('button',name='Export video',exact=True).tap()
    page.wait_for_function('window.downloads.length && window.downloads[0].complete',timeout=60000)
    result=page.evaluate('window.downloads[0]');media=b''.join(base64.b64decode(c) for c in result['chunks'])
    assert len(media)==result['size'] and result['name'].endswith('.webm')
    f=OUT/'android-export.webm';f.write_bytes(media)
    subprocess.run(['ffprobe','-v','error','-show_entries','stream=codec_name,codec_type,width,height','-of','json',str(f)],check=True)
    page.get_by_title('Switch language').tap();assert page.locator('html').get_attribute('dir')=='rtl'
    page.screenshot(path=str(OUT/'android-mobile.png'),full_page=True)
    assert not errors,errors
    browser.close()
server.shutdown()
print('Mobile browser and download bridge integration passed.')
