// The reviewed declaration, not a template flag or inferred layout, owns this exception.
// Quote/hash checks establish traceability; the reviewer must assess the user's actual intent.
export function assertDashboardShell(value, {source, review, requireReview = false} = {}) {
  const need = (ok, message) => { if (!ok) throw Error('Dashboard shell: ' + message); };
  const frame = value.frame || 'workbench', exception = value.shellException;
  need(!value.layout, 'composition is not a dashboard shell');
  if (frame === 'workbench') {
    need(exception == null, 'workbench cannot declare a standalone exception');
    return frame;
  }
  need(frame === 'none' && exception && !Array.isArray(exception)
    && Object.keys(exception).every(key => ['kind','sourceQuote'].includes(key))
    && exception.kind === 'standalone' && typeof exception.sourceQuote === 'string'
    && exception.sourceQuote.trim(), 'frame=none requires an explicit standalone sourceQuote');
  if (source !== undefined) need(typeof source === 'string' && source.includes(exception.sourceQuote),
    'standalone sourceQuote must occur in the original requirement');
  if (requireReview) {
    need(review?.status === 'complete' && review.method === 'agent' && review.reviewer?.trim()
      && Array.isArray(review.unresolved) && !review.unresolved.length, 'complete agent review required');
    need(review.findings?.some(finding => finding.status === 'resolved'
      && finding.sourceQuote === exception.sourceQuote && finding.resolution?.sourceQuote === exception.sourceQuote
      && finding.resolution?.decision?.trim() && finding.deliveredBy?.includes('shell:frame=none')),
      'standalone exception needs a resolved finding bound to shell:frame=none');
  }
  return frame;
}
