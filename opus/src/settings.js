// Graphics/world/comfort settings: defaults, persistence (localStorage) and change listeners.
// Boolean options default to ON. Choice options have a `choices` list.

export const WORLD_OPTIONS = [
  { key: 'timeOfDay', label: 'Время суток', choices: [['day', 'день'], ['sunset', 'закат'], ['night', 'ночь']], def: 'sunset' },
  { key: 'season', label: 'Сезон', choices: [['summer', 'лето'], ['autumn', 'осень'], ['winter', 'зима']], def: 'summer' },
];

export const QUALITY_OPTIONS = [
  { key: 'quality', label: 'Качество', choices: [['low', 'низкое'], ['medium', 'среднее'], ['high', 'высокое'], ['ultra', 'максимум'], ['custom', 'своё']], def: 'ultra' },
  { key: 'autoQuality', label: 'Авто-качество по FPS' },
];

export const GRAPHICS_OPTIONS = [
  { key: 'toneMapping', label: 'Тонмаппинг ACES' },
  { key: 'colorGrade', label: 'Цветокоррекция' },
  { key: 'reflections', label: 'Отражения неба (IBL)' },
  { key: 'waterReflections', label: 'Зеркальные отражения в воде' },
  { key: 'atmosphere', label: 'Воздушная дымка' },
  { key: 'mist', label: 'Туман в низинах' },
  { key: 'sunRays', label: 'Лучи солнца' },
  { key: 'lensFlare', label: 'Блики объектива' },
  { key: 'water', label: 'Анимированная вода' },
  { key: 'grass', label: 'Трава и цветы' },
  { key: 'foliageCards', label: 'Листва у трассы' },
  { key: 'wind', label: 'Ветер (деревья, трава)' },
  { key: 'terrainDetail', label: 'Текстуры земли' },
  { key: 'rockDetail', label: 'Рельеф камней, мох, кора' },
  { key: 'cloudShadows', label: 'Тени от облаков' },
  { key: 'contactShadows', label: 'Затенение у основания' },
  { key: 'clouds', label: 'Объёмные облака' },
  { key: 'particles', label: 'Частицы (брызги, искры, листья)' },
  { key: 'leds', label: 'LED-подсветка трассы' },
  { key: 'hiRes', label: 'Повышенная чёткость ×1.3', note: 'со следующего входа в VR' },
  { key: 'farShadows', label: 'Дальние тени' },
  { key: 'detailedTrain', label: 'Детальный поезд' },
  { key: 'life', label: 'Живой мир' },
];

export const COMFORT_OPTIONS = [
  { key: 'speedLines', label: 'Линии скорости' },
  { key: 'shake', label: 'Тряска камеры' },
];

export const ALL_OPTIONS = [...WORLD_OPTIONS, ...QUALITY_OPTIONS, ...GRAPHICS_OPTIONS, ...COMFORT_OPTIONS];

/** Heaviest first: what auto-quality and the lower presets switch off. */
export const DEGRADE_ORDER = [
  'hiRes', 'waterReflections', 'farShadows', 'foliageCards', 'mist', 'grass',
  'sunRays', 'cloudShadows', 'particles', 'rockDetail', 'reflections', 'contactShadows', 'clouds', 'terrainDetail',
];
export const QUALITY_PRESETS = { ultra: 0, high: 2, medium: 6, low: 11 };

const STORAGE_KEY = 'coaster-settings-v2';

class Settings {
  constructor() {
    this.values = {};
    for (const o of ALL_OPTIONS) this.values[o.key] = o.choices ? o.def : true;
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      for (const k of Object.keys(saved)) if (k in this.values && typeof saved[k] === typeof this.values[k]) this.values[k] = saved[k];
    } catch { /* ignore broken storage */ }
    this.listeners = new Map();
    this._applyingPreset = false;
  }

  get(key) { return this.values[key]; }
  option(key) { return ALL_OPTIONS.find((o) => o.key === key); }

  set(key, value) {
    if (this.values[key] === value) return;
    this.values[key] = value;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(this.values)); } catch { /* private mode */ }
    for (const fn of this.listeners.get(key) || []) fn(value);
    for (const fn of this.listeners.get('*') || []) fn(key, value);
    if (key === 'quality' && value !== 'custom') this.applyQuality(value);
    else if (!this._applyingPreset && DEGRADE_ORDER.includes(key) && this.values.quality !== 'custom') this.set('quality', 'custom');
  }

  applyQuality(level) {
    const n = QUALITY_PRESETS[level];
    if (n === undefined) return;
    this._applyingPreset = true;
    DEGRADE_ORDER.forEach((k, i) => this.set(k, i >= n));
    this._applyingPreset = false;
  }

  toggle(key) { this.set(key, !this.values[key]); return this.values[key]; }

  /** Choice options: step to the next/previous choice. */
  cycle(key, dir = 1) {
    const o = this.option(key);
    const i = o.choices.findIndex(([v]) => v === this.values[key]);
    const n = o.choices.length;
    this.set(key, o.choices[(i + (dir < 0 ? -1 : 1) + n) % n][0]);
  }

  /** Display text of a choice option. */
  label(key) {
    const o = this.option(key);
    const c = o.choices && o.choices.find(([v]) => v === this.values[key]);
    return c ? c[1] : this.values[key];
  }

  /** Subscribe; the callback also runs immediately with the current value. */
  on(key, fn) {
    if (!this.listeners.has(key)) this.listeners.set(key, []);
    this.listeners.get(key).push(fn);
    if (key !== '*') fn(this.values[key]);
  }
}

export const settings = new Settings();
