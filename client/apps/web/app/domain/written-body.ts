// Whether a body a worker, an examiner or a unit wrote says anything at all: it holds at least one letter or
// digit. A body left empty, or filled with a bare mark such as the dash a unit writes in place of nothing, has
// said nothing, and the place that holds it says so rather than drawing the mark as if it were the account.
export function isWritten(body: string): boolean {
  return /[\p{L}\p{N}]/u.test(body);
}
