import { sharedSound } from '../renderer/Sound';

interface ToggleSwitchProps {
  checked: boolean;
  label: string;
  onChange: (checked: boolean) => void;
  haptic?: boolean;
  disabled?: boolean;
}

export function ToggleSwitch({ checked, label, onChange, haptic = true, disabled = false }: ToggleSwitchProps) {
  return <button type="button" className="toggle-switch" role="switch" aria-label={label} aria-checked={checked}
    disabled={disabled} aria-disabled={disabled} onClick={() => {
      if (disabled) return;
      onChange(!checked);
      sharedSound.play('toggle');
      if (haptic) sharedSound.haptic('light');
    }}><span className="toggle-knob" aria-hidden="true"><i className="toggle-indicator"/></span></button>;
}
