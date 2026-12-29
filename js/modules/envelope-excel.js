// Keep spreadsheet parsing away from the UI. Load the pinned parser only on demand.
async function loadParser(){
  const res=await fetch('https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js',{
    integrity:'sha384-EnyY0/GSHQGSxSgMwaIPzSESbqoOLSexfnSMN2AP+39Ckmn92stwABZynq1JyzdT',
    credentials:'omit',referrerPolicy:'no-referrer'
  });
  if(!res.ok)throw Error();
  const url=URL.createObjectURL(new Blob([await res.arrayBuffer()],{type:'text/javascript'}));
  try{importScripts(url);}finally{URL.revokeObjectURL(url);}
}
function value(cell,date1904){
  if(!cell)return '';
  if(cell.f||cell.t==='e')throw Error('請先把公式或錯誤欄位改成實際數值。');
  if(cell.t==='n'&&XLSX.SSF.is_date(cell.z||'')){
    const d=XLSX.SSF.parse_date_code(cell.v,{date1904});
    if(!d||d.S)return '';
    return [d.y,d.m,d.d,d.H+':'+String(d.M).padStart(2,'0')].join('/');
  }
  if(cell.t==='n'&&cell.w?.endsWith('%'))return String(Number((cell.v*100).toFixed(8)))+'%';
  return String(cell.v??'').trim();
}
function extract(bytes){
  let book;
  try{
    book=XLSX.read(bytes,{type:'array',sheets:0,sheetRows:61,cellStyles:true,cellHTML:false,cellFormula:true});
  }catch{throw Error('無法讀取 Excel，請確認檔案未加密。');}
  const sheet=book.Sheets[book.SheetNames[0]];
  if(book.Workbook?.Sheets?.[0]?.Hidden||!sheet?.['!ref'])throw Error('請將活動放在第一張可見的工作表。');
  const range=XLSX.utils.decode_range(sheet['!fullref']||sheet['!ref']);
  if(range.e.r>=60||range.e.c>=20)throw Error('第一張工作表限 60 列、20 欄，請移除多餘資料。');
  const rows=[];
  for(let r=0;r<=range.e.r;r++){
    if(sheet['!rows']?.[r]?.hidden)continue;
    const row=[];
    for(let c=0;c<=range.e.c;c++){
      if(!sheet['!cols']?.[c]?.hidden)row.push(value(sheet[XLSX.utils.encode_cell({r,c})],!!book.Workbook?.WBProps?.date1904));
    }
    if(row.some(Boolean))rows.push(row);
  }
  if(!rows.length)throw Error('第一張工作表沒有資料。');
  return rows;
}
self.onmessage=async({data})=>{
  try{await loadParser();}catch{return postMessage({error:'Excel 讀取工具載入失敗，請確認網路後再試。'});}
  try{
    if(data.template){
      const book=XLSX.utils.book_new(),sheet=XLSX.utils.aoa_to_sheet(data.template);
      sheet['!cols']=[24,22,22,22,14,16,16,40,10,16].map(wch=>({wch}));
      XLSX.utils.book_append_sheet(book,sheet,'抽紅包');
      postMessage({file:XLSX.write(book,{bookType:'xlsx',type:'array'})});
    }else postMessage({rows:extract(data.bytes)});
  }catch(e){postMessage({error:e.message||'Excel 格式錯誤，請參考範例。'});}
};
