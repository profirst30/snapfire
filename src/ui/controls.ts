import type { d } from 'typegpu';

type SelectControlParam<T extends readonly string[] | readonly number[]> = {
  initial: NoInfer<T[number]>;
  options: T;
  onSelectChange: (newValue: NoInfer<T[number]>) => void;
};

type ToggleControlParam = {
  initial: boolean;
  onToggleChange: (newValue: boolean) => void;
};

type SliderControlParam = {
  initial: number;
  min?: number;
  max?: number;
  step?: number;
  onSliderChange: (newValue: number) => void;
};

type VectorSliderControlParam<T extends d.v2f | d.v3f | d.v4f> = {
  initial: T;
  min: T;
  max: T;
  step: T;
  onVectorSliderChange: (newValue: T) => void;
};

type ColorPickerControlParam = {
  initial: d.v3f;
  onColorChange: (newValue: d.v3f) => void;
};

type ButtonControlParam = {
  onButtonClick: (() => void) | (() => Promise<void>);
};

type TextAreaControlParam = {
  initial: string;
  onTextChange: (newValue: string) => void;
};

export function defineControls<const T extends Record<string, unknown>>(controls: {
  [Key in keyof T]:
    | false // short-circuit controls
    | SelectControlParam<
        T[Key] extends readonly string[] | readonly number[]
          ? T[Key]
          : T[Key] extends string[]
            ? string[]
            : number[]
      >
    | ToggleControlParam
    | SliderControlParam
    | VectorSliderControlParam<T[Key] extends d.v2f | d.v3f | d.v4f ? T[Key] : never>
    | ColorPickerControlParam
    | ButtonControlParam
    | TextAreaControlParam;
}) {
  return controls;
}

type AnyControl = Record<string, unknown> | false;

function hex(channel: number): string {
  return Math.round(Math.min(1, Math.max(0, channel)) * 255)
    .toString(16)
    .padStart(2, '0');
}

/** Renders the controls exported by an example into a plain DOM panel */
export function mountControls(controls: Record<string, AnyControl>, panel: HTMLElement): void {
  for (const [name, control] of Object.entries(controls)) {
    if (!control) {
      continue;
    }
    const label = document.createElement('label');
    label.textContent = name;

    if ('onButtonClick' in control) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = name;
      button.addEventListener('click', () => void (control.onButtonClick as () => unknown)());
      panel.append(button);
      continue;
    }
    if ('onSliderChange' in control) {
      const input = document.createElement('input');
      input.type = 'range';
      input.min = String(control.min ?? 0);
      input.max = String(control.max ?? 1);
      input.step = String(control.step ?? 0.01);
      input.value = String(control.initial);
      input.addEventListener('input', () =>
        (control.onSliderChange as (value: number) => void)(Number(input.value)),
      );
      label.append(input);
    } else if ('onToggleChange' in control) {
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = Boolean(control.initial);
      input.addEventListener('change', () =>
        (control.onToggleChange as (value: boolean) => void)(input.checked),
      );
      label.append(input);
    } else if ('onSelectChange' in control) {
      const select = document.createElement('select');
      for (const option of control.options as readonly (string | number)[]) {
        select.append(new Option(String(option), String(option)));
      }
      select.value = String(control.initial);
      select.addEventListener('change', () => {
        const options = control.options as readonly (string | number)[];
        const picked = options.find((option) => String(option) === select.value);
        (control.onSelectChange as (value: unknown) => void)(picked);
      });
      label.append(select);
    } else if ('onColorChange' in control) {
      const input = document.createElement('input');
      input.type = 'color';
      const initial = control.initial as d.v3f;
      input.value = `#${hex(initial.x)}${hex(initial.y)}${hex(initial.z)}`;
      input.addEventListener('input', () => {
        const value = input.value;
        const channel = (offset: number) => parseInt(value.slice(offset, offset + 2), 16) / 255;
        (control.onColorChange as (value: { x: number; y: number; z: number }) => void)({
          x: channel(1),
          y: channel(3),
          z: channel(5),
        });
      });
      label.append(input);
    } else {
      continue;
    }
    panel.append(label);
  }
}
