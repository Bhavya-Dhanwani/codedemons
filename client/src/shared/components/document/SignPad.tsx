import type { Signature } from '../../types/content'
import { useSignPad, type SignMode } from '../../hooks/useSignPad'
import { Button } from '../Button'
import { Field } from '../Field'
import { ErrorText } from '../Feedback'

const MODES: Record<SignMode, { tab: string; hint: string }> = {
  draw: { tab: 'Draw', hint: 'Draw your signature here' },
  type: { tab: 'Type', hint: 'Enter your full name above' },
  upload: { tab: 'Upload', hint: 'Choose a photo of your signature' },
}

type Props = { onSign: (s: Signature) => void; busy?: boolean; label?: string }

/** Signature by drawing, typing the name, or uploading a picture. */
export function SignPad({ onSign, busy, label = 'Sign document' }: Props) {
  const s = useSignPad(onSign)
  return (
    <div className="sign">
      <Field label="Full name"><input value={s.name} onChange={(e) => s.setName(e.target.value)} autoComplete="name" /></Field>
      <Field label="Signature" as="div">
        <div className="cp-tabs sign-modes">
          {(Object.keys(MODES) as SignMode[]).map((m) => (
            <button key={m} type="button" className={s.mode === m ? 'on' : ''} aria-pressed={s.mode === m} onClick={() => s.setMode(m)}>{MODES[m].tab}</button>
          ))}
        </div>
        <div className={'sign-pad ' + s.mode}>
          <canvas ref={s.canvas} width={600} height={180} {...s.pad} onClick={s.mode === 'upload' ? () => s.file.current?.click() : undefined} aria-label="Your signature" />
          {!s.drawn && <span className="sign-hint">{MODES[s.mode].hint}</span>}
          {s.drawn && s.mode !== 'type' && <Button variant="ghost" className="sign-clear" onClick={s.clear}>Clear</Button>}
        </div>
        {s.mode === 'upload' && <Button className="sign-pick" onClick={() => s.file.current?.click()}>{s.drawn ? 'Choose another image' : 'Choose image'}</Button>}
        <input ref={s.file} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={s.onFile} />
        <ErrorText>{s.error}</ErrorText>
      </Field>
      <label className="sign-agree"><input type="checkbox" checked={s.agree} onChange={(e) => s.setAgree(e.target.checked)} /> I've read this document and agree to sign it electronically.</label>
      <Button variant="primary" disabled={!s.ready || busy} onClick={s.sign}>{busy ? 'Signing' : label}</Button>
    </div>
  )
}
