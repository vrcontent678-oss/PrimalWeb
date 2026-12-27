// ─────────────────────────────────────────────────────────────
//  PRIMALWEB SETTINGS: this is the only file you need to edit.
// ─────────────────────────────────────────────────────────────
export const CONFIG = {
  // Paste the App ID of a "Realtime" app from https://dashboard.photonengine.com
  photonAppId: 'f52ff015-4002-4b46-bdbf-5b7664e85f6a',

  // Everyone must use the same region to see each other: 'us', 'eu', 'asia', ...
  photonRegion: 'us',

  // Players only meet players on the same version. Change it when an update breaks old clients.
  gameVersion: '1.2',

  // People per room, spectators included.
  maxPlayers: 10,

  // Voice chat goes directly between players (WebRTC); Photon only introduces them.
  // STUN works on most home networks. Add a TURN server if some players can't hear each other:
  // { urls: 'turn:your.server:3478', username: 'user', credential: 'pass' }
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],

  // Gorilla movement feel
  movement: {
    gravity: 9.8,
    maxArmLength: 1.5,      // metres from head to hand
    jumpMultiplier: 1.1,    // how much of your push becomes speed
    maxJumpSpeed: 6.5,      // metres per second
    taggedJumpMultiplier: 1.2,
    taggedMaxJumpSpeed: 7.5,
    velocityLimit: 0.3,     // pushes slower than this don't launch you
  },

  // Seconds between the end of a round and the next one (Infection and Floor is Lava).
  roundBreak: 6,

  // Floor is Lava: seconds to climb before the lava comes, then how long you have to survive it.
  lavaCountdown: 12,
  lavaRound: 60,
};
