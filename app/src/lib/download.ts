/** Hands a file to the browser to keep. It is made here and goes nowhere else. */
export function download(name: string, content: string | Uint8Array<ArrayBuffer>, type: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([content], { type }))
  link.download = name
  link.click()
  URL.revokeObjectURL(link.href)
}
