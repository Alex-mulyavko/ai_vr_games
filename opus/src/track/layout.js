// Coaster layout, described as a sequence of sections driven by a "turtle".
// The turtle walks the rider's HEARTLINE (the eye position of the front-seat rider).
//
// Section fields (all optional except len):
//   len     - length in metres
//   yaw     - change of heading in degrees (+ = turn left)
//   pitch   - change of pitch in degrees (+ = nose up). 360 = vertical loop
//   rollBy  - extra roll in degrees, eased over the section (360 = heartline roll)
//   bank    - peak bank angle in degrees for a turn (sign is chosen automatically from yaw)
//   drift   - lateral offset in metres (+ = to the right), used so loops don't overlap themselves
//   zone    - physics zone: 'station' | 'launch' | 'booster' | 'brake' | 'lift' | 'relaunch'
//   params  - per-section overrides of the zone parameters (target, accel, decel, stopAt, hold)
//   dark    - unlit tunnel interior
//   tags    - scenery hooks: 'canyon', 'lake', 'arch', 'chopper', 'waterfall'
//   tunnel  - true: a rock tunnel is built around this section
//   name    - label shown in the debug report
//
// Rates are distributed with a smoothstep profile so curvature ramps in and out (no jerk at
// section joints). The last section is followed by an automatic closing segment back to the start.
// Check any change with `npm run track-report` (speeds, G-forces, clearance).

export const START = { x: 0, y: 3.2, z: 0, yaw: 0 };

export const SECTIONS = [
  { name: 'station', len: 22, zone: 'station' },
  { name: 'launch', len: 50, zone: 'launch' },
  { name: 'pre-hat', len: 3 },

  // --- Top hat: straight up, a quarter twist on the vertical wall, over the top, 100° drop
  { name: 'tophat pull-up', len: 62, pitch: 90 },
  { name: 'wall twist', len: 10, yaw: 90 },
  { name: 'tophat crest', len: 48, pitch: -190 },
  { name: 'tophat drop', len: 3 },
  { name: 'tophat pull-out', len: 70, pitch: 100 },

  // --- Airtime hill + sharp ejector wave
  { name: 'airtime up', len: 30, pitch: 30 },
  { name: 'airtime crest', len: 64, pitch: -60 },
  { name: 'airtime down', len: 30, pitch: 30 },
  { name: 'ejector up', len: 16, pitch: 22, tags: ['chopper'] },
  { name: 'ejector crest', len: 54, pitch: -44 },
  { name: 'ejector down', len: 16, pitch: 22 },

  // --- Vertical loop
  { name: 'loop', len: 126, pitch: 360, drift: 9 },
  { name: 'after loop', len: 50 },

  // --- Immelmann: half loop up, half roll out on top, heading reversed
  { name: 'immelmann up', len: 68, pitch: 145 },
  { name: 'immelmann roll', len: 26, pitch: 35, rollBy: 180, drift: -10 },
  { name: 'immelmann drop', len: 34, pitch: -65, drift: 10 },
  { name: 'immelmann pull-out', len: 48, pitch: 65 },

  // --- Heartline roll
  { name: 'heartline roll', len: 36, rollBy: -360, tags: ['arch'] },

  // --- Overbanked turn up high
  { name: 'overbank rise', len: 22, pitch: 30 },
  { name: 'overbank turn', len: 70, yaw: 70, bank: 120, pitch: -30 },
  { name: 'dive', len: 34, pitch: -40 },
  { name: 'dive pull-out', len: 38, pitch: 40 },

  // --- Double corkscrew
  { name: 'cork 1 up', len: 14, pitch: 18 },
  { name: 'corkscrew 1', len: 46, pitch: -36, rollBy: 360, drift: 8 },
  { name: 'cork 1 down', len: 14, pitch: 18 },
  { name: 'cork 2 up', len: 14, pitch: 18 },
  { name: 'corkscrew 2', len: 46, pitch: -36, rollBy: 360, drift: 8 },
  { name: 'cork 2 down', len: 14, pitch: 18 },

  // --- Dark tunnel: turn and drop in the dark, stop, second launch
  { name: 'tunnel rise', len: 30, pitch: 22 },
  { name: 'tunnel ramp', len: 14 },
  { name: 'tunnel crest', len: 20, pitch: -22 },
  { name: 'dark turn', len: 60, yaw: 75, bank: 55, pitch: -16, tunnel: true, dark: true },
  { name: 'dark pull-out', len: 20, pitch: 16, tunnel: true, dark: true },
  { name: 'relaunch', len: 64, zone: 'relaunch', tunnel: true, dark: true, params: { stopAt: 22 } },
  { name: 'tunnel exit', len: 12, tunnel: true },

  // --- Snap turn + slow flight roll on a hill
  { name: 'snap turn', len: 55, yaw: -35, bank: 78 },
  { name: 'flight up', len: 22, pitch: 26 },
  { name: 'flight roll', len: 56, pitch: -52, rollBy: 360 },
  { name: 'flight down', len: 22, pitch: 26 },

  // --- Cobra roll: two half inversions, heading reversed
  { name: 'cobra rise', len: 22, pitch: 40 },
  { name: 'cobra twist A', len: 24, rollBy: 180 },
  { name: 'cobra dive A', len: 52, pitch: -220, yaw: -90 },
  { name: 'cobra mid', len: 6 },
  { name: 'cobra loop B', len: 52, pitch: 220, yaw: -90 },
  { name: 'cobra twist B', len: 24, rollBy: 180 },
  { name: 'cobra exit', len: 22, pitch: -40 },

  // --- Canyon run, low over the lake
  { name: 'canyon', len: 110, yaw: 10, bank: 35, tags: ['canyon'] },
  { name: 'lake run', len: 90, yaw: -60, bank: 25, tags: ['lake'] },

  // --- Zero-g stall: hang upside down over a crest
  { name: 'stall climb', len: 36, pitch: 35 },
  { name: 'stall roll in', len: 16, pitch: -23, rollBy: 180 },
  { name: 'stall inverted', len: 16, pitch: -24 },
  { name: 'stall roll out', len: 16, pitch: -23, rollBy: 180 },
  { name: 'stall pull-out', len: 36, pitch: 35 },

  // --- Rising helix
  { name: 'helix entry', len: 14, pitch: 5 },
  { name: 'helix', len: 170, yaw: -360, bank: 76 },
  { name: 'helix exit', len: 14, pitch: -5 },

  // --- False finish: brakes, then a chain lift and one more drop
  { name: 'false finish', len: 34, zone: 'brake', params: { target: 6.5 } },
  { name: 'lift entry', len: 18, pitch: 32, zone: 'lift' },
  { name: 'chain lift', len: 46, zone: 'lift' },
  { name: 'lift crest', len: 20, pitch: -32, zone: 'lift' },
  { name: 'final drop', len: 36, pitch: -60, tags: ['waterfall'] },
  { name: 'final plunge', len: 10 },
  { name: 'final pull-out', len: 46, pitch: 60 },

  // --- Wave turn (overbanked reversal)
  { name: 'wave rise', len: 26, pitch: 35 },
  { name: 'wave turn', len: 100, yaw: -160, bank: 115, pitch: -35 },
  { name: 'wave dive', len: 30, pitch: -30 },
  { name: 'wave pull-out', len: 32, pitch: 30 },

  // --- Low, fast run home through the forest (solved automatically to meet the station)
  { name: 'home run', home: true, radius: 55, bank: 55, endHeight: 3, tags: ['chopper'] },
  { name: 'bunny 1 up', len: 12, pitch: 22 },
  { name: 'bunny 1 crest', len: 22, pitch: -44 },
  { name: 'bunny 1 down', len: 12, pitch: 22 },
  { name: 'bunny 2 up', len: 12, pitch: 20 },
  { name: 'bunny 2 crest', len: 20, pitch: -40 },
  { name: 'bunny 2 down', len: 12, pitch: 20 },

  // --- Brake run (closing segment to the station follows automatically)
  { name: 'brakes', len: 40, zone: 'brake' },
];

// Physics parameters per zone
export const ZONES = {
  station: { stopAt: 13 },            // stop position measured from the start of the track
  launch: { target: 37, accel: 22 },   // m/s, m/s^2  (~133 km/h in ~1.7 s)
  booster: { target: 31, accel: 12 },
  brake: { target: 7, decel: 9 },
  lift: { target: 4.5, accel: 6 },      // chain lift speed
  relaunch: { stopAt: 20, hold: 2.5, decel: 6, target: 30, accel: 16 },
};
