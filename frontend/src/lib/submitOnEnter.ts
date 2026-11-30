import type { KeyboardEvent as ReactKeyboardEvent } from 'react'

export const submitOnEnter = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
  if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
  event.preventDefault()
  event.currentTarget.form?.requestSubmit()
}
