import assert from 'node:assert/strict';

const blank=value=>value===null || value===undefined || value==='';
const quote=value=>JSON.stringify(String(value));
export const multipleReference=field=>field.reference?.multiple===true || field.multiple===true;
export const selectReference=field=>field.control==='period' || field.control==='reference' && (!field.reference?.kind || field.reference.kind==='list');
export const referenceSearchExpected=field=>field.control==='reference'&& !selectReference(field) || selectReference(field)&&(field.showSearch??field.control==='reference');
function noMatchTerm(field){
  const values=nodesFor(field).map(node=>JSON.stringify(node.option).toLocaleLowerCase());
  let term='__qa_reference_no_match__';while(values.some(value=>value.includes(term)))term+='_';return term;
}
function nodesFor(field) {
  const nodes=[];
  const visit=(list,parent=null)=>{
    for(const raw of list || []) {
      const option=raw && typeof raw==='object'?raw:{value:raw,label:raw};
      assert(!blank(option.value),'Reference options require a nonempty stable value');
      const node={option,id:String(option.value),parent,children:[]};
      nodes.push(node);if(parent)parent.children.push(node);
      visit(option.children,node);
    }
  };
  visit(field.options);
  assert.equal(new Set(nodes.map(node=>node.id)).size,nodes.length,'Reference option values are unique');
  return nodes;
}
export const referenceOptions=field=>nodesFor(field).filter(node=>!node.option.disabled && !node.children.length).map(node=>node.option);

// Independent expectation from the declared option graph and stored value.
// Ancestors imply enabled descendants; a disabled node forms a cascade barrier.
// Output strategy changes representation, never the effective checked coverage.
export function referenceSelection(field,previous,chosen=null) {
  const nodes=nodesFor(field),byId=new Map(nodes.map(node=>[node.id,node]));
  const multi=multipleReference(field),initial=blank(previous)?[]:Array.isArray(previous)?previous.map(String):[String(previous)];
  assert(multi?blank(previous)||Array.isArray(previous):!Array.isArray(previous),'Declared reference value shape');
  assert.equal(new Set(initial).size,initial.length,'Stored reference IDs are unique');
  const selected=new Set(initial),candidate=chosen===null?null:byId.get(String(chosen));
  if(chosen!==null)assert(candidate && !candidate.option.disabled,'Witness option is enabled and declared');
  const isReference=field.control==='reference' || Boolean(field.reference);
  const locked=isReference?initial.filter(id=>byId.get(id)?.option.disabled):[];
  if(!multi) return locked.length?initial[0]:candidate?.id ?? initial[0] ?? '';
  const cascade=field.reference?.kind==='tree' && field.reference?.checkStrictly!==true;
  if(!cascade) return [...new Set([...initial,...(candidate?[candidate.id]:[])])];
  const strategy=field.reference?.checkedStrategy ?? 'child';
  assert(['child','parent','all'].includes(strategy),'Supported declared tree checked strategy');
  const seeds=new Set([...initial,...(candidate?[candidate.id]:[])]);
  for(const node of nodes) {
    if(node.option.disabled)continue;
    for(let ancestor=node;ancestor && !ancestor.option.disabled;ancestor=ancestor.parent)
      if(seeds.has(ancestor.id)){selected.add(node.id);break;}
  }
  for(const node of [...nodes].reverse()) {
    if(node.option.disabled)continue;
    const enabled=node.children.filter(child=>!child.option.disabled);
    if(enabled.length) {
      if(enabled.every(child=>selected.has(child.id)))selected.add(node.id);
      else selected.delete(node.id);
    }
  }
  const output=nodes.filter(node=>{
    if(!selected.has(node.id))return false;
    if(locked.includes(node.id) || strategy==='all')return true;
    if(strategy==='child')return !node.children.some(child=>!child.option.disabled && selected.has(child.id));
    for(let ancestor=node.parent;ancestor && !ancestor.option.disabled;ancestor=ancestor.parent)
      if(selected.has(ancestor.id))return false;
    return true;
  }).map(node=>node.id);
  return [...output,...initial.filter(id=>!byId.has(id))];
}
const equivalent=(a,b)=>JSON.stringify(Array.isArray(a)?[...a].sort():a)===JSON.stringify(Array.isArray(b)?[...b].sort():b);
export function referenceWitness(field,previous) {
  const normalized=referenceSelection(field,previous);
  for(const option of referenceOptions(field)) {
    const expected=referenceSelection(field,previous,option.value);
    if(!equivalent(normalized,expected))return {option,expected,normalized};
  }
  return null;
}

/** Only visible UI actions. Select commits on choice; dialog references commit on confirm. */
export async function pickReference(frame,field,{rowId=null,value,cancel=false}={}) {
  const attrs='[data-document-field='+quote(field.key)+']'+(rowId===null?':not([data-document-row])':'[data-document-row='+quote(rowId)+']');
  const declared=referenceOptions(field).find(option=>String(option.value)===String(value));
  assert(declared,'Selected witness is an enabled declared leaf');
  const label=String(declared.label ?? declared.text ?? declared.value);
  if(selectReference(field)) {
    const root=frame.locator('[data-ui="select"]:has(input[type=hidden]'+attrs+')');
    assert.equal(await root.count(),1,'One declared Select');
    const trigger=root.locator('[data-action=select-open]:visible');
    assert.equal(await trigger.count(),1,'One visible Select trigger');
    assert.notEqual(await trigger.getAttribute('aria-disabled'),'true','Select is enabled');
    assert.notEqual(await trigger.getAttribute('aria-readonly'),'true','Select is editable');
    const box=await trigger.boundingBox();assert(box,'Select trigger is visible');
    await trigger.click({position:{x:Math.max(1,box.width-10),y:box.height/2}});
    const panelId=await trigger.getAttribute('aria-controls');
    assert(panelId,'Opened Select declares its options panel');
    const panel=frame.locator('[id='+quote(panelId)+'][role=listbox]:visible');
    await panel.waitFor({state:'visible'});
    const search=root.locator('.bip-form-select-search:visible');
    const searchRequired=referenceSearchExpected(field);
    if(searchRequired)assert.equal(await search.count(),1,'Required reference search is visible: '+field.key);
    let searched=false,searchEvidence=null;
    if(await search.count()===1) {
      const filter=field.optionFilterProp ?? 'value',term=declared[filter];
      assert(!blank(term),'Search witness has the declared filter property');
      await search.fill(noMatchTerm(field));
      assert.equal(await panel.locator('[role=option]').count(),0,'Unmatched reference search removes every candidate');
      await search.fill(String(term));searched=true;
      searchEvidence={term:String(term),emptyStateVerified:true,filter:field.optionFilterProp??(field.control==='reference'?'label-and-stable-id':'value')};
    }
    const choice=panel.locator('[role=option][data-value='+quote(value)+']');
    assert.equal(await choice.count(),1,'Select option uses its stable value');
    assert(await choice.isEnabled(),'Select option is enabled');
    const visibleChoice=await choice.innerText();
    assert(visibleChoice.includes(label),'Declared Select option label is visible');
    if(!cancel && (!multipleReference(field) || await choice.getAttribute('aria-selected')!=='true'))await choice.click();
    if(cancel || multipleReference(field)) {
      // There is no draft/confirm transaction in Select. Escape without choosing
      // tests dismissal; after a multi choice it only closes the open panel.
      await trigger.press('Escape');
    }
    await frame.locator('[id='+quote(panelId)+']').waitFor({state:'detached'});
    return {control:'select',visibleChoice,searched,searchRequired,searchEvidence,cancelAction:'escape-without-selection',commitAction:'immediate-choice',cancelAfterSelection:false};
  }
  const trigger=frame.locator('[data-action=document-reference-open]'+attrs+':visible');
  assert.equal(await trigger.count(),1,'One visible dialog reference trigger');
  assert(await trigger.isEnabled(),'Reference trigger is enabled');
  const box=await trigger.boundingBox();assert(box,'Reference trigger is visible');
  await trigger.click({position:{x:Math.max(1,box.width-10),y:box.height/2}});
  const dialog=frame.locator('dialog[open].bip-reference-dialog:visible');
  assert.equal(await dialog.count(),1,'One visible reference dialog');
  await dialog.locator('[data-reference-search]').fill(noMatchTerm(field));
  assert.equal(await dialog.locator('[data-reference-value]').count(),0,'Unmatched dialog search removes every candidate');
  await dialog.locator('[data-reference-search]').fill(String(value));
  const choice=dialog.locator('[data-reference-value='+quote(value)+']');
  assert.equal(await choice.count(),1,'Dialog option uses its stable value');
  assert(await choice.isEnabled(),'Dialog option is enabled');
  const tableRow=choice.locator('xpath=ancestor::tr[1]'),choiceLabel=choice.locator('xpath=ancestor::label[1]');
  const visibleChoice=await tableRow.count()?await tableRow.innerText():await choiceLabel.innerText();
  assert(visibleChoice.includes(label),'Declared dialog option label is visible');
  if(!await choice.isChecked()) {
    if(await choiceLabel.count())await choiceLabel.click();else await choice.click();
  }
  assert(await choice.isChecked(),'Declared value is checked through its visible control');
  await dialog.locator('footer button[value='+(cancel?'cancel':'confirm')+']').click();
  await dialog.waitFor({state:'detached'});
  return {control:'dialog',visibleChoice,searched:true,searchRequired:true,searchEvidence:{term:String(value),emptyStateVerified:true,filter:'declared-reference-search'},cancelAction:'cancel-after-selection',commitAction:'confirm',cancelAfterSelection:true};
}
