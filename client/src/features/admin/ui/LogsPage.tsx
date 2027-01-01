import { useQuery } from '@tanstack/react-query'
import { api } from '../../../shared/api/api'
import { EmptyState, ErrorText, Loading } from '../../../shared/components/Feedback'
import { PanelHead } from '../../../shared/components/PanelHead'

type Entry = { _id: string; type: string; name: string; admin: string; ip: string; device: string; userAgent: string; createdAt: string; copy: Record<string, unknown> | null }

/** "Chrome on Windows" from a user agent string. */
const machine = (ua: string) => {
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Unknown browser'
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'unknown system'
  return `${browser} on ${os}`
}

/** /admin/logs: who deleted what, from which device and when. */
export default function LogsPage() {
  const log = useQuery({ queryKey: ['admin', 'deletions'], queryFn: () => api.get<Entry[]>('/admin/deletions'), staleTime: 0 })
  return (
    <section className="cp-panel">
      <PanelHead title="Delete log" sub="Everything deleted from this admin panel, newest first" />
      <ErrorText>{log.error?.message}</ErrorText>
      {log.isPending && <Loading />}
      {log.data && !log.data.length && <EmptyState><p>Nothing has been deleted since logging began.</p></EmptyState>}
      <ol className="cp-list">
        {log.data?.map((e) => (
          <li key={e._id} className="st-row">
            <div className="cp-meta">
              <b>{e.type}: {e.name}</b>
              <span className="mono">{new Date(e.createdAt).toLocaleString()} · {e.admin}</span>
              <span className="mono" title={e.userAgent}>{machine(e.userAgent)} · device {e.device.slice(0, 8) || 'unknown'} · IP {e.ip}</span>
              {e.copy && (
                <details className="log-copy">
                  <summary>Saved copy</summary>
                  {typeof e.copy.body === 'string' && <pre>{e.copy.body}</pre>}
                  <pre>{JSON.stringify(e.copy, null, 2)}</pre>
                </details>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}
