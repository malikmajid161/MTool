import {useState} from 'react';
const mit = "MIT License\n\nCopyright (c) {holder}\n\nPermission is hereby granted, free of charge, to any person obtaining a copy\nof this software and associated documentation files (the \"Software\"), to deal\nin the Software without restriction, including without limitation the rights\nto use, copy, modify, merge, publish, distribute, sublicense, and/or sell\ncopies of the Software, and to permit persons to whom the Software is\nfurnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all\ncopies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR\nIMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,\nFITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE\nAUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER\nLIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,\nOUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE\nSOFTWARE.\n";
type Picker = () => Promise<FileSystemDirectoryHandle>;
export function LicensePlan(){
 const [kind,choose]=useState(''), [owner,name]=useState(''), [message,status]=useState('');
 const [dir,target]=useState<FileSystemDirectoryHandle>(), [busy,setBusy]=useState(false);
 const pick=(window as Window & {showDirectoryPicker?:Picker}).showDirectoryPicker;
 const text=kind==='MIT' ? mit.replace('{holder}',()=>new Date().getFullYear()+' '+owner.trim()) : owner.trim();
 async function create(){
   if(!dir || !text || busy)return;
   setBusy(true);
   try{
     for await(const entry of (dir as unknown as {keys():AsyncIterable<string>}).keys()){
       if(/^(licen[cs]e|copying)([._-]|$)/i.test(entry)){status('Existing license found. Nothing changed.');return;}
     }
     const file=await dir.getFileHandle('LICENSE',{create:true});
     if((await file.getFile()).size) {status('File already contains text. Nothing replaced.');return;}
     const writer=await file.createWritable();
     await writer.write(text);
     await writer.close();
     status(await (await file.getFile()).text()===text?'LICENSE created. File contents match the preview. Run a fresh review.':'File contents differ. Inspect LICENSE.');
   } catch {status('Could not confirm the write. Inspect the folder before retrying.');}
   finally{setBusy(false);}
 }
 return <details className="local-tool"><summary>Add LICENSE with Mtool</summary>
   <p>Choose terms you are authorized to use. This creates a local file only.</p>
   <fieldset disabled={busy}>
   <label>License<select value={kind} onChange={e=>{choose(e.target.value);name('');status('');target(undefined)}}>
     <option value="">Choose terms</option><option>MIT</option><option>Custom text</option></select></label>
   {kind && <label>{kind==='MIT'?'Copyright holder':'Full license text'}<textarea value={owner} onChange={e=>{name(e.target.value);status('')}}/></label>}
   {kind && owner.trim() && <><pre style={{whiteSpace:'pre-wrap'}}>{text}</pre>
   {pick ? <button onClick={async()=>{try{target(await pick.call(window));status('')}catch{target(undefined);status('No folder selected.')}}}>Choose project root</button> :
   <a download="LICENSE" href={'data:text/plain;charset=utf-8,'+encodeURIComponent(text)}>Save LICENSE manually</a>}
   {dir && <button className="primary" onClick={create}>Approve and create {dir.name}/LICENSE</button>}</>}
   </fieldset><p role="status">{message}</p>
 </details>
}
