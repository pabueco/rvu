import {
  attachmentMarkdown,
  attachmentSizeError,
  classifyAttachment,
  localImageMarkdown,
  uploadPlaceholder,
  type AttachmentInfo,
} from '@core/compose/attachments'
import type { EditorContext } from '@core/compose/editing'
import { HostError } from '@core/sync/interfaces'
import { errorText } from '~/lib/errorText'
import { saveCommentImage } from '~/platform/tauri'
import type { EditorHandle } from './editorHandle'

/**
 * Files pasted or dropped into the editor: each waits behind a placeholder while it
 * uploads, then takes its place. What can't be uploaded here is offered as a handoff
 * to GitHub, through `handoffOpen` and `handoffReason`. A comment on a document takes
 * only images, which are kept on disk.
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

  /** Puts the file where the text goes, and gives the markdown that shows it there. */
  async function store(file: File, { kind, name, contentType }: AttachmentInfo): Promise<string> {
    const target = context()
    const bytes = new Uint8Array(await file.arrayBuffer())

    if (target.kind === 'document') {
      const extension = name.slice(name.lastIndexOf('.'))
      const path = await saveCommentImage(target.documentId, crypto.randomUUID() + extension, bytes)
      return localImageMarkdown(name, path)
    }
    return attachmentMarkdown(kind, name, await uploadAttachment(target.repo, { name, contentType, bytes }))
  }

  async function upload(file: File, info: AttachmentInfo, placeholder: string) {
    try {
      finishUpload(placeholder, await store(file, info))
    } catch (e) {
      finishUpload(placeholder, '')
      const message = errorText(e)
      // The website lets anyone who can comment upload, so the handoff still works.
      if (e instanceof HostError && e.kind === 'not_found' && editor.value) offerHandoff(message)
      else {
        const action = context().kind === 'document' ? 'save' : 'upload'
        toast.add({ title: `Couldn’t ${action} ${file.name}`, description: message, color: 'error' })
      }
    }
  }

  function refuseUnsupported() {
    if (context().kind === 'document')
      toast.add({ title: 'Only images can go into a comment on a document.', color: 'error' })
    else offerHandoff('rvu can upload images and videos, but not this kind of file.')
  }

  function attach(files: File[], from: number, to: number) {
    const imagesOnly = context().kind === 'document'
    let unsupported = false
    for (const file of files) {
      const info = classifyAttachment(file.name, file.type)
      if (!info || (imagesOnly && info.kind !== 'image')) {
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
    if (unsupported) refuseUnsupported()
  }

  return { attach, handoffOpen, handoffReason }
}
