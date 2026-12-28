import { VG } from "./touch.js?v=range-1";

const $ = id => document.getElementById(id);
const put = (id, value) => { if ($(id).textContent !== value) $(id).textContent=value; };
const pair = value => String(value).padStart(2,"0");
const cues = new Map([["slow","Slower"],["hold","Hold pace"],["ready","Ready"]]);

// The linework is stationary. Only redraw when the available touch area changes.
function contours(canvas) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  new ResizeObserver(() => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const d = Math.min(2.5,devicePixelRatio);
    canvas.width = Math.round(w*d);
    canvas.height = Math.round(h*d);
    ctx.scale(d,d);
    const colour = ctx.createRadialGradient(.4*w,.32*h,0,.4*w,.37*h,Math.max(w,h)*.62);
    for (const [at,c] of [[0,"#9affcf"],[.16,"#69fac7a1"],[.42,"#33d6994a"],[.75,"#52db971f"],[1,"#15956400"]])
      colour.addColorStop(at,c);
    ctx.strokeStyle = colour;
    ctx.lineWidth = Math.min(.95,w/360+.08);
    // A fan of contours around a common tangent. No sampled sensor data here.
    for (let i=-35; i<=35; i++) {
      const t = i/35, mid=.32 + .47*t*t*t + .037*t;
      ctx.beginPath();
      ctx.moveTo(-.14*w,(.78+t*.95)*h);
      ctx.bezierCurveTo(.09*w,(.53+t*.78)*h,.16*w,(mid+.064)*h,.43*w,mid*h);
      ctx.bezierCurveTo(.70*w,(mid-.064)*h,.82*w,(-.03+t*.8)*h,1.08*w,(-.29+t*1.1)*h);
      ctx.stroke();
    }
  }).observe(canvas);
}

export function createDeck(preview,stop,release) {
  const surface = $("stroke").parentElement;
  const dialog = $("moreDialog");
  const body = document.body;
  let active=false, model=null, requested=false, target=0;
  function flat() {
    model=null;
    $("receiver3d").parentElement.classList.remove("solid");
    $("angle").hidden=true;
  }
  function loadModel() {
    if (requested) return;
    requested=true;
    contours($("silkGreen"));
    import("./receiver.js").then(({initReceiver})=>{
      model=initReceiver($("receiver3d"),flat);
      if (!model) return;
      $("receiver3d").parentElement.classList.add("solid");
      $("angle").hidden=false;
      model.setSpeed(target);
    }).catch(flat);
  }
  function mount(enabled) {
    if (enabled===active) return;
    active=enabled;
    body.classList.toggle("studio",active);
    $("deck").hidden=$("studioStop").hidden=!active;
    if (active) {
      $("actionSlot").prepend(surface);
      $("plotSlot").append($("responsePlot"));
      $("more").before($("previewEdge"),$("guestRecap"));
      loadModel();
    } else {
      dialog.close();
      focusMode(false);
      model?.setSpeed(0);
      $("touchFooter").before(surface);
      $("channels").before($("responsePlot"));
      document.querySelector(".feedback").append($("guestRecap"),$("previewEdge"));
    }
  }
  $("angle").onclick = () => {
    if (model) $("angle").querySelector("span").textContent=model.cycleView();
  };
  $("studioStop").onclick=stop;
  $("restart").onclick=()=>location.reload();
  $("moreStop").onclick=()=>{dialog.close();stop();};
  $("more").onclick=()=>{release(); dialog.showModal();};
  $("detailsClose").onclick=()=>dialog.close();
  $("leftHand").onchange=()=>body.classList.toggle("leftHanded",$("leftHand").checked);
  $("dim").onclick=()=>{
    const on=body.classList.toggle("dimmed");
    $("dim").setAttribute("aria-pressed",String(on));
    put("dim",on ? "Restore brightness" : "Dim display");
  };
  function focusMode(on) {
    body.classList.toggle("cinematic",on);
    $("cinema").setAttribute("aria-pressed",String(on));
    $("cinema").querySelector("span").textContent=on ? "Exit" : "Focus";
  }
  $("cinema").onclick=async()=>{
    release();
    const on = !body.classList.contains("cinematic");
    focusMode(on);
    try {
      if (on) await document.documentElement.requestFullscreen?.();
      else if (document.fullscreenElement) await document.exitFullscreen();
    } catch { /* Compact view also works without the fullscreen API. */ }
  };
  document.addEventListener("fullscreenchange",()=>{
    if (!document.fullscreenElement) focusMode(false);
  });
  function cueText(cue) {
    for (const id of ["cueMessage","restCue"]) {
      $(id).hidden=!cues.has(cue);
      put(id,cues.has(cue) ? "Host · "+cues.get(cue) : "");
    }
  }
  function render(s,history) {
    mount(s.toy===VG);
    if (!active) return;
    put("role", preview ? "Preview" : "Connected");
    $("role").classList.add("online");
    $("studioStop").disabled=$("moreStop").disabled=!s.armed;
    $("restart").hidden=!preview || s.armed;
    $("previewEdge").hidden=!preview || !s.armed;
    $("more").hidden=!s.armed;
    if (!s.armed && dialog.open) dialog.close();
    cueText(s.armed ? s.cue : null);
    if (s.armed) {
      put("studioClock",pair(Math.floor(s.played/60))+":"+pair(s.played%60));
      put("deckEdges",pair(s.edges));
    }
    put("deckMinimum",s.armed ? s.minimum+"s" : "—");
    put("studioLevel",s.armed ? Math.round(s.bar*100)+"%" : "—");
    $("edgeFill").style.width=(s.armed ? s.bar*100 : 0)+"%";
    const past=history.find(p=>s.stamp-p.t<=780);
    const change=s.armed && past && s.stamp-past.t>400 ? s.bar-past.bar : 0;
    const slope=change>.14 ? [-90,"Rising fast"] : change>.035 ? [-45,"Rising"] :
      change<-.035 ? [45,"Easing"] : [0,"Steady"];
    $("slope").hidden=!s.armed;
    $("slope").style.setProperty("--angle", slope[0]+"deg");
    $("slope").setAttribute("aria-label",slope[1]);
    $("slope").title=slope[1];
  }
  return {
    speed(value) {
      target=value;
      model?.setSpeed(value);
      return !!model;
    },
    render,
    offline() {
      if (!active) return;
      dialog.close();
      $("studioStop").disabled=$("moreStop").disabled=true;
      cueText(null);
      $("more").hidden=true;
      put("role","Offline");
      $("role").classList.remove("online");
      put("studioLevel","—");
      put("deckMinimum","—");
      $("slope").hidden=true;
      put("cap","Offline");
      $("edgeFill").style.width="0%";
    }
  };
}
