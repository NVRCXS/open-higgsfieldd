/* Orbital flight around the skyscraper axis (x = z = 0). Pure maths, no
   rendering, so scripts can tune a config live and tests can run it in Node. */

export interface FlightConfig {
  radius: number;
  altitude: number;
  /** Ground speed in m/s; angular speed follows from the radius. */
  speed: number;
  /** 1 is clockwise seen from above, -1 is counter-clockwise. */
  direction: 1 | -1;
  radiusSway: number;
  altitudeBob: number;
  /** 1 is the physically correct coordinated-turn bank. */
  bankGain: number;
}

export const ALPHA_FLIGHT: FlightConfig = {
  radius: 46, altitude: 19, speed: 13, direction: 1, radiusSway: 4, altitudeBob: 1.4, bankGain: 1,
};

export const BRAVO_FLIGHT: FlightConfig = {
  radius: 70, altitude: 33, speed: 18, direction: -1, radiusSway: 7, altitudeBob: 2.4, bankGain: 0.9,
};

export interface FlightState {
  angle: number;
  time: number;
  /** Smoothed copies of the config, so live edits ease in instead of popping. */
  radius: number;
  altitude: number;
  speed: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
}

const GRAVITY = 9.81;

export function createFlight(config: FlightConfig, angle: number): FlightState {
  const state: FlightState = {
    angle, time: angle * 3, radius: config.radius, altitude: config.altitude, speed: config.speed,
    x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0,
  };
  stepFlight(state, config, 0);
  return state;
}

/** Advances one step. The nose is the model's +Z, so its right side is -X. */
export function stepFlight(s: FlightState, c: FlightConfig, dt: number) {
  const ease = 1 - Math.exp(-0.8 * dt);
  s.time += dt;
  s.radius += (c.radius - s.radius) * ease;
  s.altitude += (c.altitude - s.altitude) * ease;
  s.speed += (c.speed - s.speed) * ease;

  const swayRate = 0.27;
  const r = s.radius + Math.sin(s.time * swayRate) * c.radiusSway;
  const drift = Math.cos(s.time * swayRate) * swayRate * c.radiusSway;
  s.angle += (c.direction * s.speed * dt) / r;

  const cos = Math.cos(s.angle);
  const sin = Math.sin(s.angle);
  s.x = cos * r;
  s.z = sin * r;
  s.y = s.altitude + Math.sin(s.time * 0.61) * c.altitudeBob;

  /* Velocity = tangent + radial drift; the nose follows the real velocity. */
  const vx = -sin * c.direction * s.speed + cos * drift;
  const vz = cos * c.direction * s.speed + sin * drift;
  s.yaw = Math.atan2(vx, vz);

  const turn = Math.atan((s.speed * s.speed) / (r * GRAVITY)) * c.bankGain;
  s.roll = c.direction * turn + Math.sin(s.time * 1.7) * 0.025;
  s.pitch = 0.05 + s.speed * 0.006 + Math.sin(s.time * 1.1) * 0.02;
}
