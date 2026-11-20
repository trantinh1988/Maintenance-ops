import { Fragment, useMemo } from 'react'
import { FileTextOutlined } from '@ant-design/icons'
import { parseAnswer, parseInline, splitCitations } from './assistantModel'

/**
 * Câu trả lời của trợ lý — dựng phần tử React từ markdown giới hạn (không bao giờ chèn HTML).
 * Nguồn "(Tên tài liệu, tr. N)" khớp tài liệu trong bảng nguồn của backend → nút mở tài liệu đúng trang.
 */
function Cited({ text, sources, onOpenDoc }) {
  return splitCitations(text, sources).map((part, index) => {
    if (!part.cite || !onOpenDoc) return <Fragment key={index}>{part.text}</Fragment>
    const { cite } = part
    return (
      <button
        key={index}
        type="button"
        className="assistant-cite"
        title={`Mở ${cite.name}${cite.page ? ` — trang ${cite.page}` : ''}`}
        onClick={() => onOpenDoc(cite)}
      >
        <FileTextOutlined aria-hidden="true" />
        {part.text.trim()}
      </button>
    )
  })
}

function Inline({ text, sources, onOpenDoc }) {
  return parseInline(text).map((part, index) => {
    if (part.code) return <code key={index}>{part.text}</code>
    const content = <Cited text={part.text} sources={sources} onOpenDoc={onOpenDoc} />
    if (part.bold) return <strong key={index}>{content}</strong>
    if (part.italic) return <em key={index}>{content}</em>
    return <Fragment key={index}>{content}</Fragment>
  })
}

export default function AnswerText({ text, sources = [], onOpenDoc }) {
  const blocks = useMemo(() => parseAnswer(text), [text])
  const inline = (value) => <Inline text={value} sources={sources} onOpenDoc={onOpenDoc} />
  return (
    <div className="assistant-answer">
      {blocks.map((block, index) => {
        if (block.type === 'h') return <p key={index} className="assistant-answer-heading">{inline(block.text)}</p>
        if (block.type === 'ul' || block.type === 'ol') {
          const List = block.type
          return (
            <List key={index} start={block.type === 'ol' && block.start > 1 ? block.start : undefined}>
              {block.items.map((item, i) => (
                <li key={i}>
                  {inline(item)}
                  {block.subs?.[i]?.length ? (
                    <ul>{block.subs[i].map((subItem, j) => <li key={j}>{inline(subItem)}</li>)}</ul>
                  ) : null}
                </li>
              ))}
            </List>
          )
        }
        if (block.type === 'table') {
          return (
            <div key={index} className="assistant-answer-table">
              <table>
                <thead><tr>{block.header.map((cell, i) => <th key={i}>{inline(cell)}</th>)}</tr></thead>
                <tbody>
                  {block.rows.map((row, r) => (
                    <tr key={r}>{row.map((cell, i) => <td key={i}>{inline(cell)}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
        return <p key={index}>{inline(block.text)}</p>
      })}
    </div>
  )
}
