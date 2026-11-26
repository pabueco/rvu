import {
  attachmentMarkdown,
  attachmentSizeError,
  classifyAttachment,
  uploadPlaceholder,
  type AttachmentInfo,
} from '@core/compose/attachments'
import type { EditorContext } from '@core/compose/editing'
import { HostError } from '@core/sync/interfaces'
import { errorText } from '~/lib/errorText'
import type { EditorHandle } from './editorHandle'

/**
 * Files pasted or dropped into the editor: each waits behind a placeholder while it
 * uploads, then takes its place. What can't be uploaded here is offered as a handoff
 * to GitHub, through `handoffOpen` and `handoffReason`.
 */
export function useAttachmentUpload(options: {
  context: () => EditorContext
  editor: Readonly<Ref<EditorHandle | null>>
  /** Where an upload's result goes if the editor is gone by the time it finishes. */
  replaceDetached: (placeholder: string, insert: string) => void
}) {
  const { context, editor, replaceDetached } = options
  const { uploadAttachment } = useWorkspace()
  const toast = useToast()

  const handoffOpen = ref(false)
  const handoffReason = ref('')

  function offerHandoff(reason: string) {
    handoffReason.value = reason
    handoffOpen.value = true
  }

  function finishUpload(placeholder: string, insert: string) {
    if (!editor.value?.replacePlaceholder(placeholder, insert)) replaceDetached(placeholder, insert)
  }

  async function upload(file: File, info: AttachmentInfo, placeholder: string) {
    const repo = context().repo
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const url = await uploadAttachment(repo, { name: info.name, contentType: info.contentType, bytes })
      finishUpload(placeholder, attachmentMarkdown(info.kind, info.name, url))
    } catch (e) {
      finishUpload(placeholder, '')
      const message = errorText(e)
      // The website lets anyone who can comment upload, so the handoff still works.
      if (e instanceof HostError && e.kind === 'not_found' && editor.value) offerHandoff(message)
      else toast.add({ title: `Couldn’t upload ${file.name}`, description: message, color: 'error' })
    }
  }

  function attach(files: File[], from: number, to: number) {
    let unsupported = false
    for (const file of files) {
      const info = classifyAttachment(file.name, file.type)
      if (!info) {
        unsupported = true
        continue
      }
      const sizeError = attachmentSizeError(file.name, info.kind, file.size)
      if (sizeError) {
        toast.add({ title: sizeError, color: 'error' })
        continue
      }
      const placeholder = uploadPlaceholder(info.name, crypto.randomUUID())
      // The next file goes after this one, and only the first replaces a selection.
      from = to = editor.value?.insertParagraph(placeholder, from, to) ?? from
      void upload(file, info, placeholder)
    }
    if (unsupported) offerHandoff('CodeComms can upload images and videos, but not this kind of file.')
  }

  return { attach, handoffOpen, handoffReason }
}
