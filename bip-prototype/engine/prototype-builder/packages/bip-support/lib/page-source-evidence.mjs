import {isDeepStrictEqual} from 'node:util';
import {verifiedRequirementInput,inputSourceMetadata} from './requirement-input.mjs';

const key = value => typeof value === 'string' && /^[A-Za-z][A-Za-z0-9_-]*$/.test(value) && !['constructor','prototype','__proto__'].includes(value);
const fail = message => {throw Error('Page source evidence: '+message);};

// A parser bundle is not a page scope. Only a fresh replay can establish
// original-input boundaries and distinguish generated wrappers from literal
// user text with the same spelling. No business clause is exempted here.
function assertInputBoundary({source,page,quotes,inputContext}) {
  if (!inputContext) return;
  const {parsedInput}=verifiedRequirementInput(inputContext,source);
  const ranges=new Map(parsedInput.documents.map(document=>[document.inputId,
    {inputId:document.inputId,name:document.name,documentSha256:document.documentSha256,start:Infinity,end:-Infinity}]));
  for (const span of parsedInput.sourceMap) {
    const range=ranges.get(span.source?.inputId);
    if (range) {range.start=Math.min(range.start,span.start);range.end=Math.max(range.end,span.end);}
  }
  const occurrences=parsedInput.sourceMap.filter(span=>span.evidenceId===null).flatMap(span=>{
    const text=source.slice(span.start,span.end),sourceQuote=text.trim();
    if (!sourceQuote) return [];
    const start=span.start+text.indexOf(sourceQuote);
    return [{start,end:start+sourceQuote.length,sourceQuote}];
  });
  const wrappers=inputSourceMetadata(inputContext,source,occurrences).sourceProvenance;
  for (const [index,quote] of quotes.entries()) {
    // Existing callers validate presence and nonblank primary quotations.
    if (typeof quote!=='string'||!quote.trim()) continue;
    const touched=new Map();let valid=false,wrapper=false;
    for (let offset=source.indexOf(quote);offset!==-1;offset=source.indexOf(quote,offset+1)) {
      const start=offset+quote.length-quote.trimStart().length,end=offset+quote.trimEnd().length;
      const inputs=[...ranges.values()].filter(range=>start<range.end&&end>range.start);
      inputs.forEach(input=>touched.set(input.inputId,input));
      const includesWrapper=wrappers.some(span=>start<span.end&&end>span.start);
      wrapper||=includesWrapper;
      if (inputs.length===1&&start>=inputs[0].start&&end<=inputs[0].end&&!includesWrapper) {valid=true;break;}
    }
    if (valid) continue;
    const inputs=[...touched.values()].map(({inputId,name,documentSha256})=>({inputId,name,documentSha256}));
    const reason=wrapper?'includes a verified generated source wrapper':
      inputs.length>1?'crosses verified original-input boundaries':'has no occurrence within one verified original input';
    const error=Error('PAGE_SOURCE_SCOPE_NEEDS_REVIEW: page '+page.key+' source quote '+(index+1)+' '+reason+
      (inputs.length?' ['+inputs.map(input=>input.name).join(', ')+']':'')+
      '. Review separate page-local clauses and retain field/action evidence; do not delete source text or automatically trim the quote.');
    error.name='PageSourceScopeError';error.code='PAGE_SOURCE_SCOPE_NEEDS_REVIEW';
    error.pageKey=page.key;error.quoteIndex=index;error.sourceInputs=inputs;
    throw error;
  }
}

/**
 * Supplemental quotations are page-level provenance only. They do not approve
 * a review, prove an action, or alter the current requirement/instance.
 * Primary and supplemental quotes share verified input-boundary checks.
 */
export function pageSourceQuotes({source,page,actualPage,requireActual=false,inputContext}={}) {
  const supplemental=page!=null&&Object.hasOwn(page,'sourceQuotes');
  if (requireActual && (!actualPage || actualPage.key!==page?.key || !isDeepStrictEqual(page?.definition,actualPage))) fail('an exact current actual page key and definition are required');
  const quotes=supplemental?[page.sourceQuote,...(Array.isArray(page.sourceQuotes)?page.sourceQuotes:[])]:[page?.sourceQuote];
  if (supplemental) {
    if (!key(page.key)) fail('sourceQuotes require a valid actual page key');
    if (!Array.isArray(page.sourceQuotes) || !page.sourceQuotes.length) fail('sourceQuotes must be a nonempty array');
    if (quotes.some(quote=>typeof quote!=='string'||!quote.trim()) || new Set(quotes).size!==quotes.length) fail('sourceQuotes require distinct nonblank strings, including the primary source quote');
    if (typeof source!=='string'||quotes.some(quote=>!source.includes(quote))) fail('every page source quote must occur exactly in the current original source');
  }
  assertInputBoundary({source,page,quotes,inputContext});
  return quotes;
}
