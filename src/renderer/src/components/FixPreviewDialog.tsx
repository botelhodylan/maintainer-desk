import { useRef } from 'react'
import { ArrowRight, Check, X } from 'lucide-react'
import type { Finding } from '../../../core/types'
import { useModalFocus } from '../hooks/useModalFocus'

interface FixPreviewDialogProps {
  finding: Finding
  onClose: () => void
  onContinueToPullRequest: () => void
  demo: boolean
}

export default function FixPreviewDialog({
  finding,
  onClose,
  onContinueToPullRequest,
  demo,
}: FixPreviewDialogProps) {
  const dialogRef = useRef<HTMLElement>(null)
  const preview = finding.fixPreview!

  useModalFocus(dialogRef, onClose)

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <section
        ref={dialogRef}
        className="modal fix-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="fix-preview-title"
      >
        <div className="modal-header">
          <div>
            <span className="eyebrow">LOCAL PREVIEW · {finding.repositoryName}</span>
            <h2 id="fix-preview-title">Review the suggested change</h2>
          </div>
          <button
            className="icon-button"
            type="button"
            aria-label="Close fix preview"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>
        <p className="fix-explanation">{preview.explanation}</p>
        <div className="diff-toolbar">
          <code>{preview.filePath}</code>
          <span>+{preview.after.split('\n').length - 1} lines</span>
        </div>
        <pre className="diff-view" aria-label={`Preview of ${preview.filePath}`}>
          {preview.after.split('\n').map((line, index) => (
            <span className="diff-line" key={`${index}-${line}`}>
              <span aria-hidden="true">+</span>
              {line || ' '}
            </span>
          ))}
        </pre>
        <div className="warning-note">
          <span aria-hidden="true">i</span>
          <p>
            {preview.filePath === 'CONTRIBUTING.md'
              ? 'This guide is a generic starting point. Check every setup and test step before sharing it with contributors.'
              : 'This enables GitHub to open weekly update pull requests for the listed ecosystems. It does not change dependency files or merge updates.'}
          </p>
        </div>
        <div className="modal-footer">
          <button className="button button--quiet" type="button" onClick={onClose}>
            Close preview
          </button>
          {!demo && (
            <button
              className="button button--primary"
              type="button"
              onClick={onContinueToPullRequest}
            >
              <Check size={15} />
              Continue to pull request <ArrowRight size={14} />
            </button>
          )}
        </div>
      </section>
    </div>
  )
}
