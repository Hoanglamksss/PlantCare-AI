import { useRef } from 'react';

type Props = {
  value: string;
  onChange: (value: string) => void;
  invalid?: boolean;
  disabled?: boolean;
};

export function OtpCode({ value, onChange, invalid = false, disabled = false }: Props) {
  const inputs = useRef<Array<HTMLInputElement | null>>([]);
  function focus(index: number) {
    const input = inputs.current[Math.min(5, Math.max(0, index))];
    input?.focus();
    input?.select();
  }

  function insert(index: number, entered: string) {
    const digits = entered.replace(/\D/g, '');
    if (!digits) {
      onChange(value.slice(0, index) + value.slice(index + 1));
      return;
    }
    // Bàn phím OTP có thể gửi cả mã trong một sự kiện nhập.
    const start = digits.length >= 6 ? 0 : Math.min(index, value.length);
    const next = (value.slice(0, start) + digits + value.slice(start + digits.length)).slice(0, 6);
    onChange(next);
    focus(start + digits.length);
  }

  return <fieldset className="otp-entry" data-invalid={invalid || undefined} disabled={disabled}>
    <legend>Mã xác thực 6 số</legend>
    <div className="otp-cells">
      {Array.from({ length: 6 }, (_, index) =>
        <input key={index} ref={element => { inputs.current[index] = element; }}
          name={index === 0 ? 'code' : 'code-' + (index + 1)}
          type="text" inputMode="numeric" autoComplete={index === 0 ? 'one-time-code' : 'off'}
          aria-label={`Chữ số ${index + 1} trên 6`} aria-invalid={invalid || undefined}
          pattern="[0-9]" required value={value[index] ?? ''}
          onFocus={event => event.currentTarget.select()}
          onChange={event => insert(index, event.currentTarget.value)}
          onPaste={event => {
            event.preventDefault();
            insert(index, event.clipboardData.getData('text'));
          }}
          onKeyDown={event => {
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
              event.preventDefault();
              focus(index + (event.key === 'ArrowLeft' ? -1 : 1));
            } else if (event.key === 'Backspace' && !value[index] && index > 0) {
              event.preventDefault();
              onChange(value.slice(0, index - 1));
              focus(index - 1);
            } else if (/^\d$/.test(event.key) && value[index]) {
              event.preventDefault();
              insert(index, event.key);
            }
          }} />
      )}
    </div>
  </fieldset>;
}

export function resendLabel(seconds: number) {
  if (!seconds) return 'Gửi lại mã';
  const minutes = String(Math.floor(seconds / 60)).padStart(2, '0');
  const remainder = String(seconds % 60).padStart(2, '0');
  return `Gửi lại mã sau ${minutes}:${remainder}`;
}
