/** French quotation marks with no-break spaces inside, never split from their text: « Synthèse ». */
export function quote(text: string): string {
  return `«\u00A0${text}\u00A0»`;
}
