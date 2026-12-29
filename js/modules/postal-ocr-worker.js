// Same-origin assets only. One worker per scan, terminated on completion or cancellation.
importScripts('../vendor/postal-ocr/tesseract-core-lstm.js');
self.onmessage=async({data:images})=>{
  try{
    const base=new URL('../vendor/postal-ocr/',self.location.href);
    const [core,file]=await Promise.all([
      TesseractCore({locateFile:name=>new URL(name,base).href,print(){},printErr(){}}),
      fetch(new URL('eng.traineddata.gz',base))
    ]);
    if(!file.ok)throw Error();
    let bytes=new Uint8Array(await file.arrayBuffer());
    if(bytes[0]===31&&bytes[1]===139){
      const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      bytes=new Uint8Array(await new Response(stream).arrayBuffer());
    }
    core.FS.writeFile('eng.traineddata',bytes);
    const api=new core.TessBaseAPI();
    if(api.Init(null,'eng',1,null)!==0)throw Error();
    api.SetVariable('tessedit_pageseg_mode','7');
    api.SetVariable('tessedit_char_whitelist','0123456789');
    const results=[];
    for(const image of images){
      core.FS.writeFile('/input',new Uint8Array(image));
      if(api.SetImageFile(1,0)===1)throw Error();
      api.Recognize(null);
      results.push({value:api.GetUTF8Text().trim(),confidence:api.MeanTextConf()});
      api.Clear();
    }
    self.postMessage(results);
  }catch{self.postMessage(null);}
};
