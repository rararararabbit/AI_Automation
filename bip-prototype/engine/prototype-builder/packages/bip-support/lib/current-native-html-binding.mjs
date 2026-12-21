import crypto from 'node:crypto';
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const need=(ok,message)=>{if(!ok)throw Error('Current native HTML binding: '+message);};
export function decodeCurrentStaticHtml(htmlBytes) {
  const text=Buffer.isBuffer(htmlBytes)?htmlBytes.toString('utf8'):htmlBytes;
  const marker=')({"schemaVersion":1,',start=text.lastIndexOf(marker),end=text.lastIndexOf(');</script>');
  need(start>=0&&end>start&&text.indexOf(marker)===start,'one official static bundle required');
  const bundle=JSON.parse(text.slice(start+2,end));
  need(bundle.schemaVersion===1&&typeof bundle.files==='object'&&typeof bundle.contents==='object'&&/^[a-f0-9]{64}$/.test(bundle.sourceManifestSha256),'invalid official bundle shape');
  const files=new Map();
  for(const [name,entry] of Object.entries(bundle.files)){
    need(typeof name==='string'&&name&&!name.startsWith('/')&&!name.includes('\\')&&name.split('/').every(p=>p&&p!=='.'&&p!=='..'),'unsafe bundled file path');
    need(entry&&/^[a-f0-9]{64}$/.test(entry.id)&&typeof bundle.contents[entry.id]==='string','missing bundled bytes');
    const bytes=Buffer.from(bundle.contents[entry.id],'base64');
    need(sha(bytes)===entry.id,'bundled file hash differs: '+name);
    files.set(name,bytes);
  }
  need(files.has(bundle.entry),'bundle entry missing');
  return {schemaVersion:bundle.schemaVersion,entry:bundle.entry,sourceManifestSha256:bundle.sourceManifestSha256,files};
}
