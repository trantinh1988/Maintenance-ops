import { Fragment, useMemo } from 'react'
import { parseAnswer, parseInline } from './assistantModel'

/** Câu trả lời của trợ lý — dựng phần tử React từ markdown giới hạn (không bao giờ chèn HTML). */
function Inline({ text }) {
  return parseInline(text).map((part, index) => {
    if (part.bold) return <strong key={index}>{part.text}</strong>
    if (part.italic) return <em key={index}>{part.text}</em>
    if (part.code) return <code key={index}>{part.text}</code>
    return <Fragment key={index}>{part.text}</Fragment>
  })
}

export default function AnswerText({ text }) {
  const blocks = useMemo(() => parseAnswer(text), [text])
  return (
    <div className="assistant-answer">
      {blocks.map((block, index) => {
        if (block.type === 'h') return <p key={index} className="assistant-answer-heading"><Inline text={block.text} /></p>
        if (block.type === 'ul' || block.type === 'ol') {
          const List = block.type
          return (
            <List key={index}>
              {block.items.map((item, i) => <li key={i}><Inline text={item} /></li>)}
            </List>
          )
        }
        if (block.type === 'table') {
          return (
            <div key={index} className="assistant-answer-table">
              <table>
                <thead><tr>{block.header.map((cell, i) => <th key={i}><Inline text={cell} /></th>)}</tr></thead>
                <tbody>
                  {block.rows.map((row, r) => (
                    <tr key={r}>{row.map((cell, i) => <td key={i}><Inline text={cell} /></td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
        return <p key={index}><Inline text={block.text} /></p>
      })}
    </div>
  )
}
