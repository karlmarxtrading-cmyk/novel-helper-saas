import { useLocale } from '../i18n'
import { uiText } from '../i18n/messages/inspector-InfoPanel'
import { useMemo } from 'react'
import { chapterSegments, currentLineRange, eolLabel, findSegment, segmentLabel, unitNoun, unitSegments } from '../document'
import { segmentStats, totalWords } from '../stats/documentStats'
import { formatDuration, formatNumber, readingMinutes } from '../stats/textStats'
import { externalExplanation, externalLabel, LOCAL_LABEL } from '../workspace/SaveState'
import { externalStatusOf, localStatusOf, workspace } from '../workspace/store'
import { useWorkspace } from '../workspace/useWorkspace'

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  useLocale()
  return (
    <div className="info-row">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  )
}

/** Facts about the current chapter, the manuscript, and where it is stored. */
export function InfoPanel() {
  useLocale()
  const doc = useWorkspace((s) => s.doc)
  const activeId = useWorkspace((s) => s.activeId)
  const state = useWorkspace((s) => s)
  const local = localStatusOf(state)
  const external = externalStatusOf(state)
  const segment = doc ? findSegment(doc, activeId) : undefined
  const stats = useMemo(() => (doc && segment ? segmentStats(segment, doc) : null), [doc, segment])
  const range = useMemo(() => (doc && segment ? currentLineRange(doc, segment.id) : null), [doc, segment])
  if (!doc) return null

  const { meta } = doc
  const units = unitSegments(doc)
  const words = totalWords(doc)
  const structure =
    meta.structure === 'chapters'
      ? uiText("chapterHeadingsLevel", chapterSegments(doc).length, meta.chapterLevel)
      : meta.structure === 'inferred'
        ? uiText("sectionsInferredFromHHeadings", meta.chapterLevel)
        : uiText("oneUndividedDocument")

  return (
    <div className="info">
      {segment && stats && (
        <section>
          <h3 className="panel-title">{segment.kind === 'chapter' ? uiText("thisChapter") : uiText("thisPart")}</h3>
          <p className="info-name">{segmentLabel(segment, doc).full}</p>
          <dl className="info-list">
            <Row label={uiText("words")} value={formatNumber(stats.words)} />
            <Row label={uiText("characters")} value={formatNumber(stats.characters)} />
            <Row label={uiText("paragraphs")} value={formatNumber(stats.paragraphs)} />
            <Row label={uiText("sectionHeadings")} value={formatNumber(stats.sections)} />
            <Row label={uiText("readingTime")} value={formatDuration(stats.minutes)} />
            {range && <Row label={uiText("linesInFile")} value={`${formatNumber(range.start)}–${formatNumber(range.end)}`} />}
          </dl>
        </section>
      )}

      <section>
        <h3 className="panel-title">{uiText("manuscript")}</h3>
        <dl className="info-list">
          <Row label={unitNoun(doc, 2).replace(/^./, (c) => c.toUpperCase())} value={formatNumber(units.length)} />
          <Row label={uiText("words")} value={formatNumber(words)} />
          <Row label={uiText("readingTime")} value={formatDuration(readingMinutes(words))} />
        </dl>
        <button type="button" className="link-btn" onClick={() => workspace.openDialog('stats')}>{uiText("documentStatistics")}</button>
      </section>

      <section>
        <h3 className="panel-title">{uiText("file")}</h3>
        <p className="info-name info-file">{meta.fileName}</p>
        <dl className="info-list">
          <Row label={uiText("onThisDevice")} value={LOCAL_LABEL[local]} />
          <Row label={uiText("externalFile")} value={externalLabel(external, state)} />
          {state.external.kind !== 'none' && <Row label={uiText("sizeWhenOpened")} value={formatBytes(meta.byteSize)} />}
          <Row label={uiText("encoding")} value={meta.bom ? uiText("utf8WithBom") : 'UTF-8'} />
          <Row label={uiText("lineEndings")} value={`${eolLabel(meta.eol)}${meta.mixedEol ? uiText("mixed") : ''}`} />
          <Row label={uiText("structure")} value={structure} />
        </dl>
        <p className="info-note">{externalExplanation(external, state)}</p>
        <div className="info-actions">
          <button type="button" className="link-btn" onClick={() => workspace.openDialog('history')}>{uiText("revisionHistory")}</button>
          <button type="button" className="link-btn" onClick={() => void workspace.exportBackup()}>{uiText("exportNovelHelperBackup")}</button>
          <button type="button" className="link-btn" onClick={() => workspace.redetectStructure('auto')}>{uiText("reDetectChapters")}</button>
          {meta.structure !== 'single' && (
            <button type="button" className="link-btn" onClick={() => workspace.redetectStructure('single')}>{uiText("openAsOneDocument")}</button>
          )}
          <button type="button" className="link-btn" onClick={() => void workspace.convertEol(meta.eol === '\n' && !meta.mixedEol ? '\r\n' : '\n')}>{uiText("convertLineEndingsTo")} {meta.eol === '\n' && !meta.mixedEol ? 'CRLF' : 'LF'}…
          </button>
        </div>
      </section>

      <section className="info-privacy">
        <p>
          <strong>{uiText("privateByDesign")}</strong> {uiText("yourManuscriptsStayOnThisDeviceUnlessYou")}</p>
        <button type="button" className="link-btn" onClick={() => workspace.openDialog('storage')}>{uiText("storageAndPrivacy")}</button>
        <p className="info-version">Novel Helper {__APP_VERSION__}</p>
      </section>
    </div>
  )
}
