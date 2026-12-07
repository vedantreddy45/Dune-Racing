import type { PlayerControlInput } from './types.ts';

export interface PadInput extends PlayerControlInput {
  itemHeld: boolean;
  menuHeld: boolean;
}

export function readStandardPad(pad: (Pick<Gamepad, 'connected' | 'mapping' | 'axes'> & {
  buttons: readonly Pick<GamepadButton, 'value'>[];
}) | undefined, previousItem: boolean): PadInput | null {
  if (!pad?.connected || pad.mapping !== 'standard') return null;
  const button = (index: number) => pad.buttons[index]?.value ?? 0;
  const x = Math.max(-1, Math.min(1, pad.axes[0] || 0));
  const stick = Math.sign(x) * Math.max(0, (Math.abs(x) - 0.15) / 0.85);
  const steer = Number(button(14) > 0.5) - Number(button(15) > 0.5);
  const itemHeld = button(2) > 0.5 || button(4) > 0.5;
  return {
    throttle: button(7) - button(6),
    steer: steer || -stick,
    boost: button(0) > 0.5 || button(5) > 0.5,
    handbrake: button(1) > 0.5,
    useItemJustPressed: itemHeld && !previousItem,
    itemHeld,
    menuHeld: button(9) > 0.5,
  };
}
