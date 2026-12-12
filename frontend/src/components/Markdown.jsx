import ReactMarkdown from 'react-markdown';

export function Markdown({ children }) {
  return (
    <div className="markdown-body">
      <ReactMarkdown>{children || ''}</ReactMarkdown>
    </div>
  );
}
