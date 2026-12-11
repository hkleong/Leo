const fs = require('fs'), vm = require('vm');
let src = fs.readFileSync(require('path').join(__dirname, '../../functions/thor.js'), 'utf8');
if (process.env.THOR_OVERRIDE) { const v = JSON.parse(process.env.THOR_OVERRIDE); for (const [a,b] of Object.entries(v)) { if (!src.includes(a)) throw Error('missing override '+a); src = src.replace(a,b); } }
const moduleObj = {exports:{}};
new Function('module','exports','require',src)(moduleObj,moduleObj.exports,(s)=>s==='crypto'?require('crypto'):s==='firebase-functions/v2/https'?{HttpsError:Error}:{FieldValue:{}});
let seed = +(process.argv[4] || 123456789) >>> 0;
function rnd(n) { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return Math.floor((seed >>> 0) / 4294967296 * n); }
const mode=process.argv[2]||'spin', n=+(process.argv[3]||100000), bet=+(process.argv[5]||1), price=moduleObj.exports.cost(bet,mode);
let sum=0, sum2=0, hits=0, triggers=0;
for(let i=0;i<n;i++){const r=moduleObj.exports.playRound(mode,rnd); const x=Math.min(5000*bet,Math.round(r.win*bet*100)/100)/price;sum+=x;sum2+=x*x;hits+=x>0;triggers+=r.free>0;}
const mean=sum/n, se=Math.sqrt((sum2/n-mean*mean)/(n-1));console.log(JSON.stringify({mode,n,bet,mean,ci:[mean-1.96*se,mean+1.96*se],hit:hits/n,trigger:triggers/n,seed:process.argv[4]||123456789}));



