// Same-origin assets only. One worker per scan, terminated on completion or cancellation.
importScripts('../vendor/postal-ocr/tesseract-core-lstm.js');
self.onmessage=async({data:images})=>{
  try{
    const base=new URL('../vendor/postal-ocr/',self.location.href);
    // The site proxy serves JSON but not arbitrary binary extensions.
    async function load(name){
      const file=await fetch(new URL(name+'.json',base));
      if(file.ok){
        const encoded=await file.json();
        const raw=atob(encoded);
        const data=new Uint8Array(raw.length);
        for(let i=0;i<raw.length;i++)data[i]=raw.charCodeAt(i);
        return data;
      }
      // A local static server can serve the original vendor files before packaging.
      if(file.status!==404)throw Error();
      const source=await fetch(new URL(name,base));
      if(!source.ok)throw Error();
      return new Uint8Array(await source.arrayBuffer());
    }
    const [core,model]=await Promise.all([
      load('tesseract-core-lstm.wasm').then(wasmBinary=>TesseractCore({wasmBinary,print(){},printErr(){}})),
      load('eng.traineddata.gz')
    ]);
    async function read(lang,bytes,images){
      if(bytes[0]===31&&bytes[1]===139){
        const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
        bytes=new Uint8Array(await new Response(stream).arrayBuffer());
      }
      core.FS.writeFile(lang+'.traineddata',bytes);
      const api=new core.TessBaseAPI();
      if(api.Init(null,lang,1,null)!==0)throw Error();
      api.SetVariable('tessedit_pageseg_mode','7');
      if(lang==='eng')api.SetVariable('tessedit_char_whitelist','0123456789');
      const results=[];
      for(const image of images){
        core.FS.writeFile('/input',new Uint8Array(image));
        if(api.SetImageFile(1,0)===1)throw Error();
        api.Recognize(null);
        results.push({value:api.GetUTF8Text().trim(),confidence:api.MeanTextConf()});
        api.Clear();
      }
      api.End();
      return results;
    }
    const digits=await read('eng',model,images.digits);
    self.postMessage({digits});
    const names=await read('chi_tra',await load('chi_tra.traineddata.gz'),images.names);
    self.postMessage({names});
  }catch{self.postMessage(null);}
};
