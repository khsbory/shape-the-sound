"""Run against the ordinary, already served Vite build on loopback."""

import argparse
import json
import re
import sys
from urllib.parse import urlsplit

from playwright.sync_api import TimeoutError as PlaywrightTimeout, sync_playwright


# Observe the speaker feed before Chrome's device mute. Preserve the original
# connection and return value. No replacement sources, resume calls or UI hooks.
PROBE = """
(() => {
  const taps = new Map(), events = [], samples = [], starts = [];
  const proto = AudioNode.prototype;
  const connect = proto.connect, disconnect = proto.disconnect;
  proto.connect = function(...args) {
    const result = connect.apply(this, args);
    if (args[0] === this.context.destination && !taps.has(this)) {
      const ctx = this.context, meter = ctx.createAnalyser();
      const n = Math.round(ctx.sampleRate / 10);
      meter.fftSize = 2 ** Math.ceil(Math.log2(n));
      connect.call(this, meter);
      taps.set(this, {ctx, meter, n, data:new Float32Array(meter.fftSize)});
    }
    return result;
  };
  proto.disconnect = function(...args) {
    const result = disconnect.apply(this, args);
    if (taps.has(this) && (!args.length || args[0] === this.context.destination ||
        typeof args[0] === 'number')) {
      if (args[0] === this.context.destination)
        disconnect.call(this, taps.get(this).meter);
      taps.delete(this);
    }
    return result;
  };
  function read() {
    let peak = -150;
    for (const {ctx,meter,n,data} of taps.values()) {
      if (ctx.state !== 'running') continue;
      meter.getFloatTimeDomainData(data);
      let sum = 0;
      for (let i=data.length-n; i<data.length; i++) sum += data[i]*data[i];
      peak = Math.max(peak, 10*Math.log10(sum/n));
    }
    return {at:performance.now(), db:Math.round(peak*10)/10,
            states:[...taps.values()].map(t=>t.ctx.state)};
  }
  setInterval(()=>samples.push(read()), 50);
  addEventListener('challenge-comparison', e=>events.push({...e.detail, seen:performance.now()}));
  addEventListener('click', e=>{
    if (e.target.closest('#play')) starts.push(e.isTrusted);
  }, true);
  window.audioProbe = {events,samples,starts,read};
  new MutationObserver(()=>{
    if (!window.audioProbe.exit && document.querySelector('#challenge-cafe'))
      window.audioProbe.exit = performance.now();
  }).observe(document, {childList:true, subtree:true});
})();
"""


def window_report(page, start, end=None):
    return page.evaluate("""([start,end])=>{
      const rows=audioProbe.samples.filter(s=>s.at>=start && s.at<=(end??performance.now()));
      const live=rows.filter(s=>s.db>=-55);
      return {samples:rows.length, audible:live.length,
              maxDb:Math.max(-150,...rows.map(s=>s.db)), last:rows.at(-1)?.states};
    }""", [start, end])


def observe(page, label, issues, audible, duration=1200):
    start = page.evaluate("performance.now()")
    page.wait_for_timeout(duration)
    report = window_report(page, start)
    print(label, json.dumps(report), flush=True)
    if not report["samples"]:
        raise RuntimeError("No analyser samples")
    if audible and report["audible"] < 2:
        issues.append(label + " missing output")
    if not audible and report["audible"]:
        issues.append(label + " unexpected output")


def enter_cafe(page):
    page.locator("#challenge-cafe").click()
    page.locator("#challenge-move-north").wait_for()
    page.wait_for_function("document.querySelector('#challenge-pose').textContent.length > 0")


def solve(page):
    pose = page.locator("#challenge-pose")
    for _ in range(32):
        before = pose.text_content()
        page.locator("#challenge-move-north").click()
        page.wait_for_function("""old => !document.querySelector('#challenge-next').disabled &&
            document.querySelector('#challenge-pose').textContent !== old""", arg=before)
        if page.locator("#challenge-next").is_visible():
            return
    raise RuntimeError("North moves did not solve Cafe")


def sound_route(page, route, issues):
    page.locator("#intro-start").click()
    page.locator("#intro[data-playing]").wait_for()
    began = page.evaluate("performance.now()")
    page.wait_for_function("audioProbe.samples.filter(s=>s.db>=-55).length>=3", timeout=6500)
    if not page.locator("#intro").is_visible():
        raise RuntimeError("Intro ended before playback verification")
    if route == "escape":
        page.keyboard.press("Escape")
    page.locator("#challenge-cafe").wait_for(timeout=3000 if route == "escape" else 20000)
    exited = page.evaluate("audioProbe.exit")
    if route == "natural" and exited - began < 7000:
        raise RuntimeError("Intro exited early")
    if page.locator("#intro").is_visible() or "Intro unavailable" in page.locator("#announce").text_content():
        raise RuntimeError("Intro exit failed")
    observe(page, "menu", issues, True)
    # Allow a short handoff, but catch a silent interval even if sound returns.
    transition = page.evaluate("""t => audioProbe.samples.filter(
        s=>s.at>=t && s.at<t+600)""", exited)
    if not transition:
        raise RuntimeError("No transition samples")
    if not any(s["db"] >= -55 for s in transition if s["at"] >= exited + 100):
        issues.append("Silent transition to menu")
    enter_cafe(page)
    observe(page, "cafe", issues, True)
    solve(page)
    try:
        page.wait_for_function("audioProbe.events.some(e=>e.phase==='complete')", timeout=14000)
    except PlaywrightTimeout:
        pass
    events, clicks = page.evaluate("[audioProbe.events,audioProbe.starts]")
    print("comparison", json.dumps(events), flush=True)
    if clicks:
        issues.append("Unexpected Play activation")
    if ([e["phase"] for e in events] != ["without", "with", "complete"]
            or any(e["level"] != "cafe" or e["receiver"] != "cafe" for e in events)
            or len({e["revision"] for e in events}) != 1):
        issues.append("Missing or incorrect automatic Cafe comparison")
        return
    for a, b, seconds in zip(events, events[1:], (2, 3)):
        elapsed = b["contextSeconds"] - a["contextSeconds"]
        if not seconds - .03 <= elapsed <= seconds + .5:
            issues.append(f"{a['phase']} lasted {elapsed:.3f}s")
        report = window_report(page, a["seen"] + 150, b["seen"])
        print(a["phase"], report)
        if report["audible"] < 2:
            issues.append(a["phase"] + " silent")


IN_VIEW = """b=>{
  const r=b.getBoundingClientRect();
  return b.tabIndex>=0 && !b.matches(':disabled,[aria-disabled=true]') &&
    !b.closest('[inert],#challenge-settings') && b.checkVisibility({opacityProperty:true}) &&
    r.width>0 && r.height>0 && r.top>=0 && r.left>=0 &&
    r.bottom<=innerHeight && r.right<=innerWidth &&
    b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
}"""


def skip_route(page, route, issues):
    page.locator("#intro-skip").click()
    page.locator("#challenge-cafe").wait_for()
    observe(page, "skip menu", issues, False)
    if route == "skip-cafe":
        enter_cafe(page)
        observe(page, "skip cafe", issues, False)
    if page.evaluate("audioProbe.samples.some(s=>s.db>=-55)"):
        issues.append("Sound before user request")
    if page.locator("#play").get_attribute("aria-pressed") == "true":
        issues.append("Playback selected after Skip")
    if route == "controls":
        controls(page, issues)
        return
    for button in page.get_by_role("button", name=re.compile(r"^Mute\b", re.I)).all():
        if button.evaluate(IN_VIEW):
            issues.append("Off state labeled Mute")
    candidates = page.get_by_role("button", name=re.compile(
        r"^(play\b|(?:start|enable|turn on|resume) (?:with )?(?:sound|audio)\b|sound on\b)", re.I))
    targets = [b for b in candidates.all() if b.evaluate(IN_VIEW)]
    if not targets:
        issues.append("No enabled sound-start button in viewport outside More")
        return
    for _ in range(60):
        if any(b.evaluate("b=>b===document.activeElement") for b in targets):
            page.keyboard.press("Enter")
            observe(page, "keyboard start", issues, True, 2200)
            return
        page.keyboard.press("Tab")
    issues.append("Sound-start unreachable by Tab")


def controls(page, issues):
    # Only this isolated control case may scroll to the original settings.
    play = page.locator("#play")
    play.click()
    page.wait_for_function("audioProbe.samples.some(s=>s.db>=-55)", timeout=6000)
    for label, selector, key, audible in (
        ("mute", "#mute", "Enter", False), ("unmute", "#mute", "Enter", True),
        ("zero", "#volume", "Home", False), ("restore", "#volume", "End", True),
        ("pause", "#play", "Enter", False),
    ):
        page.locator(selector).press(key)
        page.wait_for_timeout(650)
        observe(page, label, issues, audible)


def run(browser, url, route):
    context = browser.new_context(viewport={"width": 1440, "height": 900}, locale="en-US")
    issues, errors = [], []
    try:
        page = context.new_page()
        page.set_default_timeout(15000)
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        def console(msg):
            if msg.type == "error" and not msg.location.get("url", "").endswith("/favicon.ico"):
                errors.append(msg.text)

        page.on("console", console)
        page.add_init_script(PROBE)
        response = page.goto(url, wait_until="domcontentloaded")
        if not response or not response.ok:
            raise RuntimeError("Build unavailable")
        page.locator('#intro-start[aria-disabled="false"]').wait_for(timeout=45000)
        if route in ("natural", "escape"):
            sound_route(page, route, issues)
        else:
            skip_route(page, route, issues)
        if page.locator("#fallback").is_visible():
            errors.append("Renderer fallback")
    except Exception as exc:
        errors.append(str(exc))
    finally:
        context.close()
    status = 2 if errors else 1 if issues else 0
    print(route, ("PASS", "RED", "ERROR")[status], json.dumps(errors or issues), flush=True)
    return status


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("url")
    parser.add_argument("--chrome", help="Chrome executable path (default: installed Chrome channel)")
    routes = ("natural", "escape", "skip-menu", "skip-cafe", "controls")
    parser.add_argument("--route", choices=routes)
    args = parser.parse_args()
    url = urlsplit(args.url)
    if url.scheme != "http" or url.hostname not in ("127.0.0.1", "localhost", "::1") or url.query or url.fragment:
        parser.error("Use the ordinary loopback URL without query or fragment")
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            headless=True, executable_path=args.chrome, channel=None if args.chrome else "chrome",
            args=["--use-angle=d3d11", "--enable-gpu", "--mute-audio"])
        try:
            return max(run(browser, args.url, route) for route in ([args.route] if args.route else routes))
        finally:
            browser.close()


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as exc:
        print("ERROR", str(exc), file=sys.stderr)
        sys.exit(2)
