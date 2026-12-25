/** Extract only an explicitly labelled payment reference from OCR text. */
export function extractReceiptReference(text: string): string | null {
  const matches = [...text.matchAll(/\b(?:transaction\s*(?:reference|ref(?:erence)?\.?|id|number|no\.?)|payment\s*(?:reference|ref\.?|id|number|no\.?)|receipt\s*(?:number|no\.?|#|reference|ref\.?)|reference(?:\s*(?:number|no\.?|#))?|session\s*id)\s*[:#=\-]?\s*([A-Za-z0-9][A-Za-z0-9/_-]{3,99})(?![A-Za-z0-9/_-])/gi)];
  const values = [...new Set(matches.map(m => m[1]!).filter(v => /\d/.test(v)))];
  return values.length === 1 ? values[0]! : null;
}
