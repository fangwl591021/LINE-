// From the project root: npm ci --prefix tools/home-style --ignore-scripts
// Then run node tools/home-style/build.cjs after changing utility classes.
const {spawnSync}=require('node:child_process');
const {readFileSync,writeFileSync}=require('node:fs');
const {createHash}=require('node:crypto');
const index=readFileSync('index.html','utf8');
const [,rules]=index.match(/<style type="text\/tailwindcss">([\s\S]*?)<\/style>/);
const result=spawnSync(process.execPath,[require.resolve('tailwindcss/lib/cli.js'),
  '-c','tools/home-style/config.cjs','--minify','-i','-'],{
  input:'@tailwind base;\n@tailwind components;\n@tailwind utilities;\n'+rules,
  encoding:'utf8',maxBuffer:4096*1024
});
if(result.status!==0)throw Error(result.stderr||result.error);
const css=result.stdout.trim()+'\n';
if(!css.includes('.custom-input')||css.includes('@apply'))throw Error('Incomplete home CSS');
const version=createHash('sha256').update(css).digest('hex').slice(0,12);
const link=/css\/home-utilities\.css\?v=[a-z0-9]+/g;
if(!link.test(index))throw Error('Missing home style link');
writeFileSync('css/home-utilities.css',css);
writeFileSync('index.html',index.replace(link,'css/home-utilities.css?v='+version));
console.log('Home utilities',version,Buffer.byteLength(css),'bytes');
