"""Replay a deterministic scrcpy-like stream through the packaged web client in Chrome."""
from pathlib import Path
from subprocess import check_output
from time import monotonic
from playwright.sync_api import sync_playwright

assets = Path(__file__).resolve().parents[1] / 'out/assets'
aud = bytes.fromhex('0000000109')
raw = check_output(['ffmpeg','-v','error','-f','lavfi','-i','testsrc2=size=640x360:rate=30',
                    '-frames:v','150','-c:v','libx264','-preset','ultrafast','-tune','zerolatency',
                    '-x264-params','aud=1:keyint=30','-f','h264','pipe:1'])
frames = raw.split(aud)[1:]
assert len(frames) == 150

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    page = browser.new_page()
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.route('http://localhost/**', lambda route: route.fulfill(
        path=assets / (route.request.url.split('/')[-1] or 'index.html')))
    page.route('**/info', lambda route: route.fulfill(json=dict(
        colors=['#ffffff']*5, locked=False, h264=['avc'], h265=[], opus=False)))
    sockets = []
    def connect(ws):
        sockets.append(ws)
        ws.on_message(lambda msg: ws.send('pong') if msg == 'ping' else None)
        ws.send('ready')
    page.route_web_socket('**/live*', connect)
    for stall in (0, 350):
        page.goto('http://localhost/')
        page.wait_for_selector('#start')
        page.evaluate("""() => {
            document.querySelector('[name=stats]').checked = true;
            window.times = [];
            window.begin = performance.now();
            const v = document.querySelector('video');
            v.requestVideoFrameCallback(function frame(now) {
                times.push(now-begin);
                v.requestVideoFrameCallback(frame);
            });
            document.querySelector('#start').click();
        }""")
        page.wait_for_timeout(50)
        ws = sockets[-1]
        assert 'codec=h264' in ws.url
        start = monotonic()
        for i, data in enumerate(frames):
            due = max(i/30, 2+stall/1000 if i >= 60 else 0)
            page.wait_for_timeout(max(0, (start+due-monotonic())*1000))
            pts = round(i*1e6/30) | ((1<<61) if i%30 == 0 else 0)
            ws.send(b'\x01'+pts.to_bytes(8,'big')+aud+data)
        page.wait_for_timeout(500)
        times = page.evaluate('times')
        gaps = sorted(b-a for a,b in zip(times,times[1:]))
        assert len(times) >= 60 and times[-1] > 4500, (times, errors)
        print(f'stall={stall}ms presented={len(times)} first={times[0]:.1f}ms '
              f'fps={(len(times)-1)*1000/(times[-1]-times[0]):.1f} '
              f'gap_ms p50/p95/p99/max={[round(gaps[int((len(gaps)-1)*q)],1) for q in (.5,.95,.99,1)]}')
        stats = page.locator('#stats').inner_text(timeout=2000)
        assert 'FPS' in stats and 'Mbps' in stats and '640×360' in stats, stats
        assert len(stats.splitlines()) == 5 and 'P95' in stats and '%' in stats and 'RTT' in stats, stats
        print(stats)
        page.evaluate('leave()')
        assert page.locator('#stats').is_hidden()
    browser.close()
    assert not errors, errors
