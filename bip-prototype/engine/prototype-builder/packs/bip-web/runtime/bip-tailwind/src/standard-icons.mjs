import fs from 'node:fs';
const glyphs=JSON.parse(fs.readFileSync(new URL('./icon-glyphs.json',import.meta.url),'utf8'));
// Kept self-contained so legacy delivery bootstrap runs this exact renderer.
function renderStandardIcon(name,label,glyphs){
 const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
 const code=glyphs[name];
 if(!Object.hasOwn(glyphs,name)||typeof code!=='string'||!/^[a-f0-9]{4,6}$/i.test(code))throw new Error('STANDARD_ICON_UNKNOWN: '+name);
 return '<span class="bip-glyph bip-standard-icon" data-standard-icon="'+escape(name)+'" '+(label?'role="img" aria-label="'+escape(label)+'"':'aria-hidden="true"')+'>&#x'+code+';</span>';
}
// Uses the existing, byte-verified official Tinper font; it does not substitute text glyphs.
export function standardIcon(name,label=''){return renderStandardIcon(name,label,glyphs);}
export function standardIconRuntime(){
 return '(function(){\nconst UI=window.DeliveryUI;if(!UI)throw new Error("STANDARD_ICON_RUNTIME_UI_MISSING");\nconst glyphs='+JSON.stringify(glyphs)+';\nconst render='+renderStandardIcon.toString()+';\nUI.standardIcon=(name,label="")=>render(name,label,glyphs);\n})();\n';
}
