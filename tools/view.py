import json
import subprocess
import sys
import time

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("WebKit2", "4.1")
from gi.repository import GLib, Gtk, WebKit2

url, steps, inject = sys.argv[1], json.load(open(sys.argv[2])), open(sys.argv[3]).read() if len(sys.argv) > 3 else ""
AGENT = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1"
begin = time.time()


def say(*text):
    print(f"{time.time() - begin:6.2f}", *text, flush=True)


manager = WebKit2.UserContentManager()
manager.register_script_message_handler("out")
manager.connect("script-message-received::out", lambda m, r: say(r.get_js_value().to_string()))
if inject:
    manager.add_script(WebKit2.UserScript.new(inject, WebKit2.UserContentInjectedFrames.ALL_FRAMES, WebKit2.UserScriptInjectionTime.START, None, None))
context = WebKit2.WebContext.new_ephemeral()
context.set_tls_errors_policy(WebKit2.TLSErrorsPolicy.FAIL) if hasattr(context, "set_tls_errors_policy") else None
data = context.get_website_data_manager()
data.set_network_proxy_settings(WebKit2.NetworkProxyMode.CUSTOM, WebKit2.NetworkProxySettings.new(sys.argv[4] if len(sys.argv) > 4 else __import__("os").environ["HTTPS_PROXY"], ["localhost", "127.0.0.1"]))
view = WebKit2.WebView(web_context=context, user_content_manager=manager)
s = view.get_settings()
s.set_media_playback_requires_user_gesture(True)
s.set_user_agent(AGENT)
s.set_enable_write_console_messages_to_stdout(True)
s.set_enable_developer_extras(True)
window = Gtk.Window()
window.set_default_size(390, 844)
window.add(view)
window.show_all()
window.move(0, 0)
OUTSIDE = ["i1.sndcdn.com", "i2.sndcdn.com", "i3.sndcdn.com", "i4.sndcdn.com", "wave.sndcdn.com", "dwt.soundcloud.com", "playback.media-streaming.soundcloud.cloud"]
rules = [{"trigger": {"url-filter": "^https?://" + host.replace(".", "\\.") + "/"}, "action": {"type": "block"}} for host in OUTSIDE]
store = WebKit2.UserContentFilterStore.new("/tmp/t/wk/filters")


def kept(s, result):
    manager.add_filter(s.save_finish(result))
    say("filter on")
    view.load_uri(url)


store.save("outside", GLib.Bytes.new(json.dumps(rules).encode()), None, kept)


def shot(name):
    def done(v, result):
        v.get_snapshot_finish(result).write_to_png(name)
    view.get_snapshot(WebKit2.SnapshotRegion.VISIBLE, WebKit2.SnapshotOptions.NONE, None, done)


def run(step):
    kind, *rest = step[1:]
    say(">", kind, *rest)
    if kind == "click":
        subprocess.Popen(["xdotool", "mousemove", str(rest[0]), str(rest[1]), "click", "1"])
    if kind == "js":
        view.evaluate_javascript(rest[0], -1, None, None, None, None)
    if kind == "shot":
        shot(rest[0])
    if kind == "shoot":
        subprocess.Popen("import -window root /tmp/t/shoot.png", shell=True)
    if kind == "quit":
        Gtk.main_quit()
    return False


for step in steps:
    GLib.timeout_add(int(step[0] * 1000), run, step)
Gtk.main()
