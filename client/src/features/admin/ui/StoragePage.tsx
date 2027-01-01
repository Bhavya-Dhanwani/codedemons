import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../../shared/api/api'
import { Button } from '../../../shared/components/Button'
import { ConfirmButton } from '../../../shared/components/ConfirmButton'
import { ErrorText, Loading, Muted } from '../../../shared/components/Feedback'
import { Field } from '../../../shared/components/Field'
import { PanelHead } from '../../../shared/components/PanelHead'

type Account = { _id: string; name: string; provider: Provider; limitGB: number; active: boolean; percent: number; error: string; files: number }
type Data = { threshold: number; accounts: Account[]; job: Job }
type Job = { running: boolean; to: string; done: number; total: number; errors: { file: string; reason: string }[] }

const PROVIDERS = {
  imagekit: { label: 'ImageKit', limitGB: 20, hint: 'Dashboard > Developer options', fields: { publicKey: 'Public key', privateKey: 'Private key', urlEndpoint: 'URL endpoint (https://ik.imagekit.io/…)' } },
  cloudinary: { label: 'Cloudinary', limitGB: 25, hint: 'Console > Settings > API keys', fields: { cloudName: 'Cloud name', apiKey: 'API key', apiSecret: 'API secret' } },
  r2: { label: 'Cloudflare R2', limitGB: 1000, hint: 'R2 > bucket. Turn on public access, and add a CORS rule allowing GET and PUT from this site.', fields: { accountId: 'Account ID', accessKeyId: 'Access key ID', secretAccessKey: 'Secret access key', bucket: 'Bucket name', publicUrl: 'Public URL (r2.dev or your domain)' } },
}
type Provider = keyof typeof PROVIDERS

/** /admin/storage: media accounts, their bandwidth, and moving files between them. */
export default function StoragePage() {
  const qc = useQueryClient()
  const list = useQuery({
    queryKey: ['admin', 'storage'],
    queryFn: () => api.get<Data>('/admin/storage'),
    refetchInterval: (q) => (q.state.data?.job.running ? 2000 : false),
  })
  const act = useMutation({
    mutationFn: ({ method, url }: { method: 'post' | 'del'; url: string }) => api[method]('/admin/storage' + url),
    onSettled: () => qc.invalidateQueries(), // moved files change URLs across the site
  })
  const data = list.data
  const job = data?.job
  return (
    <section className="cp-panel">
      <PanelHead
        title="Storage"
        sub={`Uploads go to the active account. At ${data?.threshold ?? 90}% bandwidth it switches to the next one and moves the files.`}
        action={<Button onClick={() => act.mutate({ method: 'post', url: '/check' })} disabled={act.isPending}>Check usage</Button>}
      />
      <ErrorText onDismiss={act.reset}>{act.error?.message || list.error?.message}</ErrorText>
      {job && <Progress job={job} />}
      {!data && <Loading />}
      <ol className="cp-list">
        {data?.accounts.map((a) => (
          <li key={a._id} className="st-row">
            <div className="cp-meta">
              <b>{a.name}</b>
              <span className="mono">
                {PROVIDERS[a.provider].label} · {a.provider === 'r2' ? 'free bandwidth' : `${Math.round(a.percent)}% of bandwidth used`} · {a.files} files
              </span>
              {a.active && <span className="cp-badges"><em>Active</em></span>}
              <ErrorText>{a.error}</ErrorText>
            </div>
            <div className="cp-actions">
              {!a.active && <Button variant="ghost" onClick={() => act.mutate({ method: 'post', url: `/${a._id}/activate` })}>Use for uploads</Button>}
              <Button onClick={() => act.mutate({ method: 'post', url: `/${a._id}/migrate` })} disabled={job?.running}>Move all files here</Button>
              {!a.active && <ConfirmButton onConfirm={() => act.mutate({ method: 'del', url: `/${a._id}` })}>Remove</ConfirmButton>}
            </div>
          </li>
        ))}
      </ol>
      <AddAccount onAdded={() => qc.invalidateQueries({ queryKey: ['admin', 'storage'] })} />
    </section>
  )
}

/** How the move is going; failures grouped by cause, file names tucked away. */
function Progress({ job }: { job: Job }) {
  if (!job.running && !job.total && !job.errors.length) return null
  const causes = new Map<string, string[]>()
  for (const e of job.errors) causes.set(e.reason, [...(causes.get(e.reason) ?? []), e.file])
  return (
    <div className="st-job" role="status">
      <b>{job.running ? 'Moving files' : job.errors.length ? 'Move finished with problems' : 'Move finished'}</b>
      <Muted>{job.done} of {job.total} moved to {job.to}{job.errors.length ? `, ${job.errors.length} failed` : ''}</Muted>
      <progress value={job.done + job.errors.length} max={job.total || 1} />
      {[...causes].map(([reason, files]) => (
        <div key={reason} className="st-cause">
          <p>{reason}</p>
          {files.some(Boolean) && (
            <details>
              <summary>{files.length} {files.length === 1 ? 'file' : 'files'}</summary>
              <ul>{files.map((f, k) => <li key={k}>{f}</li>)}</ul>
            </details>
          )}
        </div>
      ))}
      {!job.running && job.errors.length > 0 && <Muted>Press "Move all files here" to retry. Files already moved are skipped.</Muted>}
    </div>
  )
}

function AddAccount({ onAdded }: { onAdded: () => void }) {
  const [provider, setProvider] = useState<Provider>('cloudinary')
  const p = PROVIDERS[provider]
  const add = useMutation({
    mutationFn: ({ form }: { form: HTMLFormElement }) => {
      const { name, limitGB, ...config } = Object.fromEntries(new FormData(form)) as Record<string, string>
      return api.post('/admin/storage', { name, limitGB, provider, config })
    },
    onSuccess: (_, { form }) => { form.reset(); onAdded() },
  })
  const submit = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); add.mutate({ form: e.currentTarget }) }
  return (
    <form key={provider} className="cp-fields flat" onSubmit={submit}>
      <h2>Add an account</h2>
      <Field label="Service" hint={p.hint}>
        <select value={provider} onChange={(e) => { setProvider(e.target.value as Provider); add.reset() }}>
          {Object.entries(PROVIDERS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
      </Field>
      <Field label="Name"><input name="name" required placeholder={`${p.label} 2`} /></Field>
      {Object.entries(p.fields).map(([key, label]) => (
        <Field key={key} label={label}><input name={key} required autoComplete="off" type={/private|secret/i.test(key) ? 'password' : 'text'} /></Field>
      ))}
      {provider !== 'r2' && <Field label="Monthly bandwidth limit (GB)"><input name="limitGB" type="number" min="1" defaultValue={p.limitGB} required /></Field>}
      <ErrorText>{add.error?.message}</ErrorText>
      <Button type="submit" variant="primary" disabled={add.isPending}>{add.isPending ? 'Connecting' : 'Add account'}</Button>
    </form>
  )
}
