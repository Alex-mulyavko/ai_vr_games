const labels = {
  firs: "Детализированные пихты и подлесок",
  cliffs: "Фотограмметрические скалы",
  rays: "Солнечные лучи и дымка",
  mirror: "Отражения гор и трассы в озере",
  cloudFlight: "Пролёт сквозь облака",
  planet: "Планета с кольцами",
  cabin: "Материалы вагонетки",
  wind: "Ветер в кронах",
  birds: "Стаи птиц",
  magnets: "Магнитные ускорители и подсветка",

  icePbr: "PBR-текстуры льда",
  probes: "Местные отражения кристаллов",
  relief: "Глубина и пузырьки во льду",
  scatter: "Рассеивание света в толще льда",
  adapt: "Адаптация к освещению",
  ripples: "Волны и подводные блики",
  debris: "Лавина и ледяные осколки",
  fauna: "Рыбы и пузырьки в озере",
};
type Feature = keyof typeof labels;
const keys = Object.keys(labels) as Feature[];
export const fx = Object.fromEntries(
  keys.map((key) => [key, { value: 0 }]),
) as Record<Feature, { value: number }>;
const presets = [
  ["Performance", ".85", "0", "000001000100001000"],
  ["Balanced", "1", "1024", "101011111110011111"],
  ["High", "1", "1024", "111111111111111111"],
  ["Ultra", "1.15", "2048", "111111111111111111"],
];
export function graphics(apply: () => void) {
  const dialog = document.querySelector<HTMLDialogElement>("#graphics")!;
  const quality = document.querySelector<HTMLSelectElement>("#quality")!;
  const shadows = document.querySelector<HTMLSelectElement>("#shadows")!;
  const preset = document.querySelector<HTMLSelectElement>("#preset")!;
  const open = document.getElementById("settings")!;
  for (const [name] of presets) preset.add(new Option(name, name));
  preset.add(new Option("Свои настройки", "custom"));
  preset.options[4].disabled = true;
  const checks = keys.map((key) => {
    const label = document.createElement("label"),
      input = document.createElement("input");
    input.type = "checkbox";
    input.id = key;
    label.append(input, labels[key]);
    dialog.querySelector("#effects")!.append(label);
    return input;
  });
  function sync() {
    const bits = checks
      .map((box, i) => String((fx[keys[i]].value = Number(box.checked))))
      .join("");
    const current = presets.find(
      ([, q, s, b]) => q === quality.value && s === shadows.value && b === bits,
    );
    preset.value = current?.[0] ?? "custom";
    open.textContent = "Графика · " + preset.selectedOptions[0].text;
    try {
      localStorage.setItem(
        "astra.graphics.v1",
        JSON.stringify([quality.value, shadows.value, bits]),
      );
    } catch {}
    apply();
  }
  function load(q: string, s: string, bits: string) {
    quality.value = q;
    shadows.value = s;
    checks.forEach((box, i) => (box.checked = bits[i] === "1"));
    sync();
  }
  preset.onchange = () => {
    const [, q, s, b] = presets[preset.selectedIndex];
    load(q, s, b);
  };
  for (const input of [quality, shadows, ...checks]) input.onchange = sync;
  open.onclick = () => dialog.showModal();
  dialog.querySelector("button")!.onclick = () => dialog.close();
  window.addEventListener(
    "keydown",
    (e) => {
      if (dialog.open && e.code === "Space") e.stopImmediatePropagation();
    },
    true,
  );
  let config = presets[1].slice(1);
  try {
    const stored = JSON.parse(
      localStorage.getItem("astra.graphics.v1") ?? "null",
    );
    if (Array.isArray(stored) && /^[01]{10}$/.test(stored[2])) {
      const profile = presets.find(
        ([, q, z, b]) =>
          q === stored[0] && z === stored[1] && b.startsWith(stored[2]),
      );
      stored[2] += (profile ?? presets[1])[3].slice(10);
    }
    if (
      Array.isArray(stored) &&
      [".85", "1", "1.15"].includes(stored[0]) &&
      ["0", "1024", "2048"].includes(stored[1]) &&
      /^[01]{18}$/.test(stored[2])
    )
      config = stored;
    else {
      const old = localStorage.getItem("astra.shadows");
      if (old && ["0", "1024", "2048"].includes(old)) config[1] = old;
    }
  } catch {}
  load(config[0], config[1], config[2]);
}
