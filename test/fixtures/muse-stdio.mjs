// Isolated stdin / stdout contract fixture. Reject unexpected fields.
let raw='';
process.stdin.setEncoding('utf8');
for await(const chunk of process.stdin)raw+=chunk;
const job=JSON.parse(raw);
if(Object.keys(job).sort().join(',')!=='id,payload,type')process.exit(1);
process.stdout.write(JSON.stringify({text:'合成草稿 '+job.payload.text}));
