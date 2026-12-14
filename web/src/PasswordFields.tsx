// New-password fields shared by account creation, password change and recovery (UI.md §5.3, §5.9).
import { strengthLevel, strengthScore } from './passwordStrength';
import { strings } from './strings';

/** Same limit as mobile (MIN_MASTER_PASSWORD_LENGTH). */
export const MIN_MASTER_PASSWORD_LENGTH = 12;

/** The browser must not offer to save the master password (SECURITY.md §4.2). */
export const noSaveProps = {
  autoComplete: 'off',
  spellCheck: false,
  translate: 'no',
  'data-1p-ignore': true,
  'data-lpignore': 'true',
} as const;

export function StrengthMeter({ password }: { password: string }) {
  const level = strengthLevel(password);
  const score = strengthScore(password);
  return (
    <p className={`strength strength-${level}`} data-testid="strength">
      <span aria-hidden="true">{'▮'.repeat(score)}{'▯'.repeat(4 - score)}</span> {strings.strength[level]}
    </p>
  );
}

export const newPasswordOk = (password: string, repeat: string): boolean =>
  password.length >= MIN_MASTER_PASSWORD_LENGTH && repeat === password;

export function NewPasswordFields(props: { label?: string; password: string; repeat: string; disabled: boolean; onPassword: (v: string) => void; onRepeat: (v: string) => void }) {
  const tooShort = props.password !== '' && props.password.length < MIN_MASTER_PASSWORD_LENGTH;
  const mismatch = props.repeat !== '' && props.repeat !== props.password;
  return (
    <>
      <label>{props.label ?? strings.masterPassword}
        <input type="password" {...noSaveProps} value={props.password} disabled={props.disabled} onChange={(e) => props.onPassword(e.target.value)} />
      </label>
      {props.password !== '' && <StrengthMeter password={props.password} />}
      {tooShort && <p role="alert">{strings.passwordTooShort}</p>}
      <label>{strings.repeatPassword}
        <input type="password" {...noSaveProps} value={props.repeat} disabled={props.disabled} onChange={(e) => props.onRepeat(e.target.value)} />
      </label>
      {mismatch && <p role="alert">{strings.passwordMismatch}</p>}
    </>
  );
}
