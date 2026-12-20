import type { FlowSection, MediaFlow } from '../../../vendor/experiences/flow'
import { Link } from '../../app/router'
import { fetchMedia, fetchSeries, fetchSeriesDetail, thumbnailUrl } from '../../data/client'
import { useQuery } from '../../data/hooks'
import { pickLocalFile } from '../direct/DirectPlaybackHost'
import { useLang, useT } from '../../i18n'
import { landingPath } from './composition'

const tile = 'block overflow-hidden rounded-xl border border-[color:var(--line)] bg-[color:var(--bg-raised)] p-4 hover:border-current focus-visible:outline-2'

function FlowCollection({ section }: { section: FlowSection }) {
  const zh = useLang().lang === 'zh'
  const series = section.bind === 'series'
  const query = useQuery(series ? 'series:flow:list' : 'media:desk:flow:recent', async () => {
    if (series) return (await fetchSeries()).items.map(item => ({
      id: item.id, title: item.title, poster: null,
    }))
    return (await fetchMedia({ filter: 'continue', limit: 40 })).items.map(item => ({
      id: String(item.id), title: item.title || item.filename, poster: thumbnailUrl(item),
    }))
  }, { staleTime: 1_000 })
  return (
    <section data-binding={section.bind} className="my-8">
      <h2 className="mb-5 text-2xl font-semibold">{series ? (zh ? '剧集' : 'Series') : (zh ? '继续播放' : 'Continue watching')}</h2>
      {query.error ? <button onClick={() => query.reload(true)}>{zh ? '重试' : 'Retry'}</button> :
        !query.data ? <span role="status">…</span> : !query.data.length ? <p>{zh ? '暂无内容' : 'Nothing here yet'}</p> :
          <div className={section.layout === 'grid' ? 'grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4' : 'grid gap-3'}>
            {query.data.map(item => {
              const content = <span className="flex items-center gap-4">
                {item.poster && <img className="w-24 rounded-md" src={item.poster} alt="" />}
                <strong>{item.title}</strong>
              </span>
              return section.select === 'none' ? <div key={item.id} className={tile}>{content}</div> :
                <Link key={item.id} className={tile} to={section.select === 'detail'
                  ? '/show/' + encodeURIComponent(item.id) : '/watch/' + item.id}>{content}</Link>
            })}
          </div>}
    </section>
  )
}

export function FlowPages({ flow, seriesId }: { flow: MediaFlow; seriesId?: string }) {
  const zh = useLang().lang === 'zh'
  const t = useT()
  const detail = useQuery(seriesId ? 'series:' + seriesId : null, () => fetchSeriesDetail(seriesId!))
  return (
    <main className="mx-auto min-h-screen max-w-6xl px-6 py-10" data-flow={flow.id}>
      <nav className="flex items-center justify-between gap-4 text-sm">
        {seriesId && <Link to={landingPath(flow.start)}>{zh ? '返回' : 'Back'}</Link>}
        {flow.watch && !seriesId && <button type="button" onClick={pickLocalFile}>{t('desktop.openLocalFile')}</button>}
        <a className="ml-auto" href="/?recover-ui=1">{zh ? '本机界面与恢复' : 'Interface and recovery'}</a>
      </nav>
      {!seriesId ? flow.browse.map(section => <FlowCollection key={section.bind} section={section} />)
        : detail.error ? <button onClick={() => detail.reload(true)}>{zh ? '重试' : 'Retry'}</button>
        : !detail.data ? <span role="status">…</span>
        : flow.detail?.map(node => node === 'title'
          ? <h1 key={node} className="my-8 text-3xl font-semibold">{detail.data?.series.title}</h1>
          : <section key={node} className="my-6 grid gap-3" data-binding="episodes">
            {detail.data?.episodes.map(item => flow.watch
              ? <Link className={tile} key={item.id} to={'/watch/' + item.id}>{item.title || item.filename}</Link>
              : <div className={tile} key={item.id}>{item.title || item.filename}</div>)}
          </section>)}
    </main>
  )
}
