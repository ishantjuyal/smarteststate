import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

export function Dialog({
  title,
  icon,
  onClose,
  locked,
  children,
}: {
  title: string
  icon?: ReactNode
  onClose: () => void
  locked?: boolean
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  // Close before React detaches the dialog so the browser can restore focus.
  useLayoutEffect(() => {
    const el = ref.current!
    el.showModal()
    el.querySelector('input')?.focus()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(event) => (locked ? event.preventDefault() : onClose())}
      onClick={(e) => {
        if (!locked && e.target === ref.current) onClose()
      }}
    >
      <div className="modal">
        <div className="row">
          <h2>
            {icon}
            {title}
          </h2>
          <button className="icon" disabled={locked} aria-label="Close" onClick={onClose}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
