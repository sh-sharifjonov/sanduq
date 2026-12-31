// New-password fields shared by account creation, password change and recovery (UI.md §5.3, §5.9).
import { useEffect, useRef, useState } from 'react';
import { strengthLevel, strengthScore } from './passwordStrength';
import { strings } from './strings';
import { icons } from './Welcome';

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

/**
 * A field that is disabled while the password is checked loses the focus. Put the ref on the first field: after a failed attempt the cursor is back in it.
 * An effect, not a timer: it runs once the field is enabled again. A focus the user moved elsewhere is left alone.
 */
export function useRefocus(error: string | null) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (error !== null && document.activeElement === document.body) ref.current?.focus(); }, [error]);
  return ref;
}

export function StrengthMeter({ password }: { password: string }) {
  const level = strengthLevel(password);
  const score = strengthScore(password);
  return (
    <div className={`strength strength-${level}`} data-testid="strength">
      <span className="bars" aria-hidden="true">{[0, 1, 2, 3].map((i) => <i key={i} className={i < score ? 'on' : ''} />)}</span>
      <p><b>{strings.strength[level]}</b> · {strings.strengthLen(password.length)} · {strings.strengthMin(MIN_MASTER_PASSWORD_LENGTH)}</p>
    </div>
  );
}

export const newPasswordOk = (password: string, repeat: string): boolean =>
  password.length >= MIN_MASTER_PASSWORD_LENGTH && repeat === password;

export function NewPasswordFields(props: { label?: string; password: string; repeat: string; disabled: boolean; onPassword: (v: string) => void; onRepeat: (v: string) => void }) {
  const [shown, setShown] = useState(false);
  const tooShort = props.password !== '' && props.password.length < MIN_MASTER_PASSWORD_LENGTH;
  const mismatch = props.repeat !== '' && props.repeat !== props.password;
  return (
    <>
      <div className="field">
        <label>{props.label ?? strings.masterPassword}
          <input type={shown ? 'text' : 'password'} {...noSaveProps} value={props.password} disabled={props.disabled} onChange={(e) => props.onPassword(e.target.value)} />
        </label>
        <button type="button" className="eye" aria-label={shown ? strings.hidePassword : strings.showPassword} aria-pressed={shown} onClick={() => setShown(!shown)}>{shown ? icons.eyeOff : icons.eye}</button>
      </div>
      {props.password !== '' && <StrengthMeter password={props.password} />}
      {tooShort && <p role="alert">{strings.passwordTooShort}</p>}
      <div className="field">
        <label>{strings.repeatPassword}
          <input type={shown ? 'text' : 'password'} {...noSaveProps} value={props.repeat} disabled={props.disabled} onChange={(e) => props.onRepeat(e.target.value)} />
        </label>
        {props.repeat !== '' && !mismatch && <span className="match" aria-hidden="true">{icons.check}</span>}
      </div>
      {mismatch && <p role="alert">{strings.passwordMismatch}</p>}
    </>
  );
}
