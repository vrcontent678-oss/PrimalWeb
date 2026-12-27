// Rooms and messages. PhotonNet is the real thing; LocalNet links tabs of one browser for testing.
import { CONFIG } from './config.js';

export const EV = { POSE: 1, HELLO: 2, GAME: 3, TAG: 4, SIGNAL: 5, TAP: 6, BURN: 7 };

class Net {
  constructor() { this.handlers = {}; this.onJoin = this.onLeave = this.onStatus = () => {}; this.id = 0; this.connected = false; this.peers = new Set(); this.early = []; this.gen = 0; }
  clear() { this.connected = false; this.early.length = 0; for (const p of [...this.peers]) { this.peers.delete(p); this.onLeave(p); } }
  on(code, fn) { this.handlers[code] = fn; }
  emit(code, from, data) {
    if (!this.connected) { if (code !== EV.POSE) this.early.push([code, from, data]); return; } // still joining: keep for later
    try { this.handlers[code]?.(from, data); } catch (e) { console.warn('Ignored a bad message', code, e); }
  }
}

export class PhotonNet extends Net {
  async join(room, kind) {
    this.want = room; this.kind = kind; this.closed = false; const gen = ++this.gen, mine = () => gen === this.gen && !this.closed;
    this.onStatus('Connecting to Photon…');
    const { createRealtimeClient } = await import('@photonengine/realtime-core');
    const c = this.client = await createRealtimeClient({ appId: CONFIG.photonAppId.trim(), appVersion: CONFIG.gameVersion, regionSelection: 'select' });
    c.on('playerJoined', ({ player }) => { if (!mine() || !this.connected || player.number === this.id) return; this.peers.add(player.number); this.onJoin(player.number); });
    c.on('playerLeft', ({ playerNumber }) => { if (mine() && this.peers.delete(playerNumber)) this.onLeave(playerNumber); });
    c.on('disconnected', ({ cause }) => { if (mine()) this.dropped(cause); });
    c.onEvent(EV.POSE, (e) => { if (mine()) this.emit(EV.POSE, e.senderNumber, e.data); }, { asBytes: true });
    for (const code of [EV.HELLO, EV.GAME, EV.TAG, EV.SIGNAL, EV.TAP, EV.BURN]) c.onEvent(code, (e) => { if (mine()) try { this.emit(code, e.senderNumber, JSON.parse(e.data)); } catch { /* not ours */ } });

    // Region choice happens while connecting, so both run together.
    const listing = c.availableRegions(), connecting = c.connect(); connecting.catch(() => {});
    const regions = await listing.catch(() => connecting.then(() => null)); // a failed connect has the useful error
    if (regions) {
      const code = (r) => r.code.toLowerCase().split('/')[0], want = CONFIG.photonRegion.toLowerCase();
      if (!regions.some((r) => code(r) === want)) throw new Error(`Region "${want}" is not enabled. Available: ${regions.map(code).join(', ')}`);
      await c.selectRegion(want);
    }
    await connecting;
    const opts = { maxPlayers: CONFIG.maxPlayers, customProperties: kind, lobbyProperties: Object.keys(kind) };
    const r = room ? await c.joinOrCreateRoom('p_' + room, { ...opts, isVisible: false }) : await c.joinRandomOrCreateRoom(opts, { filter: kind });
    if (!mine()) { c.dispose(); return; }
    this.id = c.localPlayer.number; this.connected = true; this.retry = 0;
    for (const p of r.players) if (p.number !== this.id) this.peers.add(p.number);
    this.onStatus('Online');
    for (const p of this.peers) this.onJoin(p);
    for (const m of this.early.splice(0)) this.emit(...m);
  }
  dropped(cause) {
    const was = this.connected; this.connected = false;
    for (const p of [...this.peers]) { this.peers.delete(p); this.onLeave(p); }
    if (this.closed || !was) return;
    this.client.dispose(); this.again(cause);
  }
  again(cause) {
    const gen = this.gen, wait = Math.min(30, 2 ** (this.retry = (this.retry || 0) + 1));
    this.onStatus(`Lost connection (${cause}). Retrying in ${wait}s`);
    setTimeout(() => { if (!this.closed && gen === this.gen) this.join(this.want, this.kind).catch((e) => { this.client?.dispose(); this.again(e.code || e.message); }); }, wait * 1000);
  }
  get isMaster() { return !this.connected || this.client.room?.isMasterClient !== false; }
  send(code, data, to) {
    if (!this.connected || !this.client.isInRoom || !this.peers.size) return;
    this.client.sendEvent(code, data instanceof Uint8Array ? data : JSON.stringify(data), to ? { targetPlayers: [to] } : { reliable: code !== EV.POSE });
  }
  leave() { this.closed = true; this.gen++; this.clear(); this.client?.dispose(); this.client = null; }
}

export class LocalNet extends Net {
  async join(room, kind) {
    this.id = (Date.now() % 1e8) * 10 + Math.floor(Math.random() * 10); // oldest tab hosts, as in Photon
    this.connected = true; this.seen = new Map();
    const ch = this.ch = new BroadcastChannel('primalweb-' + CONFIG.gameVersion + '-' + (room || kind.map + '-' + kind.mode));
    ch.onmessage = ({ data: m }) => {
      if (m.to && m.to !== this.id) return;
      if (m.bye) { this.drop(m.from); return; }
      if (!this.seen.has(m.from)) { this.seen.set(m.from, 0); this.peers.add(m.from); ch.postMessage({ from: this.id, to: m.from, hi: 1 }); this.onJoin(m.from); }
      this.seen.set(m.from, performance.now());
      if (m.code) this.emit(m.code, m.from, m.data);
    };
    ch.postMessage({ from: this.id, hi: 1 });
    this.timer = setInterval(() => { ch.postMessage({ from: this.id, hi: 1 }); for (const [p, t] of this.seen) if (performance.now() - t > 6000) this.drop(p); }, 1500);
    addEventListener('pagehide', () => { if (this.ch === ch) ch.postMessage({ from: this.id, bye: 1 }); });
    this.onStatus('Local test: only tabs in this browser');
  }
  drop(p) { if (this.seen.delete(p)) { this.peers.delete(p); this.onLeave(p); } }
  get isMaster() { return [...this.peers].every((p) => p > this.id); }
  send(code, data, to) { if (this.connected) this.ch?.postMessage({ from: this.id, code, data, to }); }
  leave() { if (!this.ch) return; clearInterval(this.timer); this.ch.postMessage({ from: this.id, bye: 1 }); this.ch.close(); this.ch = null; this.clear(); }
}
