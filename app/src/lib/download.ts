/** Hands a file to the person to keep. It is made here and goes nowhere else.
    Resolves to whether they took it, as far as the browser says.

    An app on the Home Screen of an iPhone has no downloads: the file would open
    in the place of the app, with a small ✕ as the only way back. The share
    window has "Save to Files" in it and leaves the app where it is. */
export async function download(name: string, content: string | Uint8Array<ArrayBuffer>, type: string) {
  const file = new File([content], name, { type })
  const installed = (navigator as Navigator & { standalone?: boolean }).standalone
  if (installed && navigator.canShare?.({ files: [file] })) {
    try {
      // Without a title or a text: they would be saved as a second file.
      await navigator.share({ files: [file] })
      return true
    } catch (error) {
      // Closed without choosing, or already open for the tap before this one.
      if (['AbortError', 'InvalidStateError'].includes((error as Error).name)) return false
      // Refused for another reason: the way below still gives the file.
    }
  }
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = name
  link.click()
  // Safari asks before it downloads, and needs the file until it is answered.
  window.setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
  return true
}
