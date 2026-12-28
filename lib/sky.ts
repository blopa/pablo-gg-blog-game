import { type Rgb, WHITE, brightness, filterColor, isHexColor, mixColors, parseColor } from "./color";
import { scatter } from "./scatter";
import { type Report, type Shape, atLeastZero, checkFields, isRecord, num, obj, oneOf, positive, show } from "./schema";

// The time of day and the weather (the optional `sky` of game.json). Both are worked out from one number, how
// long the game has been played, so there is nothing to keep going and little to save: the same moment of a game
// always has the same light and the same rain. The scene draws it (phaser/Sky.ts).

/** Every weather the game can draw. Which ones a game has, and how often, is up to its game.json. */
export const WEATHERS = ["rain"] as const;
export type WeatherName = (typeof WEATHERS)[number];

/** The colour everything is seen through at an hour of the day. White is as drawn. */
export type LightKey = { hour: number; color: string };

export type WeatherRules = {
  /** The share of the forecast that is this weather, 0 to 1. */
  chance: number;
  /** The colour everything is seen through while it lasts, on top of the light of the hour. */
  shade: string;
  /** How many drops are in the air at once, on a screen of the smallest size the game is played at. */
  drops: number;
  /** How fast they fall, in pixels per second. */
  speed: number;
  /** How far they drift sideways for every pixel they fall. */
  slant: number;
};

export type SkyRules = {
  /** How long a day of 24 hours takes, in minutes of play. */
  dayMinutes: number;
  /** The hour a new game starts at. */
  startHour: number;
  /** It is night from one hour to the other: the flag sky.night is set. */
  night: { from: number; to: number };
  /** The light over the day, by hour. Between two of them it changes little by little, and the last goes on to the first. */
  light: LightKey[];
  /** The colour of lamplight. */
  lamp: string;
  /** How far the hero's own light reaches in the dark, in pixels. 0 for none. */
  lantern: number;
  /** The pixels of a `window` tile that light up in the dark, and the colour they get. */
  window?: { glass: string; lit: string };
  /** What makes this game's forecast its own. */
  seed: number;
  /** The weather can change once every this many hours. */
  weatherHours: number;
  weather?: Partial<Record<WeatherName, WeatherRules>>;
};

/** What the sky does over a map: the light and the weather, only the sound of it through a roof, or nothing. */
export const SKY_MODES = ["open", "roof", "none"] as const;
export type SkyMode = (typeof SKY_MODES)[number];

/** Set while it is night, and while there is that weather (`sky.rain`), wherever the hero is. */
export const NIGHT_FLAG = "sky.night";
export const weatherFlag = (name: WeatherName) => `sky.${name}`;
/** The counter with the minutes that were slept away. */
export const SKIPPED_COUNTER = "sky.skipped";

const HOUR = 60;
const DAY = 24 * HOUR;
/** How long a weather takes to come and to go, in minutes of the game. */
const FRONT = 25;

const mod = (value: number, by: number) => ((value % by) + by) % by;

/** The clock: minutes since the midnight before the game began. */
export const skyMinutes = (rules: SkyRules, playedMs: number, skipped = 0) => rules.startHour * HOUR + (playedMs / (rules.dayMinutes * 60_000)) * DAY + skipped;

/** The hour of the day, 0 to 24, with the minutes as a fraction. */
export const hourOf = (minutes: number) => mod(minutes, DAY) / HOUR;

/** How long until it is `hour` again: never 0, so a whole day at the hour itself. */
export const minutesUntil = (minutes: number, hour: number) => mod(hour * HOUR - minutes, DAY) || DAY;

export function isNight(rules: SkyRules, minutes: number): boolean {
  const hour = hourOf(minutes);
  const { from, to } = rules.night;
  return from < to ? hour >= from && hour < to : hour >= from || hour < to;
}

/** The light of the hour, without the weather. */
export function daylight(rules: SkyRules, minutes: number): Rgb {
  const hour = hourOf(minutes);
  const keys = rules.light;
  const next = keys.findIndex((key) => key.hour > hour);
  const to = keys[next === -1 ? 0 : next];
  const from = keys[(next === -1 ? keys.length : next === 0 ? keys.length : next) - 1];
  const span = mod(to.hour - from.hour, 24) || 24;
  return mixColors(parseColor(from.color), parseColor(to.color), mod(hour - from.hour, 24) / span);
}

/** The weather of one stretch of the forecast. */
function forecast(rules: SkyRules, slot: number): WeatherName | null {
  let roll = scatter(slot, rules.seed);
  for (const name of WEATHERS) {
    const chance = rules.weather?.[name]?.chance ?? 0;
    if (roll < chance) return name;
    roll -= chance;
  }
  return null;
}

/** The weather now, and how much of it: it comes and goes little by little (0 to 1). */
export function weatherAt(rules: SkyRules, minutes: number): { name: WeatherName; level: number } | null {
  const length = rules.weatherHours * HOUR;
  const slot = Math.floor(minutes / length);
  const name = forecast(rules, slot);
  if (!name) return null;
  const into = minutes - slot * length;
  const front = Math.min(FRONT, length / 2);
  const coming = forecast(rules, slot - 1) === name ? 1 : Math.min(1, into / front);
  const going = forecast(rules, slot + 1) === name ? 1 : Math.min(1, (length - into) / front);
  return { name, level: Math.min(coming, going) };
}

/** The colour everything is seen through now: the light of the hour, and the weather's over it. */
export function ambientLight(rules: SkyRules, minutes: number): Rgb {
  const light = daylight(rules, minutes);
  const weather = weatherAt(rules, minutes);
  if (!weather) return light;
  return filterColor(light, mixColors(WHITE, parseColor(rules.weather![weather.name]!.shade), weather.level));
}

/** From this bright on no lamp is seen, and from this dark on they are at their brightest. */
const DAY_BRIGHT = 0.75;
const NIGHT_BRIGHT = 0.56;

/** How much the lamps show in this light, 0 to 1. */
export const glowIn = (ambient: Rgb) => Math.min(1, Math.max(0, (DAY_BRIGHT - brightness(ambient)) / (DAY_BRIGHT - NIGHT_BRIGHT)));

const hour = num({ min: 0, max: 24 });
const FIELDS: Record<string, Shape> = {
  dayMinutes: positive(),
  startHour: hour,
  night: obj({ from: hour, to: hour }),
  lantern: atLeastZero(true),
  seed: num({ integer: true }),
  weatherHours: positive(),
};
const WEATHER: Record<string, Shape> = { chance: num({ min: 0, max: 1 }), drops: positive(true), speed: positive(), slant: num() };

/** Checks the `sky` of game.json. */
export function checkSky(raw: unknown, report: Report): void {
  if (!isRecord(raw)) return report.error("sky", `must be an object with ${Object.keys(FIELDS).join(", ")}, light and lamp (got ${show(raw)})`);
  const color = (where: string, field: string, value: unknown) => {
    if (!isHexColor(value)) report.error(where, `${field} must be a colour like "#7283c4" (got ${show(value)})`);
  };
  checkFields(raw, FIELDS, ["light", "lamp", "window", "weather"], "sky", report);
  color("sky", "lamp", raw.lamp);

  if (!Array.isArray(raw.light) || raw.light.length === 0) report.error("sky", `light must be a list of { "hour": 0, "color": "#7283c4" } (got ${show(raw.light)})`);
  else {
    let before = -1;
    for (const [index, key] of raw.light.entries()) {
      const where = `sky.light[${index}]`;
      if (!isRecord(key)) {
        report.error(where, `must be { "hour": 0, "color": "#7283c4" } (got ${show(key)})`);
        continue;
      }
      checkFields(key, { hour: num({ min: 0, max: 23.99 }) }, ["color"], where, report);
      color(where, "color", key.color);
      if (typeof key.hour !== "number") continue;
      if (key.hour <= before) report.error(where, `hour must be later than the one before it (got ${key.hour} after ${before})`);
      before = key.hour;
    }
  }

  if (raw.window !== undefined) {
    if (!isRecord(raw.window)) report.error("sky.window", `must be { "glass": "#262b44", "lit": "#fee761" } (got ${show(raw.window)})`);
    else {
      checkFields(raw.window, {}, ["glass", "lit"], "sky.window", report);
      color("sky.window", "glass", raw.window.glass);
      color("sky.window", "lit", raw.window.lit);
    }
  }

  if (raw.weather === undefined) return;
  if (!isRecord(raw.weather)) return report.error("sky.weather", `must be an object with ${oneOf(WEATHERS)} (got ${show(raw.weather)})`);
  let chances = 0;
  for (const [name, spec] of Object.entries(raw.weather)) {
    const where = `sky.weather.${name}`;
    if (!(WEATHERS as readonly string[]).includes(name)) report.error("sky.weather", `${name} is not a weather the game can draw (it draws ${oneOf(WEATHERS)})`);
    else if (!isRecord(spec)) report.error(where, `must be an object with ${Object.keys(WEATHER).join(", ")} and shade (got ${show(spec)})`);
    else {
      checkFields(spec, WEATHER, ["shade"], where, report);
      color(where, "shade", spec.shade);
      if (typeof spec.chance === "number") chances += spec.chance;
    }
  }
  if (chances > 1) report.error("sky.weather", `the chances add up to ${chances}, and there is only 1 to share`);
}
