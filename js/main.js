import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { CONFIG } from './config.js';
import { loadTextures } from './assets.js';
import { buildWorld, WORLD_RADIUS } from './world.js';
import { Locomotion } from './locomotion.js';
import { Avatar, avatarTime } from './avatar.js';
import { Spectator } from './spectator.js';
import { PhotonNet, LocalNet, EV } from './net.js';
import { Voice } from './voice.js';
import { Sound } from './audio.js';
import { Game } from './game.js';
import { SimPlayer } from './sim.js';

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
  const step = async (t) => { $('loading-text').textContent = t; await new Promise((r) => setTimeout(r, 20)); };
  await step('Loading textures');
  const T = await loadTextures(Math.min(8, renderer.capabilities.getMaxAnisotropy()));
  await step('Shaping the ground');
  const world = await buildWorld(scene, renderer, T, { low, shadow: low ? 2048 : 4096, grass: low ? 17000 : 95000, onStep: step });

  // ── cinematic pass (PC only; headsets render straight to the display) ──
  let composer = null;
  if (!low) {
    composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 }));
    composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(innerWidth, innerHeight);
    composer.addPass(new RenderPass(scene, camera)); composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.12, 0.6, 1.6)); composer.addPass(new OutputPass());
  }
  addEventListener('resize', () => {
    if (renderer.xr.isPresenting) return;
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); composer?.setSize(innerWidth, innerHeight);
  });
  renderer.setSize(innerWidth, innerHeight);

  // ── systems ──
  const local = params.has('local'), online = !!CONFIG.photonAppId.trim() && !local;
  const net = online ? new PhotonNet() : new LocalNet(), sound = new Sound(), voice = new Voice(net, sound);
  const game = new Game({ scene, net, voice, sound, shells: low ? 5 : 14 });
  const loco = new Locomotion(world.collision), spectator = new Spectator(camera, $('view'), device.kind === 'mobile', { stick: $('stick'), knob: $('knob'), up: $('up'), down: $('down') });
  const sim = params.has('sim') ? new SimPlayer(loco) : null;
  let self = null, session = null, joined = false, room = '', status = '';

  // ── menu ──
  const save = JSON.parse(localStorage.getItem('primalweb') || '{}');
  $('name').value = save.name || 'Gorilla' + ((Math.random() * 900 + 100) | 0); $('hue').value = save.hue ?? (Math.random() * 360) | 0;
  $('room').value = (params.get('room') || '').toUpperCase().slice(0, 8);
  const swatch = () => { $('swatch').style.background = `hsl(${$('hue').value} 50% 30%)`; }; swatch(); $('hue').addEventListener('input', swatch);
  $('vr').hidden = !device.vr;
  $('watch').textContent = device.vr ? 'Spectate with free camera' : 'Enter with free camera';
  $('watch').classList.toggle('primary', !device.vr);
  $('mode-note').textContent = { headset: device.vr ? 'Headset detected.' : 'This headset browser does not offer VR here. VR needs an https:// page.', mobile: 'Phone or tablet detected. You will fly a spectator camera; swinging needs a VR headset.', pc: device.vr ? 'PC with a VR headset detected.' : 'PC detected. You will fly a spectator camera; swinging needs a VR headset.' }[device.kind];
  $('net-note').hidden = online;
  $('controls').textContent = device.kind === 'mobile' ? 'Left thumb moves, right thumb looks' : 'WASD move · mouse look · E / Q up and down · Shift faster · wheel changes speed · F next player · M mic · Esc frees the mouse';

  const toast = (text, bad) => { const t = $('toast'); t.textContent = text; t.classList.toggle('bad', !!bad); t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 4500); flash(text); };
  const refresh = () => {
    const list = $('players'), rows = [[net.id, game.me.name, game.me.playing], ...[...game.players.values()].map((p) => [p.id, p.name, p.playing])];
    list.replaceChildren(...rows.map(([id, name, playing]) => { const li = document.createElement('li'); li.textContent = name + (id === net.id ? ' (you)' : ''); li.dataset.id = id; li.className = playing ? (game.isIt(id) ? 'it' : 'in') : 'watching'; return li; }));
    const playing = game.playingIds().length;
    $('status').textContent = status; $('mode').textContent = playing < 2 ? 'Tag starts with 2 gorillas' : game.mode === 'infection' ? `Infection: ${game.it.length} of ${playing} caught` : `Tag: ${game.nameOf(game.it[0])} is it`;
    world.setBoard('PRIMALWEB', [room ? `Room ${room}` : online ? 'Public room' : 'Offline', $('mode').textContent, '', ...rows.filter((r) => r[2]).slice(0, 3).map((r) => r[1])]);
  };
  game.onChange = refresh; net.onStatus = (s) => { status = s; refresh(); };
  game.onTagged = () => { toast(game.mode === 'infection' ? 'You are infected. Catch the rest!' : 'You are it!'); sound.tagged(loco.head); buzz(0, 1, 250); buzz(1, 1, 250); };

  const micLabel = () => { const s = voice.live ? 'on' : 'off'; $('mic').dataset.state = s; $('mic').textContent = 'Mic ' + s; };
  const toggleMic = async () => { try { const on = await voice.toggle(); toast(on ? 'Mic on' : 'Mic off'); } catch (e) { toast(e.name === 'NotAllowedError' ? 'Microphone is blocked. Allow it in the browser’s site settings.' : e.message, true); } micLabel(); };
  $('mic').addEventListener('click', toggleMic);
  addEventListener('keydown', (e) => { if (joined && e.code === 'KeyM' && !e.repeat && !e.target.closest('input')) toggleMic(); });

  async function join() {
    if (joined) return; joined = true;
    room = $('room').value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    const me = { name: $('name').value, hue: Number($('hue').value) }; localStorage.setItem('primalweb', JSON.stringify(me)); game.setMe(me);
    sound.resume(); $('menu').hidden = true; $('hud').hidden = false; spectator.enabled = true;
    const wantsMic = $('want-mic').checked;
    try { await net.join(room); game.hello(); }
    catch (e) { console.error(e); const c = e.code || ''; status = 'Offline: ' + ({ invalidAuthentication: 'Photon does not know this App ID. Check js/config.js', maxCcuReached: 'the Photon app is full', serverFull: 'the Photon app is full', roomFull: 'that room is full' }[c] || e.message); toast(status, true); net.leave(); }
    refresh(); if (wantsMic && !voice.track) await toggleMic(); micLabel();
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
      session = null; stopPlaying(); const p = loco.head.clone(); rig.position.set(0, 0, 0); rig.rotation.set(0, 0, 0); camera.scale.setScalar(1);
      spectator.place(p.clone().add(new THREE.Vector3(0, 1.2, 3)), p); spectator.enabled = true; world.grassDensity(1); dispatchEvent(new Event('resize'));
    });
    spectator.enabled = false; world.grassDensity(low ? 1 : 0.4); camera.position.set(0, 0, 0);
    await renderer.xr.setSession(s); fresh = true; beginPlaying(); join();
  }
  $('vr').addEventListener('click', enterVR); $('vr-hud').hidden = !device.vr; $('vr-hud').addEventListener('click', enterVR);

  const handQ = [new THREE.Quaternion(), new THREE.Quaternion()], headQ = new THREE.Quaternion(), rigQ = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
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
      const g = src.gamepad; if (!g || src.hand) continue;
      if (i === 1) { const x = g.axes[2] ?? 0; if (Math.abs(x) > 0.7 && !snap) { snap = true; loco.turn(-Math.sign(x) * Math.PI / 6); } else if (Math.abs(x) < 0.35) snap = false; }
      for (const [b, act] of [[4, toggleMic], [5, spawn]]) { const k = i + ':' + b, on = !!g.buttons[b]?.pressed; if (on && !pressed[k]) act(); pressed[k] = on; }
    }
    return true;
  }

  // short messages in front of your eyes in VR
  const fc = document.createElement('canvas'); fc.width = 1024; fc.height = 128; const ft = new THREE.CanvasTexture(fc); ft.colorSpace = THREE.SRGBColorSpace;
  const label = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.1), new THREE.MeshBasicMaterial({ map: ft, transparent: true, depthTest: false, fog: false, toneMapped: false })); label.position.set(0, -0.16, -1); label.renderOrder = 99; label.visible = false; camera.add(label);
  function flash(text) { const g = fc.getContext('2d'); g.clearRect(0, 0, 1024, 128); g.font = '600 60px system-ui, sans-serif'; g.textAlign = 'center'; g.lineWidth = 12; g.lineJoin = 'round'; g.strokeStyle = 'rgba(8,12,6,.85)'; g.strokeText(text, 512, 84, 1000); g.fillStyle = '#fff'; g.fillText(text, 512, 84, 1000); ft.needsUpdate = true; flash.until = performance.now() + 2500; }

  let follow = 0;
  spectator.onNext = () => {
    const l = [...game.players.values()].filter((p) => p.avatar && p.snaps.length).map((p) => p.avatar.pose.head); if (self) l.push(loco.head);
    if (!l.length) { toast('No gorillas in the room yet'); return; }
    const p = l[follow++ % l.length]; spectator.place(p.clone().add(new THREE.Vector3(1.6, 0.9, 2.2)), p);
  };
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
      loco.boosted = game.isIt(net.id);
      const n = Math.max(1, Math.ceil(dt / 0.022)); for (let i = 0; i < n; i++) loco.update(dt / n); // small steps survive frame drops
      if (loco.position.y < -40 || Math.hypot(loco.head.x, loco.head.z) > WORLD_RADIUS || !Number.isFinite(loco.head.x)) spawn();
      rigQ.setFromAxisAngle(UP, loco.yaw);
      if (session) { rig.position.copy(loco.position); rig.quaternion.copy(rigQ); }
      pose.head.copy(loco.head); pose.headQ.copy(rigQ).multiply(headQ);
      loco.hands.forEach((h, i) => { if (h.tracked) pose.hand[i].copy(h.last); else pose.hand[i].set(i ? 0.28 : -0.28, -0.55, -0.1).applyQuaternion(rigQ).add(loco.head); pose.handQ[i].copy(rigQ).multiply(handQ[i]); });
      if (self) { for (const k of ['head', 'headQ']) self.pose[k].copy(pose[k]); for (const i of [0, 1]) { self.pose.hand[i].copy(pose.hand[i]); self.pose.handQ[i].copy(pose.handQ[i]); } self.setIt(loco.boosted); self.update(dt); }
    }
    if (!session) spectator.update(dt);
    game.update(dt, self && active ? pose : null); avatarTime.value = t; 
    if (session) { eye.copy(pose.head); q.copy(pose.headQ); } else { eye.copy(camera.position); q.copy(camera.quaternion); }
    world.update(t, eye);
    sound.listener(eye, fwd.set(0, 0, -1).applyQuaternion(q), up.set(0, 1, 0).applyQuaternion(q));
    label.visible = !!session && performance.now() < (flash.until || 0);
  }
  renderer.setAnimationLoop((ms, frame) => {
    const t = ms / 1000, dt = Math.min(0.1, Math.max(0, t - last)); last = t; frames++;
    advance(dt, t, frame);
    // The forest's shadows never change, so only redraw them while PC viewers watch moving gorillas.
    if (!low && !session && frames % 2 === 0 && (self || game.playingIds().length)) renderer.shadowMap.needsUpdate = true;
    if (composer && !session) composer.render(); else renderer.render(scene, camera);
  });
  setInterval(() => { // keep networking alive and show who is talking
    for (const li of $('players').children) li.classList.toggle('talking', !!game.players.get(Number(li.dataset.id))?.talking);
  }, 200);
  refresh(); micLabel(); $('loading').classList.add('done'); $('menu').hidden = !!sim; 
  if (params.has('debug')) window.primal = { THREE, renderer, scene, camera, world, loco, game, net, voice, spectator, sound, rig, advance, spawn, device };
}

start().catch((e) => { console.error(e); $('loading').classList.remove('done'); $('loading-text').textContent = /WebGL/i.test(e.message) ? 'This browser could not start WebGL. Turn on hardware acceleration and reload.' : 'PrimalWeb could not start: ' + e.message; });
