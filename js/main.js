import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { CONFIG } from './config.js';
import { loadTextures } from './assets.js';
import { buildForest } from './world.js';
import { buildBeach } from './beach.js';
import { Locomotion } from './locomotion.js';
import { Avatar, avatarTime } from './avatar.js';
import { Spectator } from './spectator.js';
import { CameraMod, Recorder, Tablet, MODES, download } from './camera.js';
import { PhotonNet, LocalNet, EV } from './net.js';
import { Voice } from './voice.js';
import { Sound } from './audio.js';
import { Game, RULES } from './game.js';
import { Computer } from './computer.js';
import { makeLava } from './lava.js';
import { SimPlayer } from './sim.js';

const MAPS = { forest: { name: 'Forest', build: buildForest }, beach: { name: 'Beach', build: buildBeach } };
const $ = (id) => document.getElementById(id), params = new URLSearchParams(location.search);

// ── what are we running on? ──
async function detect() {
  const ua = navigator.userAgent, forced = params.get('device');
  const headsetUA = /OculusBrowser|Quest|Pico|Wolvic|VivePort|HTC_?VIVE/i.test(ua);
  const appleTouch = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
  const phone = /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || appleTouch;
  let vr = false; try { vr = !!(await navigator.xr?.isSessionSupported('immersive-vr')); } catch { /* blocked */ }
  if (forced === 'mobile' || forced === 'pc') return { kind: forced, vr: forced === 'pc' && vr };
  if (headsetUA || (appleTouch && vr)) return { kind: 'headset', vr };
  // Android phones claim VR support for cardboard viewers; they get the free camera instead.
  return phone ? { kind: 'mobile', vr: false } : { kind: 'pc', vr };
}

async function start() {
  const device = await detect(), low = device.kind !== 'pc';
  document.body.dataset.device = device.kind;
  const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: low, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, low ? 1.4 : 1.75));
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.95;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.xr.enabled = true; renderer.xr.setReferenceSpaceType('local-floor'); renderer.xr.setFoveation(1);

  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.05, 6000), rig = new THREE.Group();
  rig.add(camera); scene.add(rig);
  const shot = camera.clone(); scene.add(shot); // what the page shows; `camera` belongs to the headset
  const step = async (t) => { $('loading-text').textContent = t; await new Promise((r) => setTimeout(r, 20)); };
  await step('Loading textures');
  const T = await loadTextures(Math.min(8, renderer.capabilities.getMaxAnisotropy()));

  // ── maps: built when chosen, swapped in when ready ──
  const save = JSON.parse(localStorage.getItem('primalweb') || '{}'), pick = (list, ...ids) => ids.find((id) => Object.hasOwn(list, id));
  let world = null, wantMap = '', busy = null, onWorld = () => {}, grassK = 1;
  const setGrass = (k) => { grassK = k; world.grassDensity(k); };
  function loadMap(id) {
    wantMap = id;
    return busy ||= (async () => {
      while (world?.id !== wantMap) {
        const id = wantMap; if (!renderer.xr.isPresenting) $('loading').classList.remove('done');
        await step('Shaping the ground');
        const next = await MAPS[id].build(scene, renderer, T, { low, shadow: low ? 2048 : 4096, grass: low ? 17000 : 95000, onStep: step }), old = world;
        next.id = id; world = next; scene.add(next.root); setGrass(grassK);
        if (old) { scene.remove(old.root); old.root.userData.env.dispose(); old.sun.dispose(); old.root.traverse((o) => { o.geometry?.dispose(); if (o.isInstancedMesh) o.dispose(); if (o.material) { if (o.material.map?.isCanvasTexture) o.material.map.dispose(); o.material.dispose(); } }); }
        renderer.shadowMap.needsUpdate = true; onWorld();
      }
      $('loading').classList.add('done');
    })().finally(() => { busy = null; });
  }
  await loadMap(pick(MAPS, params.get('map')) || 'forest');
  const lava = makeLava(); scene.add(lava.mesh);

  // ── cinematic pass (PC only; headsets render straight to the display) ──
  let composer = null;
  if (!low) {
    composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 }));
    composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(innerWidth, innerHeight);
    composer.addPass(new RenderPass(scene, shot)); composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.12, 0.6, 1.6)); composer.addPass(new OutputPass());
  }
  addEventListener('resize', () => {
    shot.aspect = innerWidth / innerHeight; shot.updateProjectionMatrix();
    if (renderer.xr.isPresenting) return; renderer.setSize(innerWidth, innerHeight); composer?.setSize(innerWidth, innerHeight);
  });
  renderer.setSize(innerWidth, innerHeight);

  // ── systems ──
  const local = params.has('local'), online = !!CONFIG.photonAppId.trim() && !local;
  const net = online ? new PhotonNet() : new LocalNet(), sound = new Sound(), voice = new Voice(net, sound);
  const game = new Game({ scene, net, voice, sound, shells: low ? 5 : 14 });
  const loco = new Locomotion(world.collision), spectator = new Spectator(shot, $('view'), device.kind === 'mobile', { stick: $('stick'), knob: $('knob'), up: $('up'), down: $('down') });
  const sim = params.has('sim') ? new SimPlayer(loco) : null;
  let self = null, session = null, joined = false, room = '', status = '';

  // ── menu ──
  $('name').value = save.name || 'Gorilla' + ((Math.random() * 900 + 100) | 0); $('hue').value = save.hue ?? (Math.random() * 360) | 0;
  $('room').value = (params.get('room') || '').toUpperCase().slice(0, 8);
  const swatch = () => { $('swatch').style.background = `hsl(${$('hue').value} 50% 30%)`; }; swatch(); $('hue').addEventListener('input', swatch);
  $('vr').hidden = !device.vr;
  $('watch').textContent = device.vr ? 'Spectate with free camera' : 'Enter with free camera';
  $('watch').classList.toggle('primary', !device.vr);
  $('mode-note').textContent = { headset: device.vr ? 'Headset detected.' : 'This headset browser does not offer VR here. VR needs an https:// page.', mobile: 'Phone or tablet detected. You will fly a spectator camera; swinging needs a VR headset.', pc: device.vr ? 'PC with a VR headset detected.' : 'PC detected. You will fly a spectator camera; swinging needs a VR headset.' }[device.kind];
  $('net-note').hidden = online;
  $('controls').textContent = device.kind === 'mobile' ? 'Left thumb moves, right thumb looks' : 'WASD move · mouse look · E / Q up and down · Shift faster · wheel changes speed · F next player · 1-8 camera modes · T camera menu · M mic · Esc frees the mouse';

  const toast = (text, bad) => { const t = $('toast'); t.textContent = text; t.classList.toggle('bad', !!bad); t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 4500); flash(text); };
  const secs = (from) => Math.max(0, Math.ceil(from - (performance.now() / 1000 - game.start)));
  const modeText = () => {
    const ids = game.playingIds(), name = RULES[game.rule], left = ids.filter((i) => !game.isIt(i)).length;
    if (game.mode === 'casual') return 'Casual: no rules, just play';
    if (game.mode === 'infection') return `Infection: ${game.it.length} of ${ids.length} caught`;
    if (game.mode === 'lava') return secs(CONFIG.lavaCountdown) ? `Climb! Lava in ${secs(CONFIG.lavaCountdown)}` : `Floor is Lava: ${left} left, ${secs(CONFIG.lavaCountdown + CONFIG.lavaRound)}s`;
    if (game.mode === 'over') return game.last ? `${game.nameOf(game.last)} survived longest` : game.rule === 'lava' && left ? `${left} survived the lava` : game.rule === 'lava' ? 'The lava got everyone' : 'Everyone is infected';
    return game.rule === 'infection' ? 'Infection starts with 2 gorillas' : game.rule === 'lava' ? 'Floor is Lava starts with 1 gorilla' : name;
  };
  const refresh = () => {
    const list = $('players'), rows = [[net.id, game.me.name, game.me.playing], ...[...game.players.values()].map((p) => [p.id, p.name, p.playing])];
    list.replaceChildren(...rows.map(([id, name, playing]) => { const li = document.createElement('li'); li.textContent = name + (id === net.id ? ' (you)' : ''); li.dataset.id = id; li.className = playing ? (game.isIt(id) ? 'it' : 'in') : 'watching'; return li; }));
    $('status').textContent = status; $('mode').textContent = refresh.mode = modeText();
    world.setBoard('PRIMALWEB', [`${MAPS[world.id].name} · ${RULES[game.rule]}`, room ? `Room ${room}` : online ? 'Public lobby' : 'Offline', refresh.mode, '', ...rows.filter((r) => r[2]).slice(0, 3).map((r) => r[1])]);
    computer.draw();
  };
  game.onRound = (m) => { // everyone hears about rounds, spectators too
    if (m === 'infection' && game.it[0] !== net.id) toast(`${game.nameOf(game.it[0])} is infected. Run!`);
    if (m === 'lava') { toast('The floor is about to be lava. Climb!'); sound.alarm(); }
    if (m === 'over') { const won = self && !game.isIt(net.id) || game.last === net.id; toast(won ? (game.last ? 'You survived longest!' : 'You survived!') : modeText() + '!'); if (won) sound.cheer(); }
  };
  game.rule = pick(RULES, params.get('mode'), save.rule) || 'infection';
  game.onTagged = () => { if (game.mode === 'lava') { toast('The lava got you! You can walk on it until the next round'); sound.burn(loco.head); } else { if (game.mode !== 'over') toast('You are infected. Catch the rest!'); sound.tagged(loco.head); } buzz(0, 1, 250); buzz(1, 1, 250); };

  // ── the computer by the spawn ──
  const store = () => localStorage.setItem('primalweb', JSON.stringify({ name: game.me.name, hue: game.me.hue, rule: game.rule }));
  const look = (o) => { game.setMe(o); self?.setLook(game.me.hue, game.me.name); $('name').value = game.me.name; $('hue').value = game.me.hue; swatch(); store(); };
  const computer = new Computer({
    state: () => ({ name: game.me.name, hue: game.me.hue, mode: game.rule, modes: Object.entries(RULES), room, map: MAPS[world.id].name, canMode: !room || net.isMaster }),
    setName: (name) => look({ name }), setHue: (hue) => look({ hue }), click: (p) => sound.key(p),
    setRoom: (code) => travel({ room: code }),
    setMode: (rule) => { // a public lobby has one mode, so changing it means changing lobby; a private room follows its host
      if (!room) travel({ rule });
      else if (net.isMaster) { game.setRule(rule); store(); }
      else computer.say('Only the host can change the mode');
    },
  });
  game.onChange = refresh; net.onStatus = (s) => { status = s; refresh(); };

  const micLabel = () => { const s = voice.live ? 'on' : 'off'; $('mic').dataset.state = s; $('mic').textContent = 'Mic ' + s; };
  const toggleMic = async () => { try { const on = await voice.toggle(); toast(on ? 'Mic on' : 'Mic off'); } catch (e) { toast(e.name === 'NotAllowedError' ? 'Microphone is blocked. Allow it in the browser’s site settings.' : e.message, true); } micLabel(); };
  $('mic').addEventListener('click', toggleMic);
  addEventListener('keydown', (e) => { if (joined && e.code === 'KeyM' && !e.repeat && !e.target.closest('input')) toggleMic(); });

  async function connect() { // private rooms exist once per map, so a code works on both sides of a tunnel
    try { await net.join(room && room + '-' + world.id, { map: world.id, mode: game.rule }); game.hello(); }
    catch (e) { console.error(e); const c = e.code || ''; net.leave(); status = 'Offline: ' + ({ invalidAuthentication: 'Photon does not know this App ID. Check js/config.js', maxCcuReached: 'the Photon app is full', serverFull: 'the Photon app is full', roomFull: 'that room is full' }[c] || e.message); toast(status, true); }
    refresh();
  }
  const cleanRoom = (s) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  async function join() {
    if (joined) return; joined = true;
    room = cleanRoom($('room').value); game.setMe({ name: $('name').value, hue: Number($('hue').value) }); self?.setLook(game.me.hue, game.me.name); store();
    sound.resume(); $('menu').hidden = true; $('hud').hidden = false; spectator.enabled = true;
    const wantsMic = $('want-mic').checked; moving = true;
    try { await connect(); } finally { moving = false; }
    if (wantsMic && !voice.track) await toggleMic(); micLabel();
  }
  // Leaves this lobby for another: a new map (through a tunnel), a new game mode, or a room code.
  let moving = false, arriving = false, veil = 0;
  async function travel({ map = world.id, rule = game.rule, room: code = room }) {
    if (moving || !joined) return; moving = true; veil = 1;
    try {
      const to = map !== world.id; room = cleanRoom(code); toast(to ? `Going to ${MAPS[map].name}` : room ? `Joining room ${room}` : `Joining a ${RULES[rule]} lobby`);
      await new Promise((r) => setTimeout(r, 450)); net.leave(); game.reset(); game.rule = rule; store();
      if (to) { arriving = true; try { await loadMap(map); } finally { arriving = false; } }
      veil = 0; await connect();
    } catch (e) { console.error(e); toast('Could not get there: ' + e.message, true); } finally { moving = false; veil = 0; }
  }
  $('watch').addEventListener('click', join);

  // ── VR ──
  const spawn = () => loco.teleport(world.spawns[(Math.random() * world.spawns.length) | 0]);
  function beginPlaying() { self = new Avatar(scene, { hue: game.me.hue, name: game.me.name, self: !sim, shells: low ? 4 : 10 }); spawn(); game.setMe({ playing: true }); }
  function stopPlaying() { self?.dispose(); self = null; game.setMe({ playing: false }); }
  async function enterVR() {
    if (session) return;
    let s;
    try { s = await navigator.xr.requestSession('immersive-vr', { requiredFeatures: ['local-floor'], optionalFeatures: ['hand-tracking'] }); }
    catch (e) { toast('Could not start VR: ' + e.message, true); return; }
    session = s; sound.resume();
    s.addEventListener('end', () => {
      session = null; stopPlaying(); const p = loco.head.clone(); rig.position.set(0, 0, 0); rig.rotation.set(0, 0, 0); if (tablet.open) tablet.toggle(); mod.setMode('free');
      spectator.place(p.clone().add(new THREE.Vector3(0, 1.2, 3)), p); spectator.enabled = true; setGrass(1); dispatchEvent(new Event('resize'));
    });
    spectator.enabled = !low; if (!low) { mod.target = net.id; mod.setMode('third'); mod.snap = true; } setGrass(low ? 1 : 0.4); camera.position.set(0, 0, 0);
    await renderer.xr.setSession(s); fresh = true; beginPlaying(); join();
  }
  $('vr').addEventListener('click', enterVR); $('vr-hud').hidden = !device.vr; $('vr-hud').addEventListener('click', enterVR);

  const handQ = [new THREE.Quaternion(), new THREE.Quaternion()], headQ = new THREE.Quaternion(), rigQ = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
  const grips = [0, 1].map((i) => ({ pos: null, quat: null, grip: false, was: false, trigger: false }));
  let fresh = false, snap = false; const pressed = {};
  function buzz(i, k, ms) { const side = i ? 'right' : 'left'; for (const src of session?.inputSources || []) if (src.handedness === side) src.gamepad?.hapticActuators?.[0]?.pulse?.(k, ms); }
  loco.onTap = (i, p, k) => { sound.tap(p, k); buzz(i, 0.25 + k * 0.5, 35); net.send(EV.TAP, { h: i, k: Math.round(k * 100) / 100 }); };

  function readXR(frame) {
    const space = renderer.xr.getReferenceSpace(), view = frame.getViewerPose(space); if (!view) return false;
    loco.headLocal.copy(view.transform.position); headQ.copy(view.transform.orientation);
    for (const h of loco.hands) h.tracked = false;
    for (const src of session.inputSources) {
      const i = src.handedness === 'left' ? 0 : src.handedness === 'right' ? 1 : -1; if (i < 0) continue;
      const wrist = src.hand?.get('wrist'), pose = wrist ? frame.getJointPose(wrist, space) : src.gripSpace && frame.getPose(src.gripSpace, space);
      if (pose) {
        const h = loco.hands[i]; h.local.copy(pose.transform.position); handQ[i].copy(pose.transform.orientation); h.tracked = true;
        if (wrist) h.local.add(new THREE.Vector3(0, 0, -0.07).applyQuaternion(handQ[i])); // palm centre
        else handQ[i].multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.7, 0, i ? -1.3 : 1.3))); // fist angle to open palm
      }
      const g = src.gamepad; grips[i].grip = !!g?.buttons[src.hand ? 0 : 1]?.pressed; grips[i].trigger = !src.hand && !!g?.buttons[0]?.pressed; if (!g || src.hand) continue;
      if (i === 1) { const x = g.axes[2] ?? 0; if (Math.abs(x) > 0.7 && !snap) { snap = true; loco.turn(-Math.sign(x) * Math.PI / 6); } else if (Math.abs(x) < 0.35) snap = false; }
      for (const [b, act] of [[4, toggleMic], [5, i ? spawn : toggleTablet]]) { const k = i + ':' + b, on = !!g.buttons[b]?.pressed; if (on && !pressed[k]) act(); pressed[k] = on; }
    }
    return true;
  }

  // short messages in front of your eyes in VR
  const fc = document.createElement('canvas'); fc.width = 1024; fc.height = 128; const ft = new THREE.CanvasTexture(fc); ft.colorSpace = THREE.SRGBColorSpace;
  const label = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.1), new THREE.MeshBasicMaterial({ map: ft, transparent: true, depthTest: false, fog: false, toneMapped: false })); label.position.set(0, -0.16, -1); label.renderOrder = 99; label.visible = false; camera.add(label);
  const shroud = new THREE.Mesh(new THREE.SphereGeometry(0.4, 16, 12), new THREE.MeshBasicMaterial({ color: 0, side: THREE.BackSide, transparent: true, opacity: 0, depthTest: false, fog: false })); shroud.renderOrder = 98; shroud.visible = false; shroud.frustumCulled = false; camera.add(shroud); // fades to black between maps
  function flash(text) { const g = fc.getContext('2d'); g.clearRect(0, 0, 1024, 128); g.font = '600 60px system-ui, sans-serif'; g.textAlign = 'center'; g.lineWidth = 12; g.lineJoin = 'round'; g.strokeStyle = 'rgba(8,12,6,.85)'; g.strokeText(text, 512, 84, 1000); g.fillStyle = '#fff'; g.fillText(text, 512, 84, 1000); ft.needsUpdate = true; flash.until = performance.now() + 2500; }

  // ── camera mod ──
  const mod = new CameraMod(shot, world.collision), recorder = new Recorder($('view'));
  onWorld = () => {
    loco.world = mod.world = world.collision; game.lava = world.lava; computer.place(world.root, world.computer); sound.setMap(world.id, world);
    const t = world.tunnel, out = t.at(t.end - 7.5, 1); // arrivals walk out of the tunnel
    if (self) { if (arriving) { loco.teleport(out); const f = new THREE.Vector3(0, 0, -1).applyQuaternion(headQ); loco.turn(t.yawOut - loco.yaw - Math.atan2(-f.x, -f.z)); } else spawn(); mod.snap = true; }
    if (mod.s.mode === 'free') { if (arriving) spectator.place(t.at(t.mouth - 3, 2.2), t.at(t.mouth - 14, 1.6)); else spectator.place(...world.view.map((v) => v.clone())); }
    refresh();
  };
  const ray = new THREE.Raycaster(); spectator.onPress = (x, y) => { if (!joined) return false; shot.updateMatrixWorld(); ray.setFromCamera(new THREE.Vector2(x, y), shot); return computer.click(ray); };
  document.addEventListener('pointerlockchange', () => { $('aim').hidden = !document.pointerLockElement; });
  const subjects = () => { const l = [...game.players.values()].filter((p) => p.avatar && p.snaps.length).map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, pose: p.avatar.pose })); if (self) l.unshift({ id: net.id, name: game.me.name + ' (you)', avatar: self, pose }); return l; };
  const subject = () => { const l = subjects(); return l.find((p) => p.id === mod.target) || l[0]; };
  function nextSubject() {
    const l = subjects(); if (!l.length) { toast('No gorillas in the room yet'); return; }
    const p = l[(l.findIndex((x) => x.id === mod.target) + 1) % l.length]; mod.target = p.id; mod.snap = true; drawPanel();
    if (mod.s.mode === 'free' && !session) spectator.place(p.pose.head.clone().add(new THREE.Vector3(1.6, 0.9, 2.2)), p.pose.head);
  }
  let photoDue = false; const photo = () => { photoDue = true; };
  const tablet = new Tablet(scene, mod, { name: () => subject()?.name || 'Nobody', next: nextSubject, photo });
  function toggleTablet() { tablet.toggle(pose.head, pose.headQ); }
  spectator.onNext = nextSubject; spectator.onLook = (x, y) => mod.drag(x, y); spectator.onWheel = (d) => mod.zoom(d);
  const pickMode = (m) => {
    if (m === 'path' && mod.points.length < 2) { toast('Add at least 2 path points first'); return; }
    if (m === 'free' && mod.s.mode !== 'free') { const f = new THREE.Vector3(0, 0, -1).applyQuaternion(shot.quaternion); spectator.place(shot.position.clone(), shot.position.clone().add(f)); }
    mod.setMode(m);
  };
  const record = () => { if (!recorder.supported) { toast('This browser cannot record video', true); return; } const on = recorder.toggle(() => { $('cam-record').textContent = 'Record'; toast('Clip saved'); }); if (on) { $('cam-record').textContent = 'Stop'; toast('Recording. Press R to stop'); } };
  const addPoint = () => { mod.addPoint(); toast(`Path point ${mod.points.length} added`); };
  const hideHud = () => { const h = $('hud').classList.toggle('clean'); if (h) toast(device.kind === 'mobile' ? 'Tap with two fingers to bring the menu back' : 'Press H to bring the menu back'); };
  $('cam-modes').append(...MODES.map(([m, name], i) => { const b = document.createElement('button'); b.textContent = name; b.dataset.mode = m; b.title = 'Key ' + (i + 1); b.addEventListener('click', () => pickMode(m)); return b; }));
  const sliders = { fov: '°', distance: ' m', height: ' m', side: ' m', smooth: '', roll: '°', spin: '°/s', duration: ' s' };
  for (const k in sliders) $('cam-' + k).addEventListener('input', (e) => mod.set(k, Number(e.target.value)));
  for (const k of ['level', 'walls', 'loop']) $('cam-' + k).addEventListener('change', (e) => mod.set(k, e.target.checked));
  $('cam-who').addEventListener('change', (e) => { mod.target = Number(e.target.value); mod.snap = true; });
  for (const [id, fn] of [['cam-photo', photo], ['cam-record', record], ['cam-point', addPoint], ['cam-clear', () => mod.clearPoints()], ['cam-hide', hideHud]]) $(id).addEventListener('click', fn);
  const togglePanel = () => { $('cam-panel').hidden = !$('cam-panel').hidden; $('cam').setAttribute('aria-expanded', !$('cam-panel').hidden); if (!$('cam-panel').hidden) document.exitPointerLock?.(); drawPanel(); };
  $('cam').addEventListener('click', togglePanel); $('cam-record').hidden = !recorder.supported;
  function drawPanel() {
    if ($('cam-panel').hidden) return; const m = mod.s.mode;
    for (const b of $('cam-modes').children) b.setAttribute('aria-pressed', b.dataset.mode === m);
    for (const k in sliders) { const el = $('cam-' + k); el.value = mod.s[k]; el.nextElementSibling.textContent = (k === 'smooth' ? Math.round(mod.s[k] * 100) + '%' : +mod.s[k].toFixed(1)) + sliders[k]; }
    for (const k of ['level', 'walls', 'loop']) $('cam-' + k).checked = mod.s[k];
    const show = { distance: ['third', 'selfie', 'orbit', 'top'], height: ['third', 'selfie', 'orbit'], side: ['third', 'selfie', 'orbit'], spin: ['orbit'], duration: ['path'], smooth: ['eyes', 'third', 'selfie', 'orbit', 'top', 'tripod'], walls: ['third', 'selfie', 'orbit'], level: ['eyes'], loop: ['path'], roll: ['free', 'eyes', 'third', 'selfie', 'orbit', 'top', 'tripod'] };
    for (const k in show) $('cam-' + k).closest('label').hidden = !show[k].includes(m);
    const l = subjects(), sel = $('cam-who'); if (document.activeElement !== sel) { sel.replaceChildren(...(l.length ? l : [{ id: 0, name: 'Nobody is playing yet' }]).map((p) => new Option(p.name, p.id))); sel.value = subject()?.id ?? 0; } sel.disabled = !l.length;
    $('cam-point').textContent = `Add path point (${mod.points.length})`; $('cam-clear').hidden = !mod.points.length;
  }
  mod.onChange = drawPanel;
  $('hud').addEventListener('click', (e) => { if (e.detail) e.target.closest('button, input')?.blur(); }); // give the keys back to the camera
  addEventListener('keydown', (e) => {
    if (!joined || e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.target.closest('input:not([type=range],[type=checkbox]), select')) return;
    const n = /^Digit([1-8])$/.exec(e.code); if (n) pickMode(MODES[n[1] - 1][0]);
    ({ KeyT: togglePanel, KeyP: photo, KeyR: record, KeyK: addPoint, KeyH: hideHud })[e.code]?.();
  });
  $('view').addEventListener('touchstart', (e) => { if (e.touches.length === 2 && $('hud').classList.contains('clean')) hideHud(); }, { passive: true });

  // the feed: what the shot camera sees while someone on this machine is in VR
  const feed = new THREE.WebGLRenderTarget(low ? 640 : 1280, low ? 360 : 720, { type: THREE.HalfFloatType, samples: low ? 0 : 4 });
  tablet.screen.material.map = feed.texture;
  const mirror = new THREE.Scene(), flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), mirrorQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: feed.texture, depthTest: false })); mirror.add(mirrorQuad);
  function savePhotoFromFeed() { // the page canvas is not the feed on a standalone headset, so read the feed back
    const w = 1920, h = 1080, rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4 }), out = new THREE.WebGLRenderTarget(w, h), prev = renderer.getRenderTarget(), px = new Uint8Array(w * h * 4);
    const pass = new OutputPass(); renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, shot);
    pass.render(renderer, out, rt); renderer.readRenderTargetPixels(out, 0, 0, w, h, px); renderer.setRenderTarget(prev);
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'), img = g.createImageData(w, h);
    for (let y = 0; y < h; y++) img.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4); for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;
    g.putImageData(img, 0, 0); c.toBlob((b) => download(b, 'png')); rt.dispose(); out.dispose(); pass.dispose(); toast('Photo saved to downloads');
  }
  function renderFeed() {
    const prev = renderer.getRenderTarget(), hidden = [label, shroud, tablet.group].filter((o) => o.visible), headShown = self?.headGroup.visible, aspect = shot.aspect;
    for (const o of hidden) o.visible = false; if (self) self.headGroup.visible = !(mod.s.mode === 'eyes' && subject()?.avatar === self);
    renderer.xr.enabled = false; shot.aspect = 16 / 9; shot.updateProjectionMatrix();
    renderer.setRenderTarget(feed); renderer.clear(); renderer.render(scene, shot);
    if (photoDue) { photoDue = false; savePhotoFromFeed(); }
    if (!low) { const a = innerWidth / innerHeight / (16 / 9); mirrorQuad.scale.set(Math.max(1, 1 / a), Math.max(1, a), 1); renderer.setRenderTarget(null); renderer.clear(); renderer.render(mirror, flat); }
    renderer.setRenderTarget(prev); renderer.xr.enabled = true; shot.aspect = aspect; shot.updateProjectionMatrix();
    for (const o of hidden) o.visible = true; if (self) self.headGroup.visible = headShown;
  }
  if (sim) { join().then(refresh); beginPlaying(); }

  // ── main loop ──
  renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = true;
  let last = 0, frames = 0; const fwd = new THREE.Vector3(), up = new THREE.Vector3(), eye = new THREE.Vector3(), q = new THREE.Quaternion();
  const pose = { head: new THREE.Vector3(), headQ: new THREE.Quaternion(), hand: [new THREE.Vector3(), new THREE.Vector3()], handQ: [new THREE.Quaternion(), new THREE.Quaternion()] };
  function advance(dt, t, frame) {
    let active = false;
    if (session && frame) active = readXR(frame); else if (sim && self) { sim.update(dt); headQ.copy(sim.headQ); handQ.forEach((h, i) => h.copy(sim.handQ[i])); active = true; }
    if (active) {
      if (fresh) { fresh = false; spawn(); }
      const mine = game.isIt(net.id); loco.boosted = mine && game.rule === 'infection'; world.collision.floor = mine && game.rule === 'lava' && game.lavaY > world.lava.from + 0.02 ? game.lavaY : null;
      const n = Math.max(1, Math.ceil(dt / 0.022)); for (let i = 0; i < n; i++) loco.update(dt / n); // small steps survive frame drops
      if (loco.position.y < -40 || Math.hypot(loco.head.x, loco.head.z) > world.radius || !Number.isFinite(loco.head.x)) spawn();
      rigQ.setFromAxisAngle(UP, loco.yaw);
      if (session) { rig.position.copy(loco.position); rig.quaternion.copy(rigQ); }
      pose.head.copy(loco.head); pose.headQ.copy(rigQ).multiply(headQ);
      loco.hands.forEach((h, i) => { if (h.tracked) pose.hand[i].copy(h.last); else pose.hand[i].set(i ? 0.28 : -0.28, -0.55, -0.1).applyQuaternion(rigQ).add(loco.head); pose.handQ[i].copy(rigQ).multiply(handQ[i]); });
      if (self) { for (const k of ['head', 'headQ']) self.pose[k].copy(pose[k]); for (const i of [0, 1]) { self.pose.hand[i].copy(pose.hand[i]); self.pose.handQ[i].copy(pose.handQ[i]); } self.setIt(mine); self.update(dt); }
    }
    spectator.moving = mod.s.mode === 'free'; if (!session || !low) spectator.update(dt);
    game.update(dt, self && active ? pose : null);
    const who = subject(); mod.update(dt, who?.pose);
    for (const p of subjects()) if (p.avatar !== self || !self.self) { const own = mod.s.mode === 'eyes' && p.avatar === who?.avatar; p.avatar.headGroup.visible = p.avatar.tag.visible = !own; }
    if (session) { grips.forEach((g, i) => { const on = loco.hands[i].tracked; g.pos = on ? pose.hand[i] : null; g.quat = pose.handQ[i]; if (!on) g.grip = g.trigger = false; }); const b = tablet.update(dt, grips); if (b >= 0) buzz(b, 0.6, 30); }
    const poke = computer.update(dt, self && active ? [0, 1].map((i) => ({ pos: loco.hands[i].tracked && !(tablet.open && (tablet.held === i || tablet.touch.hands[i].over)) ? pose.hand[i] : null, quat: pose.handQ[i], trigger: grips[i].trigger })) : null); if (poke >= 0) buzz(poke, 0.6, 30);
    lava.update(game.lavaY, world.lava.from, t); avatarTime.value = t;
    shroud.material.opacity += THREE.MathUtils.clamp(veil - shroud.material.opacity, -dt * 2, dt * 3); shroud.visible = shroud.material.opacity > 0.01;
    if (session) { eye.copy(pose.head); q.copy(pose.headQ); } else { eye.copy(shot.position); q.copy(shot.quaternion); }
    world.update(t, eye); sound.lava(lava.mesh.visible ? THREE.MathUtils.clamp(1 - (eye.y - game.lavaY) / 9, 0.15, 1) : 0);
    if (joined && !moving && (self ? world.tunnel.inside(loco.head) : mod.s.mode === 'free' && world.tunnel.inside(eye))) travel({ map: world.tunnel.to });
    sound.listener(eye, fwd.set(0, 0, -1).applyQuaternion(q), up.set(0, 1, 0).applyQuaternion(q));
    label.visible = !!session && performance.now() < (flash.until || 0);
  }
  renderer.setAnimationLoop((ms, frame) => {
    const t = ms / 1000, dt = Math.min(0.1, Math.max(0, t - last)); last = t; frames++;
    advance(dt, t, frame);
    // The map's shadows never change, so only redraw them while PC viewers watch moving gorillas.
    if (!low && !session && frames % 2 === 0 && (self || game.playingIds().length)) renderer.shadowMap.needsUpdate = true;
    if (session) { if (low ? tablet.open && frames % 3 === 0 : frames % 2 === 0) renderFeed(); renderer.render(scene, camera); }
    else {
      if (composer) composer.render(); else renderer.render(scene, shot);
      if (photoDue) { photoDue = false; $('view').toBlob((b) => { download(b, 'png'); toast('Photo saved to downloads'); }); }
    }
  });
  setInterval(() => { // keep networking alive and show who is talking
    drawPanel(); game.referee(); if (modeText() !== refresh.mode) refresh();
    for (const li of $('players').children) li.classList.toggle('talking', !!game.players.get(Number(li.dataset.id))?.talking);
  }, 200);
  onWorld(); micLabel(); $('loading').classList.add('done'); $('menu').hidden = !!sim; 
  if (params.has('debug')) window.primal = { THREE, renderer, scene, camera: shot, xrCamera: camera, mod, tablet, feed, recorder, world, loco, game, net, voice, spectator, sound, rig, computer, lava, travel, get moving() { return moving; }, get self() { return self; }, loadMap, get map() { return world; }, advance, spawn, device };
}

start().catch((e) => { console.error(e); $('loading').classList.remove('done'); $('loading-text').textContent = /WebGL/i.test(e.message) ? 'This browser could not start WebGL. Turn on hardware acceleration and reload.' : 'PrimalWeb could not start: ' + e.message; });
